import * as React from "react";
import type { Message } from "@opensuite/contracts";
import { useEffect, useMemo, useState } from "react";
import { useBoundSessionExpiry } from "../auth/session-boundary.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { Icon } from "../ui/icons.tsx";
import { accountId, useAttachmentFetch, useMailClient } from "./client.ts";

type Part = Message["attachments"][number];
type FetchBlob = (blobId: string, type: string) => Promise<Blob | null>;

/** Same-origin blob of an attachment through the session-bound download. */
function useFetchBlob(): FetchBlob {
  const mailClient = useMailClient();
  const fetchAttachment = useAttachmentFetch();
  const expire = useBoundSessionExpiry();
  return useMemo(
    () => async (blobId: string, type: string) => {
      try {
        const { url } = await mailClient.download({ accountId, blobId });
        const response = await fetchAttachment(url);
        if (response.status === 401) expire();
        if (!response.ok) return null;
        return new Blob([await response.blob()], { type });
      } catch {
        return null;
      }
    },
    [mailClient, fetchAttachment, expire],
  );
}

async function download(fetchBlob: FetchBlob, part: Part) {
  const blob = await fetchBlob(part.blobId, "application/octet-stream");
  if (!blob) return false;
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = part.name;
  link.rel = "noopener noreferrer";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  return true;
}

const previewable = (type: string) =>
  /^image\/(png|jpeg|gif|webp)$/i.test(type) || type === "application/pdf";

export function formatSize(bytes: number) {
  if (bytes < 1024 * 1024)
    return `${String(Math.max(1, Math.ceil(bytes / 1024)))} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
}

function extension(name: string) {
  const match = /\.([a-z0-9]{1,5})$/i.exec(name);
  return match?.[1]?.toUpperCase() ?? "FICHIER";
}

/** An image or PDF shown in a dialog, from a blob that lives while open. */
function Preview({
  part,
  fetchBlob,
  onClose,
}: {
  part: Part;
  fetchBlob: FetchBlob;
  onClose: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    void fetchBlob(part.blobId, part.type).then((blob) => {
      if (cancelled) return undefined;
      if (!blob) setFailed(true);
      else {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      }
      return undefined;
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [part.blobId, part.type, fetchBlob]);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent title={part.name} description={formatSize(part.size)}>
        <div className="attachment-preview">
          {failed && <p role="alert">Aperçu indisponible.</p>}
          {!failed && !url && <p aria-live="polite">Chargement…</p>}
          {url && part.type === "application/pdf" && (
            <iframe title={part.name} src={url} sandbox="" />
          )}
          {url && part.type !== "application/pdf" && (
            <img src={url} alt={part.name} />
          )}
        </div>
        <div className="attachment-preview-actions">
          <button
            type="button"
            className="om-pill"
            onClick={() => {
              void download(fetchBlob, part);
            }}
          >
            <Icon name="download" size={16} /> Télécharger
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Attachment chips: tap to preview images and PDFs, or to download. */
export function AttachmentChips({ parts }: { parts: Part[] }) {
  const fetchBlob = useFetchBlob();
  const [error, setError] = useState(false);
  const [preview, setPreview] = useState<Part | null>(null);
  const files = parts.filter(
    (part) => !part.cid || !part.type.startsWith("image/"),
  );
  if (files.length === 0) return null;
  return (
    <>
      {error && (
        <p role="alert" className="message-error">
          Impossible de télécharger la pièce jointe. Réessayez.
        </p>
      )}
      <ul className="om-attachments" aria-label="Pièces jointes">
        {files.map((part) => (
          <li key={part.id} className="om-attachment">
            <button
              type="button"
              className="om-attachment-open"
              aria-label={
                previewable(part.type)
                  ? `Aperçu de ${part.name}`
                  : `Télécharger ${part.name}`
              }
              onClick={() => {
                if (previewable(part.type)) setPreview(part);
                else void download(fetchBlob, part).then((ok) => setError(!ok));
              }}
            >
              <span className="om-attachment-kind" aria-hidden="true">
                {extension(part.name)}
              </span>
              <span className="om-attachment-text">
                <span className="om-attachment-name">{part.name}</span>
                <small>{formatSize(part.size)}</small>
              </span>
            </button>
            <button
              type="button"
              className="om-attachment-download"
              aria-label={`Télécharger ${part.name}`}
              title="Télécharger"
              onClick={() => {
                void download(fetchBlob, part).then((ok) => setError(!ok));
              }}
            >
              <Icon name="download" size={18} />
            </button>
          </li>
        ))}
      </ul>
      {preview && (
        <Preview
          part={preview}
          fetchBlob={fetchBlob}
          onClose={() => setPreview(null)}
        />
      )}
    </>
  );
}
