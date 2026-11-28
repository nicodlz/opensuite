import * as React from "react";
import type { DraftContent } from "@opensuite/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icons.tsx";
import { useToast } from "../ui/toast.tsx";
import { accountId, useMailClient } from "./client.ts";
import {
  AttachmentList,
  IncompleteRecipientsNotice,
  MinimizedComposer,
} from "./composer-parts.tsx";
import { parseAddresses } from "./model.ts";
import {
  sendBlockReason,
  useComposerSection,
} from "./composer-interactions.ts";
import {
  htmlToText,
  sanitizeComposerHtml,
  textToHtml,
} from "./composer-body.ts";
import { ComposerBody } from "./composer-editor.tsx";
import { useComposerUploads } from "./composer-uploads.ts";
import {
  isEmpty,
  closingError,
  invalidRecipientFields,
  joinAddresses,
  toContent,
  useDraftPersistence,
  type ComposerFields as Fields,
} from "./composer-draft.ts";
import {
  needsConversion,
  parseComposerHtml,
  serializeComposerDoc,
} from "./composer-schema.ts";

/** How long a sent message can still be called back. */
const UNDO_SEND_MS = 5000;

export type ComposerState = {
  key: string;
  draftId: string | null;
  content: DraftContent;
};
export function Composer({
  state,
  from,
  aliases,
  minimized,
  discarded,
  onMinimize,
  onClose,
  onDiscard,
  onNotice,
  onSaved,
  onDraftId,
}: {
  state: ComposerState;
  from: string | undefined;
  aliases: { id: string; address: string }[];
  minimized: boolean;
  /** Hidden while its discarding can still be undone. */
  discarded: boolean;
  onMinimize: (value: boolean) => void;
  onClose: () => void;
  /**
   * A draft with content was discarded and its saved copy deleted. To undo,
   * clear `discarded` and call `restore`, which saves the content again.
   */
  onDiscard: (restore: () => Promise<void>) => void;
  onNotice: (value: string) => void;
  onSaved: () => void;
  /** Reports the id each save gives the draft (JMAP recreates it). */
  onDraftId?: (id: string) => void;
}) {
  const mailClient = useMailClient();
  const [initial] = useState<Fields>(() => ({
    from: state.content.from ?? "",
    to: joinAddresses(state.content.to),
    cc: joinAddresses(state.content.cc),
    bcc: joinAddresses(state.content.bcc),
    subject: state.content.subject,
    textBody: state.content.textBody || htmlToText(state.content.htmlBody),
    htmlBody: sanitizeComposerHtml(
      state.content.htmlBody || textToHtml(state.content.textBody),
    ),
    bodyEdited: false,
    attachments: state.content.attachmentBlobIds.map((blobId) => ({
      blobId,
      name: "Pièce jointe",
    })),
  }));
  const [fields, setFields] = useState<Fields>(initial);
  const fieldsRef = useRef(fields);
  function updateFields(update: (current: Fields) => Fields) {
    const next = update(fieldsRef.current);
    fieldsRef.current = next;
    setFields(next);
  }
  const [conversionRequired, setConversionRequired] = useState(() =>
    needsConversion(state.content.htmlBody),
  );
  const [showCopies, setShowCopies] = useState(
    state.content.cc.length > 0 || state.content.bcc.length > 0,
  );
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [pendingSend, setPendingSend] = useState(false);
  // Closing the tab during the undo delay would leave the message in Drafts.
  useEffect(() => {
    if (!pendingSend) return undefined;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pendingSend]);
  const toast = useToast();
  // The fields a "send without text" warning was shown for; any edit is a
  // new object, so the warning applies to this exact message only.
  const [emptyWarning, setEmptyWarning] = useState<Fields | null>(null);
  const { saved, queue, persist, resetSaved } = useDraftPersistence({
    client: mailClient,
    accountId,
    draftId: state.draftId,
    content: state.content,
    initial,
    fields,
    busy,
    discarded,
    onDraftId,
    setError,
    setStatus,
  });
  const working = useRef(false);
  const {
    uploading,
    failedUploads,
    pending,
    failedCount,
    upload,
    retryUpload,
    removeFailedUpload,
  } = useComposerUploads({
    client: mailClient,
    accountId,
    working,
    onUploaded: (attachment) =>
      updateFields((value) => ({
        ...value,
        attachments: [...value.attachments, attachment],
      })),
    setError,
    setStatus,
  });
  const bodyRef = useRef<HTMLElement | null>(null);
  const focusConverted = useRef(false);
  const setBodyRef = useCallback((element: HTMLElement | null) => {
    bodyRef.current = element;
    if (element && focusConverted.current) {
      focusConverted.current = false;
      element.focus();
    }
  }, []);
  const toRef = useRef<HTMLInputElement>(null);

  const shown = !minimized && !discarded;
  const hasRecipients = useRef(Boolean(fields.to.trim()));
  useEffect(() => {
    hasRecipients.current = Boolean(fields.to.trim());
  });
  useEffect(() => {
    // Opening, restoring or undoing a discard: replies continue in the body,
    // new messages start with recipients.
    if (shown) (hasRecipients.current ? bodyRef : toRef).current?.focus();
  }, [shown]);

  async function close() {
    const blocked = closingError(fieldsRef.current, pending(), failedCount());
    if (blocked) {
      setError(blocked);
      return;
    }
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const currentFields = fieldsRef.current;
      const value = toContent(state.content, currentFields);
      if (
        saved.current.id ||
        (!isEmpty(currentFields) &&
          JSON.stringify(value) !== saved.current.snapshot)
      ) {
        await persist(value);
        onSaved();
      }
      onClose();
    } catch {
      working.current = false;
      setError("Impossible d’enregistrer ce brouillon. Réessayez.");
      setBusy(false);
    }
  }
  async function send() {
    if (working.current) return;
    setError("");
    const currentFields = fieldsRef.current;
    const recipients = [
      currentFields.to,
      currentFields.cc,
      currentFields.bcc,
    ].map(parseAddresses);
    const invalid = recipients.flatMap((item) => item.invalid);
    if (invalid.length) {
      setError(`Vérifiez ces adresses : ${invalid.join(", ")}`);
      return;
    }
    if (!recipients[0]?.addresses.length) {
      setError("Ajoutez au moins un destinataire.");
      toRef.current?.focus();
      return;
    }
    const blocked = sendBlockReason(
      conversionRequired,
      pending(),
      failedCount(),
    );
    if (blocked) {
      setError(blocked);
      return;
    }
    if (
      !currentFields.textBody.trim() &&
      !currentFields.attachments.length &&
      emptyWarning !== currentFields
    ) {
      setEmptyWarning(currentFields);
      return;
    }
    // One send per draft, whatever triggers it (button, Ctrl+Enter, repeat).
    working.current = true;
    setBusy(true);
    try {
      const value = toContent(state.content, currentFields);
      if (!value.textBody && value.htmlBody)
        value.textBody = htmlToText(value.htmlBody);
      await persist(value);
      const id = saved.current.id;
      if (!id) throw new Error("Draft was not saved");
      // Undo send: the saved draft waits a few seconds before it goes out.
      setPendingSend(true);
      let cancelled = false;
      toast.notify({
        message: "Envoi du message…",
        duration: UNDO_SEND_MS,
        action: {
          label: "Annuler",
          onAction: () => {
            cancelled = true;
          },
        },
        onClose: () => {
          if (cancelled) {
            working.current = false;
            setBusy(false);
            setPendingSend(false);
            return;
          }
          void deliver(id);
        },
      });
    } catch {
      working.current = false;
      setError(
        "L’envoi n’a pas pu être confirmé. Vérifiez les Envoyés avant de réessayer.",
      );
      setBusy(false);
    }
  }
  async function deliver(id: string) {
    try {
      await mailClient.send({ accountId, draftId: id });
      // Accepted for delivery only: the outbound relay may still refuse it,
      // and then a delivery report arrives in the inbox.
      onNotice(
        "Message envoyé. S’il ne peut pas être distribué, vous recevrez un rapport.",
      );
      onSaved();
      onClose();
    } catch {
      working.current = false;
      setPendingSend(false);
      setError(
        "L’envoi n’a pas pu être confirmé. Vérifiez les Envoyés avant de réessayer.",
      );
      setBusy(false);
    }
  }
  /** Deletes the saved copy once any save in progress has finished. */
  async function removeSaved() {
    await queue.current;
    if (saved.current.id)
      await mailClient.deleteDraft({ accountId, draftId: saved.current.id });
    onSaved();
  }
  /** Saves a discarded draft again, as a new copy, after Undo. */
  function restore() {
    working.current = false;
    setBusy(false);
    return persist(
      toContent(state.content, fieldsRef.current),
      invalidRecipientFields(fieldsRef.current),
    ).then(onSaved, () => {
      setStatus("");
      setError("Impossible d’enregistrer ce brouillon. Réessayez.");
    });
  }
  async function discard() {
    if (pending()) {
      setError("Attendez la fin de l’envoi des pièces jointes.");
      return;
    }
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      // Deleted now, so closing the page cannot keep it; Undo saves the
      // content, which stays here, again.
      await removeSaved();
      if (isEmpty(fieldsRef.current)) {
        onNotice("Brouillon supprimé.");
        onClose();
        return;
      }
      resetSaved();
      onDiscard(restore);
    } catch {
      working.current = false;
      setError("Impossible de supprimer ce brouillon.");
      setBusy(false);
    }
  }
  const latest = useRef({ send, upload, onMinimize, expanded, fields });
  useEffect(() => {
    latest.current = { send, upload, onMinimize, expanded, fields };
  });
  const sectionRef = useComposerSection(latest, setDragging, setExpanded);

  if (discarded || pendingSend) return null;
  const title = fields.subject || "Nouveau message";
  if (minimized)
    return (
      <MinimizedComposer
        title={title}
        busy={busy}
        onRestore={() => onMinimize(false)}
        onClose={() => {
          // Restore the full composer so a blocked close can explain why.
          if (closingError(fieldsRef.current, pending(), failedCount()))
            onMinimize(false);
          void close();
        }}
      />
    );
  return (
    <>
      {expanded && (
        <div
          className="composer-backdrop"
          aria-hidden="true"
          onClick={() => setExpanded(false)}
        />
      )}
      <section
        className={`composer ${expanded ? "expanded" : ""} ${dragging ? "dragging" : ""}`}
        aria-label="Rédiger un message"
        ref={sectionRef}
      >
        <div className="compose-header">
          <strong className="compose-title">{title}</strong>
          <div>
            <button
              type="button"
              aria-label="Réduire le brouillon"
              onClick={() => onMinimize(true)}
            >
              <Icon name="minimize" size={16} />
            </button>
            <button
              type="button"
              aria-label={expanded ? "Taille normale" : "Agrandir le brouillon"}
              onClick={() => setExpanded(!expanded)}
            >
              <Icon name={expanded ? "restore" : "maximize"} size={16} />
            </button>
            <button
              type="button"
              aria-label="Enregistrer et fermer le brouillon"
              disabled={busy}
              onClick={() => {
                void close();
              }}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        </div>
        <div className="compose-fields">
          {from && (
            <label className="compose-row compose-from">
              <span>De</span>
              <select
                value={fields.from || from}
                disabled={busy}
                onChange={(event) =>
                  updateFields((value) => ({
                    ...value,
                    from: event.target.value === from ? "" : event.target.value,
                  }))
                }
              >
                <option value={from}>{from}</option>
                {fields.from &&
                  fields.from !== from &&
                  !aliases.some((alias) => alias.address === fields.from) && (
                    <option value={fields.from}>
                      {fields.from} (indisponible)
                    </option>
                  )}
                {aliases
                  .filter((alias) => alias.address !== from)
                  .map((alias) => (
                    <option key={alias.id} value={alias.address}>
                      {alias.address}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <div className="compose-row">
            <label htmlFor={`to-${state.key}`}>À</label>
            <input
              ref={toRef}
              id={`to-${state.key}`}
              value={fields.to}
              disabled={busy}
              onChange={(event) =>
                updateFields((value) => ({ ...value, to: event.target.value }))
              }
              placeholder="Destinataires, séparés par des virgules"
              autoComplete="email"
            />
            {!showCopies && (
              <button
                type="button"
                className="compose-copies"
                disabled={busy}
                onClick={() => setShowCopies(true)}
              >
                Cc Bcc
              </button>
            )}
          </div>
          {showCopies && (
            <>
              <label className="compose-row">
                <span>Cc</span>
                <input
                  value={fields.cc}
                  disabled={busy}
                  onChange={(event) =>
                    updateFields((value) => ({
                      ...value,
                      cc: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="compose-row">
                <span>Cci</span>
                <input
                  value={fields.bcc}
                  disabled={busy}
                  onChange={(event) =>
                    updateFields((value) => ({
                      ...value,
                      bcc: event.target.value,
                    }))
                  }
                />
              </label>
            </>
          )}
          <label className="compose-row">
            <span className="visually-hidden">Objet</span>
            <input
              className="compose-subject"
              value={fields.subject}
              placeholder="Objet"
              disabled={busy}
              onChange={(event) =>
                updateFields((value) => ({
                  ...value,
                  subject: event.target.value,
                }))
              }
            />
          </label>
          <ComposerBody
            onFiles={(files) => {
              void upload(files);
            }}
            html={fields.htmlBody}
            originalHtml={initial.htmlBody}
            conversionRequired={conversionRequired}
            editable={!busy}
            onPasteError={setError}
            onReady={setBodyRef}
            onConvert={() => {
              const htmlBody = serializeComposerDoc(
                parseComposerHtml(initial.htmlBody),
              );
              updateFields((value) => ({
                ...value,
                htmlBody,
                textBody: htmlToText(htmlBody),
                bodyEdited: true,
              }));
              focusConverted.current = true;
              setConversionRequired(false);
              setError("");
            }}
            onChange={(htmlBody, textBody) =>
              updateFields((value) => ({
                ...value,
                htmlBody,
                textBody,
                bodyEdited: true,
              }))
            }
          />
          <AttachmentList
            attachments={fields.attachments}
            failed={failedUploads}
            uploading={uploading}
            busy={busy}
            onRemove={(blobId) =>
              updateFields((value) => ({
                ...value,
                attachments: value.attachments.filter(
                  (item) => item.blobId !== blobId,
                ),
              }))
            }
            onRetry={retryUpload}
            onRemoveFailed={removeFailedUpload}
          />
          <IncompleteRecipientsNotice
            invalid={invalidRecipientFields(fields).length > 0}
          />
          {error && (
            <p className="compose-error" role="alert">
              {error}
            </p>
          )}
          {emptyWarning === fields && (
            <p className="compose-error" role="alert">
              Ce message n’a pas de texte. L’envoyer quand même ?
            </p>
          )}
        </div>
        <div className="compose-footer">
          <Button
            disabled={busy}
            onClick={() => {
              void send();
            }}
            aria-keyshortcuts="Control+Enter Meta+Enter"
          >
            {emptyWarning === fields ? "Envoyer quand même" : "Envoyer"}{" "}
            <Icon name="send" size={16} />
          </Button>
          <label className="compose-tool" title="Joindre des fichiers">
            <Icon name="paperclip" />
            <span className="visually-hidden">Joindre des fichiers</span>
            <input
              type="file"
              multiple
              disabled={busy}
              onChange={(event) => {
                const files = event.target.files;
                if (files) void upload([...files]);
                event.target.value = "";
              }}
            />
          </label>
          <span className="compose-status" aria-live="polite">
            {status}
          </span>
          <button
            type="button"
            className="compose-tool"
            onClick={() => {
              void discard();
            }}
            disabled={busy}
            aria-label="Supprimer le brouillon"
            title="Supprimer le brouillon"
          >
            <Icon name="trash" />
          </button>
        </div>
        {dragging && (
          <div className="compose-drop" aria-hidden="true">
            <Icon name="paperclip" size={28} />
            Déposez des fichiers pour les joindre
          </div>
        )}
      </section>
    </>
  );
}
