import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as React from "react";
import { Icon } from "../ui/icons.tsx";
import { driveTransport } from "./client.ts";
import { formatBytes, type DriveEntry } from "./model.ts";
import { ImageView, useStageGestures } from "./viewer-stage.tsx";
import {
  MediaView,
  NoPreview,
  PdfView,
  TextView,
  viewerKind,
} from "./viewer-views.tsx";
// Vite injects the stylesheet; there is nothing to bind.
// oxlint-disable-next-line import/no-unassigned-import
import "./viewer.css";

const CHROME_IDLE_MS = 2600;

/**
 * Full-screen, black immersive viewer for the files of the current listing.
 * Images pinch, double-tap and wheel zoom; files swipe sideways and pull
 * down to close; PDFs scroll by page; text shows in monospace; video and
 * audio use native controls; everything else gets a download card. The top
 * and bottom bars fade away while looking and come back on a tap.
 */
export function Viewer({
  files,
  index,
  onIndex,
  onClose,
  onDownload,
  onShare,
}: {
  files: readonly DriveEntry[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  onDownload: (entry: DriveEntry) => void;
  onShare?: (entry: DriveEntry) => void;
}) {
  const entry = files[index];
  const kind = entry ? viewerKind(entry) : "none";
  const [chrome, setChrome] = React.useState(true);
  const [menu, setMenu] = React.useState(false);
  const [details, setDetails] = React.useState(false);
  const [pdfZoom, setPdfZoom] = React.useState<{ id: string; zoom: number }>();
  const [page, setPage] = React.useState<{
    id: string;
    at: number;
    of: number;
  }>();
  const idle = React.useRef<number | undefined>(undefined);
  const {
    stageRef: gestureStageRef,
    contentRef: gestureContentRef,
    handlers: gestureHandlers,
    ...gestures
  } = useStageGestures({
    entryId: entry?.id ?? "",
    zoomable: kind === "image",
    dismissable: kind === "image" || kind === "none" || kind === "audio",
    canPrevious: index > 0,
    canNext: index < files.length - 1,
    onStep: (delta) => onIndex(index + delta),
    onDismiss: onClose,
    onTap: () => setChrome((shown) => !shown),
  });
  // Neighbouring images load ahead so moving through a folder is instant.
  React.useEffect(() => {
    for (const near of [files[index - 1], files[index + 1], files[index + 2]])
      if (near && viewerKind(near) === "image")
        new Image().src = driveTransport.preview(near.id);
  }, [files, index]);
  React.useEffect(() => () => window.clearTimeout(idle.current), []);
  const onPage = React.useCallback(
    (at: number, of: number) => {
      if (entry) setPage({ id: entry.id, at, of });
    },
    [entry],
  );
  if (!entry) return null;
  const showChrome = (autoHide: boolean) => {
    setChrome(true);
    window.clearTimeout(idle.current);
    if (autoHide)
      idle.current = window.setTimeout(() => setChrome(false), CHROME_IDLE_MS);
  };
  const step = (delta: number) => {
    const next = index + delta;
    if (next >= 0 && next < files.length) onIndex(next);
  };
  const pdfScale = pdfZoom?.id === entry.id ? pdfZoom.zoom : 1;
  const imageScale = gestures.transform.scale;
  const zoomLabel =
    kind === "image"
      ? imageScale > 1.01
        ? `${Math.round(imageScale * 100)}%`
        : "Ajusté"
      : pdfScale === 1
        ? "Ajusté"
        : `${Math.round(pdfScale * 100)}%`;
  const zoomBy = (factor: number) => {
    if (kind === "image") gestures.zoomBy(factor);
    else
      setPdfZoom({
        id: entry.id,
        zoom: Math.min(4, Math.max(0.5, pdfScale * factor)),
      });
  };
  const fit = () => {
    if (kind === "image") gestures.reset();
    else setPdfZoom(undefined);
  };
  const zoomable = kind === "image" || kind === "pdf";
  const pageText =
    kind === "pdf" && page?.id === entry.id && page.of > 0
      ? `Page ${page.at} sur ${page.of}`
      : null;
  const hidden = !chrome && !menu && !details;
  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="dv-overlay"
          style={{ opacity: gestures.fade }}
        />
        <DialogPrimitive.Content
          className="dv"
          data-chrome={hidden ? "hidden" : "shown"}
          data-kind={kind}
          aria-describedby={undefined}
          onPointerMove={(event) => {
            if (event.pointerType === "mouse") showChrome(true);
          }}
          onKeyDown={(event) => {
            showChrome(false);
            if (event.key === "ArrowLeft") step(-1);
            else if (event.key === "ArrowRight") step(1);
            else if (zoomable && (event.key === "+" || event.key === "="))
              zoomBy(1.25);
            else if (zoomable && event.key === "-") zoomBy(0.8);
            else if (zoomable && event.key === "0") fit();
            else if (event.key === "Escape" && (menu || details)) {
              setMenu(false);
              setDetails(false);
            } else return;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <header className="dv-bar dv-top" style={{ opacity: gestures.fade }}>
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                className="dv-icon"
                aria-label="Fermer l’aperçu"
              >
                <Icon name="back" size={22} />
              </button>
            </DialogPrimitive.Close>
            <div className="dv-heading">
              <DialogPrimitive.Title className="dv-title">
                {entry.name}
              </DialogPrimitive.Title>
              <span className="dv-meta">
                {formatBytes(entry.size)}
                {files.length > 1 && ` · ${index + 1} of ${files.length}`}
              </span>
            </div>
            <div className="dv-tools">
              {zoomable && (
                <div className="dv-zoom">
                  <button
                    type="button"
                    className="dv-icon"
                    aria-label="Zoom arrière"
                    onClick={() => zoomBy(0.8)}
                  >
                    <Icon name="minus" />
                  </button>
                  <button
                    type="button"
                    className="dv-icon dv-zoom-level"
                    aria-label="Ajuster à l’écran"
                    onClick={fit}
                  >
                    {zoomLabel}
                  </button>
                  <button
                    type="button"
                    className="dv-icon"
                    aria-label="Zoom avant"
                    onClick={() => zoomBy(1.25)}
                  >
                    <Icon name="plus" />
                  </button>
                </div>
              )}
              {onShare && (
                <button
                  type="button"
                  className="dv-icon"
                  aria-label="Partager"
                  onClick={() => onShare(entry)}
                >
                  <Icon name="contacts" />
                </button>
              )}
              <button
                type="button"
                className="dv-icon"
                aria-label="Télécharger"
                disabled={entry.state !== "ready"}
                onClick={() => onDownload(entry)}
              >
                <Icon name="download" />
              </button>
              <button
                type="button"
                className="dv-icon"
                aria-label="Plus d’actions"
                aria-expanded={menu}
                aria-haspopup="menu"
                onClick={() => setMenu((open) => !open)}
              >
                <Icon name="more" />
              </button>
              {menu && (
                <div className="dv-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu(false);
                      setDetails(true);
                    }}
                  >
                    Détails
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={entry.state !== "ready"}
                    onClick={() => {
                      setMenu(false);
                      onDownload(entry);
                    }}
                  >
                    Télécharger
                  </button>
                  {onShare && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenu(false);
                        onShare(entry);
                      }}
                    >
                      Partager
                    </button>
                  )}
                </div>
              )}
            </div>
          </header>
          <div
            className={`dv-stage dv-kind-${kind}`}
            ref={gestureStageRef}
            onPointerDown={gestureHandlers.onPointerDown}
            onPointerMove={gestureHandlers.onPointerMove}
            onPointerUp={gestureHandlers.onPointerUp}
            onPointerCancel={gestureHandlers.onPointerCancel}
            onWheel={gestureHandlers.onWheel}
          >
            <div className="dv-track" style={gestures.trackStyle}>
              {[-1, 0, 1].map((offset) => {
                const slide = files[index + offset];
                if (!slide) return null;
                const slideKind = viewerKind(slide);
                const current = offset === 0;
                return (
                  <div
                    key={slide.id}
                    className="dv-slide"
                    style={{
                      transform: `translateX(calc(${offset * 100}% + ${offset * 24}px))`,
                    }}
                    aria-hidden={!current}
                    inert={!current}
                  >
                    {slideKind === "image" ? (
                      <ImageView
                        entry={slide}
                        transform={current ? gestures.transform : undefined}
                        imageRef={current ? gestureContentRef : undefined}
                        settling={gestures.settling}
                      />
                    ) : !current ? (
                      <div className="dv-card dv-ghost">
                        <Icon name="draft" size={40} />
                        <strong>{slide.name}</strong>
                      </div>
                    ) : slideKind === "pdf" ? (
                      <PdfView entry={slide} zoom={pdfScale} onPage={onPage} />
                    ) : slideKind === "text" ? (
                      <TextView entry={slide} />
                    ) : slideKind === "video" || slideKind === "audio" ? (
                      <MediaView
                        entry={slide}
                        kind={slideKind}
                        onDownload={() => onDownload(slide)}
                      />
                    ) : (
                      <NoPreview
                        entry={slide}
                        onDownload={() => onDownload(slide)}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <footer
            className="dv-bar dv-bottom"
            style={{ opacity: gestures.fade }}
          >
            {pageText && (
              <span className="dv-pill" aria-live="polite">
                {pageText}
              </span>
            )}
            {details && (
              <dl className="dv-details">
                <dt>Nom</dt>
                <dd>{entry.name}</dd>
                <dt>Taille</dt>
                <dd>{formatBytes(entry.size)}</dd>
                <dt>Type</dt>
                <dd>{entry.contentType ?? "Inconnu"}</dd>
                <dt>Ajouté le</dt>
                <dd>{new Date(entry.createdAt).toLocaleString()}</dd>
                <button
                  type="button"
                  className="dv-details-close"
                  onClick={() => setDetails(false)}
                >
                  Close details
                </button>
              </dl>
            )}
          </footer>
          {index > 0 && (
            <button
              type="button"
              className="dv-nav previous"
              aria-label="Fichier précédent"
              onClick={() => step(-1)}
            >
              <Icon name="chevronLeft" size={28} />
            </button>
          )}
          {index < files.length - 1 && (
            <button
              type="button"
              className="dv-nav next"
              aria-label="Fichier suivant"
              onClick={() => step(1)}
            >
              <Icon name="chevronRight" size={28} />
            </button>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
