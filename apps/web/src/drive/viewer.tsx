import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { MoreMenu, type MenuAction } from "../ui/action-menu.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { driveTransport } from "./client.ts";
import { formatBytes, type DriveEntry } from "./model.ts";
import { attachViewerGestures, MAX_SCALE, type ViewerGestures } from "./viewer-gestures.ts";
import {
  ImageView,
  MediaView,
  NoPreview,
  PdfView,
  TextView,
  viewerKind,
} from "./viewer-media.tsx";

/**
 * Full-screen preview of the files of the current listing: images (pinch,
 * double-tap and wheel zoom), PDFs, text, video and audio, and a download
 * card for the rest. Arrow keys, the side buttons or a swipe move between
 * files; Escape, Back or a swipe down closes it.
 */
export function Viewer({
  files,
  index,
  onIndex,
  onClose,
  onDownload,
  actions,
}: {
  files: readonly DriveEntry[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  onDownload: (entry: DriveEntry) => void;
  actions: (entry: DriveEntry) => MenuAction[];
}) {
  const entry = files[index];
  const kind = entry ? viewerKind(entry) : "none";
  const [scale, setScale] = useState(1);
  const [pdfZoomOf, setPdfZoomOf] = useState({ id: "", zoom: 1 });
  const pdfZoom = pdfZoomOf.id === entry?.id ? pdfZoomOf.zoom : 1;
  const stage = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const gestures = useRef<ViewerGestures | null>(null);
  const latest = useRef({ index, count: files.length, kind, onIndex, onClose });
  useEffect(() => {
    latest.current = { index, count: files.length, kind, onIndex, onClose };
  });
  useEffect(() => {
    const element = stage.current;
    const moving = track.current;
    if (!element || !moving) return undefined;
    const attached = attachViewerGestures(
      element,
      () => layer.current,
      moving,
      () => document.querySelector<HTMLElement>(".drive-viewer-overlay"),
      {
        canStep: (delta) => {
          const next = latest.current.index + delta;
          return next >= 0 && next < latest.current.count;
        },
        step: (delta) => latest.current.onIndex(latest.current.index + delta),
        close: () => latest.current.onClose(),
        zoomable: () => latest.current.kind === "image",
        atTop: () => {
          const scroller = element.querySelector<HTMLElement>("[data-scroll]");
          return !scroller || scroller.scrollTop <= 0;
        },
        onScale: setScale,
      },
    );
    gestures.current = attached;
    return () => {
      attached.detach();
      gestures.current = null;
    };
  }, []);
  // Neighbouring images load ahead so moving through a folder is instant.
  useEffect(() => {
    for (const near of [files[index - 1], files[index + 1]])
      if (near && viewerKind(near) === "image") new Image().src = driveTransport.preview(near.id);
  }, [files, index]);
  if (!entry) return null;
  const zoomable = kind === "image" || kind === "pdf";
  // Another file opens fitted to the screen.
  const step = (delta: number) => {
    const next = index + delta;
    if (next < 0 || next >= files.length) return;
    gestures.current?.reset();
    onIndex(next);
  };
  const current = kind === "pdf" ? pdfZoom : scale;
  const zoomTo = (value: number) => {
    if (kind === "pdf") setPdfZoomOf({ id: entry.id, zoom: Math.min(4, Math.max(0.5, value)) });
    else gestures.current?.zoomTo(value);
  };
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="drive-viewer-overlay" />
        <DialogPrimitive.Content
          className="drive-viewer esuno-mono-viewer"
          aria-describedby={undefined}
          data-no-edge-swipe
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") step(-1);
            else if (event.key === "ArrowRight") step(1);
            else if (zoomable && (event.key === "+" || event.key === "=")) zoomTo(current * 1.25);
            else if (zoomable && event.key === "-") zoomTo(current / 1.25);
            else if (zoomable && event.key === "0") zoomTo(1);
            else return;
            event.preventDefault();
          }}
        >
          <header className="drive-viewer-bar">
            <DialogPrimitive.Close asChild>
              <button type="button" className="mono-icon-button" aria-label="Fermer l’aperçu">
                <Glyph name="back" />
              </button>
            </DialogPrimitive.Close>
            <div className="drive-viewer-heading">
              <DialogPrimitive.Title className="drive-viewer-title">{entry.name}</DialogPrimitive.Title>
              <span className="drive-viewer-meta">
                {formatBytes(entry.size)}
                {files.length > 1 && ` · ${index + 1} sur ${files.length}`}
              </span>
            </div>
            <div className="drive-viewer-tools">
              {zoomable && (
                <fieldset className="drive-viewer-zoom">
                  <legend className="visually-hidden">Zoom</legend>
                  <button type="button" className="mono-icon-button" aria-label="Zoom arrière" onClick={() => zoomTo(current / 1.25)}>
                    <Glyph name="minus" />
                  </button>
                  <button type="button" className="drive-viewer-zoom-value" aria-label="Ajuster à l’écran" onClick={() => zoomTo(1)}>
                    {Math.round(current * 100)} %
                  </button>
                  <button
                    type="button"
                    className="mono-icon-button"
                    aria-label="Zoom avant"
                    disabled={kind === "image" && current >= MAX_SCALE}
                    onClick={() => zoomTo(current * 1.25)}
                  >
                    <Glyph name="plus" />
                  </button>
                </fieldset>
              )}
              <button type="button" className="mono-icon-button" aria-label="Télécharger" onClick={() => onDownload(entry)}>
                <Glyph name="download" />
              </button>
              <MoreMenu label="Plus d’actions" actions={actions(entry)} />
            </div>
          </header>
          <div
            ref={stage}
            className={`drive-viewer-stage is-${kind}${scale > 1.01 ? " is-zoomed" : ""}`}
            onWheel={(event) => {
              if (kind !== "image" || !(event.ctrlKey || event.metaKey || scale > 1.01)) return;
              if (event.ctrlKey || event.metaKey)
                gestures.current?.zoomTo(scale * Math.exp(-event.deltaY / 300), { x: event.clientX, y: event.clientY });
              else gestures.current?.pan(-event.deltaX, -event.deltaY);
            }}
            onPointerMove={(event) => {
              if (event.pointerType === "mouse" && event.buttons === 1 && scale > 1.01)
                gestures.current?.pan(event.movementX, event.movementY);
            }}
            onDoubleClick={(event) => {
              if (kind === "image")
                gestures.current?.zoomTo(scale > 1.01 ? 1 : 2.5, { x: event.clientX, y: event.clientY });
            }}
          >
            <div ref={track} className="drive-viewer-track">
              <div ref={layer} className="drive-viewer-layer">
                {kind === "image" && <ImageView key={entry.id} entry={entry} />}
                {kind === "pdf" && <PdfView key={entry.id} entry={entry} zoom={pdfZoom} />}
                {kind === "text" && <TextView key={entry.id} entry={entry} />}
                {(kind === "video" || kind === "audio") && <MediaView key={entry.id} entry={entry} kind={kind} />}
                {kind === "none" && <NoPreview entry={entry} onDownload={() => onDownload(entry)} />}
              </div>
            </div>
          </div>
          {index > 0 && (
            <button type="button" className="drive-viewer-nav previous" aria-label="Fichier précédent" onClick={() => step(-1)}>
              <Glyph name="chevronLeft" size={28} />
            </button>
          )}
          {index < files.length - 1 && (
            <button type="button" className="drive-viewer-nav next" aria-label="Fichier suivant" onClick={() => step(1)}>
              <Glyph name="chevronRight" size={28} />
            </button>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
