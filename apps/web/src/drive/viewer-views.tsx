import * as React from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icons.tsx";
import { command, driveTransport } from "./client.ts";
import { canPreview, formatBytes, type DriveEntry } from "./model.ts";

const TEXT_LIMIT = 512 * 1024;
// Stored types are verified by signature, so text files usually arrive as
// application/octet-stream; the name tells them apart.
const textNames =
  /\.(txt|md|markdown|csv|tsv|json|jsonl|log|xml|ya?ml|toml|ini|cfg|conf|env|sh|bash|zsh|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|js|mjs|cjs|ts|tsx|jsx|css|scss|html?|sql|srt|vtt|tex)$/i;
const videoNames = /\.(mp4|m4v|webm|mov|ogv)$/i;
const audioNames = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i;

export type Kind = "image" | "pdf" | "text" | "video" | "audio" | "none";
export function viewerKind(entry: DriveEntry): Kind {
  if (canPreview(entry))
    return entry.contentType === "application/pdf" ? "pdf" : "image";
  if (entry.kind !== "file" || entry.state !== "ready") return "none";
  const type = entry.contentType ?? "";
  if (type.startsWith("video/") || videoNames.test(entry.name)) return "video";
  if (type.startsWith("audio/") || audioNames.test(entry.name)) return "audio";
  if (type.startsWith("text/") || textNames.test(entry.name)) return "text";
  return "none";
}

export function Spinner() {
  return <output className="dv-spinner" aria-label="Chargement" />;
}

async function loadPdf(url: string): Promise<PDFDocumentLoadingTask> {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  // The app's script policy has no wasm-unsafe-eval; decoders fall back to JS.
  return pdfjs.getDocument({ url, useWasm: false, enableXfa: false });
}

/** Pages scroll vertically; the page nearest the middle is reported. */
export function PdfView({
  entry,
  zoom,
  onPage,
}: {
  entry: DriveEntry;
  zoom: number;
  onPage: (page: number, pages: number) => void;
}) {
  const [doc, setDoc] = React.useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [width, setWidth] = React.useState(0);
  const frame = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const run: { task: PDFDocumentLoadingTask | null; cancelled: boolean } = {
      task: null,
      cancelled: false,
    };
    const isCancelled = () => run.cancelled;
    loadPdf(driveTransport.preview(entry.id))
      .then(async (loading) => {
        run.task = loading;
        if (isCancelled()) return loading.destroy();
        const loaded = await loading.promise;
        if (!isCancelled()) setDoc(loaded);
        return undefined;
      })
      .catch(() => {
        if (!run.cancelled) setFailed(true);
      });
    return () => {
      run.cancelled = true;
      void run.task?.destroy();
    };
  }, [entry.id]);
  React.useEffect(() => {
    const element = frame.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([size]) =>
      setWidth(Math.min((size?.contentRect.width ?? 0) - 24, 960)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  React.useEffect(() => {
    const element = frame.current;
    if (!element || !doc) return undefined;
    onPage(1, doc.numPages);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const seen of entries)
          if (seen.isIntersecting)
            onPage(Number(seen.target.getAttribute("data-page")), doc.numPages);
      },
      { root: element, rootMargin: "-45% 0px -45% 0px" },
    );
    for (const page of element.querySelectorAll("canvas"))
      observer.observe(page);
    return () => observer.disconnect();
  }, [doc, onPage]);
  return (
    <div className="dv-pdf" ref={frame}>
      {failed ? (
        <p className="dv-message">Impossible d’afficher ce PDF.</p>
      ) : doc === null || width <= 0 ? (
        <Spinner />
      ) : (
        Array.from({ length: doc.numPages }, (_, page) => (
          <PdfPage
            key={page}
            doc={doc}
            number={page + 1}
            width={width * zoom}
          />
        ))
      )}
    </div>
  );
}

// Pages render once they come near the screen, so long documents open fast.
function PdfPage({
  doc,
  number,
  width,
}: {
  doc: PDFDocumentProxy;
  number: number;
  width: number;
}) {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const [ratio, setRatio] = React.useState(Math.SQRT2);
  const [near, setNear] = React.useState(false);
  React.useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    const observer = new IntersectionObserver(
      ([visible]) => {
        if (visible?.isIntersecting) setNear(true);
      },
      { rootMargin: "800px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  React.useEffect(() => {
    if (!near) return undefined;
    let task: { cancel: () => void } | null = null;
    let cancelled = false;
    void doc.getPage(number).then((page) => {
      const base = page.getViewport({ scale: 1 });
      if (cancelled) return null;
      setRatio(base.height / base.width);
      // Browsers refuse very large canvases; deep zoom stays within ~16 MP.
      const scale = Math.min(
        (width / base.width) * (window.devicePixelRatio || 1),
        Math.sqrt(16_000_000 / (base.width * base.height)),
      );
      const viewport = page.getViewport({ scale });
      const element = canvas.current;
      if (!element) return null;
      element.width = Math.floor(viewport.width);
      element.height = Math.floor(viewport.height);
      const render = page.render({ canvas: element, viewport });
      task = render;
      return render.promise.catch(() => null);
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, number, width, near]);
  return (
    <canvas
      ref={canvas}
      className="dv-page"
      data-page={number}
      aria-label={`Page ${number}`}
      style={{ width, height: width * ratio }}
    />
  );
}

export function TextView({ entry }: { entry: DriveEntry }) {
  const [text, setText] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let cancelled = false;
    driveTransport.text(entry.id).then(
      (value) => {
        if (!cancelled) setText(value);
        return null;
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [entry.id]);
  if (failed || text?.includes("\u0000"))
    return <p className="dv-message">Ce fichier n’est pas du texte brut.</p>;
  if (text === null) return <Spinner />;
  const lines = text.split("\n");
  return (
    <div className="dv-text">
      {entry.size > TEXT_LIMIT && (
        <p className="dv-note">
          Showing the first {formatBytes(TEXT_LIMIT)}. Download the file to see
          all of it.
        </p>
      )}
      <pre data-gutter={Math.min(6, String(lines.length).length)}>
        {lines.map((line, number) => (
          // Lines never reorder, so their position is a stable key.
          // eslint-disable-next-line react/no-array-index-key
          <span key={number} className="dv-line">
            {line}
            {"\n"}
          </span>
        ))}
      </pre>
    </div>
  );
}

/**
 * Video and audio play from the file's short-lived download link with the
 * browser's own controls. When the link cannot play (blocked or an unknown
 * codec) the download card takes its place.
 */
export function MediaView({
  entry,
  kind,
  onDownload,
}: {
  entry: DriveEntry;
  kind: "video" | "audio";
  onDownload: () => void;
}) {
  const [url, setUrl] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let cancelled = false;
    command({ action: "download", id: entry.id }).then(
      (result) => {
        if (cancelled) return null;
        if ("url" in result && result.url) setUrl(result.url);
        else setFailed(true);
        return null;
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [entry.id]);
  if (failed) return <NoPreview entry={entry} onDownload={onDownload} />;
  if (url === null) return <Spinner />;
  if (kind === "audio")
    return (
      <div className="dv-card">
        <Icon name="draft" size={40} />
        <strong>{entry.name}</strong>
        {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
        <audio
          className="dv-audio"
          src={url}
          controls
          preload="metadata"
          onError={() => setFailed(true)}
        />
      </div>
    );
  return (
    // oxlint-disable-next-line jsx-a11y/media-has-caption
    <video
      className="dv-video"
      src={url}
      controls
      playsInline
      preload="metadata"
      aria-label={entry.name}
      onError={() => setFailed(true)}
    />
  );
}

export function NoPreview({
  entry,
  onDownload,
}: {
  entry: DriveEntry;
  onDownload: () => void;
}) {
  return (
    <div className="dv-card">
      <Icon name="draft" size={40} />
      <strong>{entry.name}</strong>
      <span>
        {formatBytes(entry.size)}
        {entry.state === "ready" ? " · No preview for this file type" : ""}
      </span>
      <Button onClick={onDownload} disabled={entry.state !== "ready"}>
        <Icon name="download" /> Download
      </Button>
    </div>
  );
}
