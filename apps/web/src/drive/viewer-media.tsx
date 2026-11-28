import * as React from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "../ui/button.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { command, driveTransport } from "./client.ts";
import {
  canPreview,
  category,
  categoryGlyph,
  categoryLabel,
  formatBytes,
  type DriveEntry,
} from "./model.ts";

const TEXT_LIMIT = 512 * 1024;
export type ViewerKind = "image" | "pdf" | "text" | "video" | "audio" | "none";

export function viewerKind(entry: DriveEntry): ViewerKind {
  if (entry.kind !== "file" || entry.state !== "ready") return "none";
  if (canPreview(entry))
    return entry.contentType === "application/pdf" ? "pdf" : "image";
  const kind = category(entry);
  if (kind === "text" || kind === "code") return "text";
  if (kind === "sheet" && /\.(csv|tsv)$/i.test(entry.name)) return "text";
  if (kind === "video" || kind === "audio") return kind;
  return "none";
}

export function Spinner() {
  return (
    <output className="drive-viewer-spinner" aria-label="Chargement">
      <span className="mono-spinner" />
    </output>
  );
}

export function ImageView({ entry }: { entry: DriveEntry }) {
  const [state, setState] = React.useState<"loading" | "ready" | "failed">("loading");
  if (state === "failed")
    return <p className="drive-viewer-message">Impossible d’afficher cette image.</p>;
  return (
    <>
      {state === "loading" && <Spinner />}
      <img
        className="drive-viewer-image"
        src={driveTransport.preview(entry.id)}
        alt={entry.name}
        draggable={false}
        hidden={state === "loading"}
        onLoad={() => setState("ready")}
        onError={() => setState("failed")}
      />
    </>
  );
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

export function PdfView({ entry, zoom }: { entry: DriveEntry; zoom: number }) {
  const [doc, setDoc] = React.useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [width, setWidth] = React.useState(0);
  const frame = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    let task: PDFDocumentLoadingTask | null = null;
    let cancelled = false;
    loadPdf(driveTransport.preview(entry.id))
      .then(async (loading) => {
        task = loading;
        if (cancelled) return loading.destroy();
        setDoc(await loading.promise);
        return undefined;
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [entry.id]);
  React.useEffect(() => {
    const element = frame.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([size]) =>
      setWidth(Math.min((size?.contentRect.width ?? 0) - 16, 960)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="drive-viewer-pdf" ref={frame} data-scroll>
      {failed ? (
        <p className="drive-viewer-message">Impossible d’afficher ce PDF.</p>
      ) : doc === null || width <= 0 ? (
        <Spinner />
      ) : (
        Array.from({ length: doc.numPages }, (_, page) => (
          <PdfPage key={page} doc={doc} number={page + 1} width={width * zoom} />
        ))
      )}
    </div>
  );
}

// Pages render once they come near the screen, so long documents open fast.
function PdfPage({ doc, number, width }: { doc: PDFDocumentProxy; number: number; width: number }) {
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
      className="drive-viewer-page"
      aria-label={`Page ${number}`}
      style={{ width, height: width * ratio }}
    />
  );
}

function useLoaded<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = React.useState<{ key: string; value: T | null; failed: boolean }>({ key, value: null, failed: false });
  const loader = React.useRef(load);
  React.useEffect(() => {
    loader.current = load;
  });
  React.useEffect(() => {
    let live = true;
    loader.current().then(
      (value) => {
        if (live) setState({ key, value, failed: false });
        return null;
      },
      () => {
        if (live) setState({ key, value: null, failed: true });
      },
    );
    return () => {
      live = false;
    };
  }, [key]);
  return state.key === key ? state : { key, value: null, failed: false };
}

export function TextView({ entry }: { entry: DriveEntry }) {
  const { value: text, failed } = useLoaded(() => driveTransport.text(entry.id), entry.id);
  if (failed || text?.includes("\u0000"))
    return <p className="drive-viewer-message">Ce fichier n’est pas du texte brut.</p>;
  if (text === null) return <Spinner />;
  return (
    <div className="drive-viewer-text" data-scroll>
      {entry.size > TEXT_LIMIT && (
        <p className="drive-viewer-note">
          Seuls les premiers {formatBytes(TEXT_LIMIT)} sont affichés. Téléchargez le fichier pour le voir en entier.
        </p>
      )}
      <pre className="selectable">{text}</pre>
    </div>
  );
}

/** Video and audio play from a short-lived download address. */
export function MediaView({ entry, kind }: { entry: DriveEntry; kind: "video" | "audio" }) {
  const { value: url, failed } = useLoaded(async () => {
    const result = await command({ action: "download", id: entry.id });
    if (!("url" in result) || !result.url) throw new Error("Missing URL");
    return result.url;
  }, entry.id);
  const [broken, setBroken] = React.useState(false);
  if (failed || broken)
    return <p className="drive-viewer-message">Impossible de lire ce fichier dans le navigateur.</p>;
  if (url === null) return <Spinner />;
  return kind === "video" ? (
    <video className="drive-viewer-video" src={url} controls playsInline preload="metadata" onError={() => setBroken(true)}>
      <track kind="captions" />
    </video>
  ) : (
    <div className="drive-viewer-audio">
      <span className="mono-empty-art">
        <Glyph name="audio" size={40} />
      </span>
      <strong>{entry.name}</strong>
      <audio src={url} controls preload="metadata" onError={() => setBroken(true)}>
        <track kind="captions" />
      </audio>
    </div>
  );
}

export function NoPreview({ entry, onDownload }: { entry: DriveEntry; onDownload: () => void }) {
  const kind = category(entry);
  return (
    <div className="drive-viewer-card">
      <span className="mono-empty-art">
        <Glyph name={categoryGlyph[kind]} size={40} />
      </span>
      <strong>{entry.name}</strong>
      <span>
        {categoryLabel[kind]} · {formatBytes(entry.size)}
      </span>
      <p>Aucun aperçu disponible pour ce type de fichier.</p>
      <Button onClick={onDownload} disabled={entry.state !== "ready"}>
        <Glyph name="download" /> Télécharger
      </Button>
    </div>
  );
}
