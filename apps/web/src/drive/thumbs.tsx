import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { Glyph } from "../ui/glyphs.tsx";
import { driveTransport } from "./client.ts";
import {
  category,
  categoryGlyph,
  hasImageThumbnail,
  type DriveEntry,
} from "./model.ts";

// First pages of PDFs, rendered once per file and kept for the session.
const pdfThumbs = new Map<string, Promise<string | null>>();
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(work: () => Promise<T>) {
  if (running >= 2) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    return await work();
  } finally {
    running--;
    waiting.shift()?.();
  }
}
function renderPdfThumb(id: string, width: number): Promise<string | null> {
  const cached = pdfThumbs.get(id);
  if (cached) return cached;
  const job = slot(async () => {
    const [pdfjs, worker] = await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdfjs.getDocument({
      url: driveTransport.preview(id),
      useWasm: false,
      enableXfa: false,
    });
    try {
      const doc = await task.promise;
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(Math.min(viewport.height, viewport.width * 1.3));
      await page.render({ canvas, viewport }).promise;
      return canvas.toDataURL("image/png");
    } finally {
      void task.destroy();
    }
  }).catch(() => null);
  pdfThumbs.set(id, job);
  return job;
}

function useNear<T extends Element>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || near) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setNear(true);
      },
      { rootMargin: "300px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return [ref, near] as const;
}

function PdfThumb({ entry }: { entry: DriveEntry }) {
  const [ref, near] = useNear<HTMLSpanElement>();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!near) return undefined;
    let live = true;
    void renderPdfThumb(entry.id, 360).then((value) => {
      if (live) setUrl(value);
      return null;
    });
    return () => {
      live = false;
    };
  }, [near, entry.id]);
  return (
    <span ref={ref} className="drive-thumb is-pdf">
      {url ? (
        <img src={url} alt="" draggable={false} />
      ) : (
        <Glyph name="pdf" size={40} />
      )}
    </span>
  );
}

function ImageThumb({ entry }: { entry: DriveEntry }) {
  const [failed, setFailed] = useState(false);
  if (failed)
    return (
      <span className="drive-thumb">
        <Glyph name="image" size={40} />
      </span>
    );
  return (
    <span className="drive-thumb is-image">
      <img
        src={driveTransport.preview(entry.id)}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
      />
    </span>
  );
}

/** Large preview for grid tiles and the details panel. */
export function Thumbnail({ entry, trash = false }: { entry: DriveEntry; trash?: boolean }) {
  const kind = category(entry);
  if (!trash && entry.state === "ready") {
    if (hasImageThumbnail(entry)) return <ImageThumb entry={entry} />;
    if (kind === "pdf" && entry.contentType === "application/pdf")
      return <PdfThumb entry={entry} />;
  }
  return (
    <span className={`drive-thumb is-${kind}`}>
      <Glyph name={categoryGlyph[kind]} size={44} filled={kind === "folder"} />
      {kind === "video" && (
        <span className="drive-thumb-play">
          <Glyph name="play" size={18} filled />
        </span>
      )}
    </span>
  );
}

/** Small type icon for list rows; images show a tiny real thumbnail. */
export function FileIcon({ entry, trash = false }: { entry: DriveEntry; trash?: boolean }) {
  const kind = category(entry);
  const [failed, setFailed] = useState(false);
  if (!trash && !failed && hasImageThumbnail(entry))
    return (
      <span className="drive-icon is-image">
        <img
          src={driveTransport.preview(entry.id)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
        />
      </span>
    );
  return (
    <span className={`drive-icon is-${kind}`}>
      <Glyph name={categoryGlyph[kind]} size={22} filled={kind === "folder"} />
    </span>
  );
}
