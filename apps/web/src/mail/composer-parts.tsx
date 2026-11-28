import * as React from "react";
import { Icon } from "../ui/icons.tsx";
import { plural } from "./model.ts";

export type Attachment = { blobId: string; name: string; size?: number };
export type FailedAttachment = { id: number; file: File };

export function IncompleteRecipientsNotice({ invalid }: { invalid: boolean }) {
  return invalid ? (
    <p className="compose-error" role="note">
      Les adresses incomplètes ou invalides ne sont pas enregistrées.
      Complétez-les avant de fermer.
    </p>
  ) : null;
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${String(bytes)} o`;
  if (bytes < 1024 * 1024) return `${String(Math.ceil(bytes / 1024))} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
}

/** The title bar a composer collapses to. */
export function MinimizedComposer({
  title,
  busy,
  onRestore,
  onClose,
}: {
  title: string;
  busy: boolean;
  onRestore: () => void;
  onClose: () => void;
}) {
  return (
    <section className="composer minimized" aria-label="Rédaction d’un message">
      <div className="compose-header">
        <button type="button" className="compose-title" onClick={onRestore}>
          {title}
        </button>
        <div>
          <button
            type="button"
            aria-label="Agrandir"
            title="Agrandir"
            onClick={onRestore}
          >
            <Icon name="maximize" size={16} />
          </button>
          <button
            type="button"
            aria-label="Enregistrer et fermer"
            disabled={busy}
            onClick={onClose}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      </div>
    </section>
  );
}

/** Attached files and uploads in progress; nothing when there are none. */
export function AttachmentList({
  attachments,
  failed,
  uploading,
  busy,
  onRemove,
  onRetry,
  onRemoveFailed,
}: {
  attachments: Attachment[];
  failed: FailedAttachment[];
  uploading: number;
  busy: boolean;
  onRemove: (blobId: string) => void;
  onRetry: (attachment: FailedAttachment) => void;
  onRemoveFailed: (id: number) => void;
}) {
  if (!attachments.length && !failed.length && !uploading) return null;
  return (
    <ul className="compose-attachments" aria-label="Pièces jointes">
      {attachments.map((item) => (
        <li key={item.blobId}>
          <Icon name="paperclip" size={14} />
          <span title={item.name}>{item.name}</span>
          {item.size !== undefined && <small>{formatSize(item.size)}</small>}
          <button
            type="button"
            aria-label={`Retirer ${item.name}`}
            disabled={busy}
            onClick={() => onRemove(item.blobId)}
          >
            <Icon name="close" size={14} />
          </button>
        </li>
      ))}
      {failed.map((item) => (
        <li key={`failed-${String(item.id)}`}>
          <Icon name="paperclip" size={14} />
          <span title={item.file.name}>{item.file.name}</span>
          <small>Échec de l’envoi</small>
          <button
            type="button"
            aria-label={`Réessayer ${item.file.name}`}
            title="Réessayer l’envoi"
            disabled={busy || uploading > 0}
            onClick={() => onRetry(item)}
          >
            <Icon name="repeat" size={14} />
          </button>
          <button
            type="button"
            aria-label={`Retirer ${item.file.name} (échec)`}
            title="Retirer la pièce jointe en échec"
            disabled={busy || uploading > 0}
            onClick={() => onRemoveFailed(item.id)}
          >
            <Icon name="close" size={14} />
          </button>
        </li>
      ))}
      {uploading > 0 && (
        <li className="uploading">Envoi de {plural(uploading, "fichier")}…</li>
      )}
    </ul>
  );
}
