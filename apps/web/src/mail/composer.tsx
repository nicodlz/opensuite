import * as React from "react";
import type { DraftContent } from "@opensuite/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icons.tsx";
import { useToast } from "../ui/toast.tsx";

/** How long a sent message can still be called back. */
const UNDO_SEND_MS = 5000;
import { accountId, mailClient } from "./client.ts";
import {
  AttachmentList,
  MinimizedComposer,
  formatSize,
  type Attachment,
} from "./composer-parts.tsx";
import { parseAddresses } from "./model.ts";

export type ComposerState = {
  key: string;
  draftId: string | null;
  content: DraftContent;
};
type Fields = {
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  textBody: string;
  attachments: Attachment[];
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
const joinAddresses = (list: { email: string }[]) =>
  list.map((address) => address.email).join(", ");
function toContent(base: DraftContent, fields: Fields): DraftContent {
  return {
    ...base,
    from: fields.from || undefined,
    to: parseAddresses(fields.to).addresses,
    cc: parseAddresses(fields.cc).addresses,
    bcc: parseAddresses(fields.bcc).addresses,
    subject: fields.subject,
    textBody: fields.textBody,
    htmlBody: fields.textBody
      ? `<p>${escapeHtml(fields.textBody).replaceAll("\n", "<br>")}</p>`
      : "",
    attachmentBlobIds: fields.attachments.map((item) => item.blobId),
  };
}
const isEmpty = (fields: Fields) =>
  !fields.to.trim() &&
  !fields.cc.trim() &&
  !fields.bcc.trim() &&
  !fields.subject.trim() &&
  !fields.textBody.trim() &&
  fields.attachments.length === 0;
function readBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      if (typeof reader.result === "string")
        resolve(reader.result.replace(/^data:[^,]*,/, ""));
      else reject(new Error("Lecture impossible"));
    });
    reader.addEventListener("error", () =>
      reject(reader.error ?? new Error("Lecture impossible")),
    );
    reader.readAsDataURL(file);
  });
}
const hasFiles = (event: DragEvent) =>
  event.dataTransfer?.types.includes("Files") ?? false;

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
  const [initial] = useState<Fields>(() => ({
    from: state.content.from ?? "",
    to: joinAddresses(state.content.to),
    cc: joinAddresses(state.content.cc),
    bcc: joinAddresses(state.content.bcc),
    subject: state.content.subject,
    textBody: state.content.textBody,
    attachments: state.content.attachmentBlobIds.map((blobId) => ({
      blobId,
      name: "Pièce jointe",
    })),
  }));
  const [fields, setFields] = useState<Fields>(initial);
  const [showCopies, setShowCopies] = useState(
    state.content.cc.length > 0 || state.content.bcc.length > 0,
  );
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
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
  // Compare in the form the composer saves, so opening a draft or a reply
  // without changing it writes nothing.
  const saved = useRef({
    id: state.draftId,
    snapshot: JSON.stringify(toContent(state.content, initial)),
  });
  const working = useRef(false);
  const draftIdListener = useRef(onDraftId);
  useEffect(() => {
    draftIdListener.current = onDraftId;
  });
  const queue = useRef<Promise<void>>(Promise.resolve());
  const bodyRef = useRef<HTMLTextAreaElement>(null);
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

  const persist = useCallback((value: DraftContent) => {
    const run = queue.current.then(async () => {
      const snapshot = JSON.stringify(value);
      if (saved.current.id && snapshot === saved.current.snapshot)
        return undefined;
      setStatus("Enregistrement…");
      const result = saved.current.id
        ? await mailClient.updateDraft({
            accountId,
            draftId: saved.current.id,
            draft: value,
          })
        : await mailClient.createDraft({ accountId, draft: value });
      saved.current = { id: result.id, snapshot };
      draftIdListener.current?.(result.id);
      setStatus("Brouillon enregistré");
      setError((current) =>
        current.startsWith("Impossible d’enregistrer") ? "" : current,
      );
      return undefined;
    });
    queue.current = run.catch(() => undefined);
    return run;
  }, []);

  useEffect(() => {
    if (busy || discarded) return undefined;
    const value = toContent(state.content, fields);
    if (JSON.stringify(value) === saved.current.snapshot) return undefined;
    if (!saved.current.id && isEmpty(fields)) return undefined;
    const timer = window.setTimeout(() => {
      persist(value).catch(() => {
        setStatus("");
        setError("Impossible d’enregistrer ce brouillon. Réessayez.");
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [fields, busy, discarded, state.content, persist]);

  async function close() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const value = toContent(state.content, fields);
      if (
        saved.current.id ||
        (!isEmpty(fields) && JSON.stringify(value) !== saved.current.snapshot)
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
    setError("");
    const recipients = [fields.to, fields.cc, fields.bcc].map(parseAddresses);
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
    if (uploading) {
      setError("Attendez la fin de l’envoi des pièces jointes.");
      return;
    }
    if (
      !fields.textBody.trim() &&
      !fields.attachments.length &&
      emptyWarning !== fields
    ) {
      setEmptyWarning(fields);
      return;
    }
    // One send per draft, whatever triggers it (button, Ctrl+Enter, repeat).
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await persist(toContent(state.content, fields));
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
    return persist(toContent(state.content, latest.current.fields)).then(
      onSaved,
      () => {
        setStatus("");
        setError("Impossible d’enregistrer ce brouillon. Réessayez.");
      },
    );
  }
  async function discard() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      // Deleted now, so closing the page cannot keep it; Undo saves the
      // content, which stays here, again.
      await removeSaved();
      if (isEmpty(fields)) {
        onNotice("Brouillon supprimé.");
        onClose();
        return;
      }
      saved.current = { id: null, snapshot: "" };
      onDiscard(restore);
    } catch {
      working.current = false;
      setError("Impossible de supprimer ce brouillon.");
      setBusy(false);
    }
  }
  async function uploadOne(file: File) {
    setUploading((count) => count + 1);
    try {
      const attachment = await mailClient.upload({
        accountId,
        name: file.name,
        type: file.type || "application/octet-stream",
        base64: await readBase64(file),
      });
      setFields((value) => ({
        ...value,
        attachments: [
          ...value.attachments,
          { blobId: attachment.blobId, name: file.name, size: file.size },
        ],
      }));
      setStatus(`${file.name} attached (${formatSize(file.size)})`);
    } catch {
      setError(`Impossible d’envoyer ${file.name}.`);
    } finally {
      setUploading((count) => count - 1);
    }
  }
  const upload = (files: Iterable<File>) =>
    Promise.all(Array.from(files, uploadOne));
  const latest = useRef({ send, upload, onMinimize, expanded, fields });
  useEffect(() => {
    latest.current = { send, upload, onMinimize, expanded, fields };
  });
  // Native listeners keep the section a plain landmark for assistive tech.
  const sectionRef = useCallback((section: HTMLElement | null) => {
    if (!section) return undefined;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    section.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          if (!event.repeat) void latest.current.send();
        } else if (event.key === "Escape") {
          event.preventDefault();
          if (latest.current.expanded) setExpanded(false);
          else latest.current.onMinimize(true);
        }
      },
      options,
    );
    section.addEventListener(
      "dragenter",
      (event) => {
        if (hasFiles(event)) setDragging(true);
      },
      options,
    );
    section.addEventListener(
      "dragover",
      (event) => {
        if (!hasFiles(event) || !event.dataTransfer) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      },
      options,
    );
    section.addEventListener(
      "dragleave",
      (event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !section.contains(event.relatedTarget)
        )
          setDragging(false);
      },
      options,
    );
    section.addEventListener(
      "drop",
      (event) => {
        if (!hasFiles(event) || !event.dataTransfer) return;
        event.preventDefault();
        setDragging(false);
        void latest.current.upload(event.dataTransfer.files);
      },
      options,
    );
    return () => controller.abort();
  }, []);

  if (discarded || pendingSend) return null;
  const title = fields.subject || "Nouveau message";
  if (minimized)
    return (
      <MinimizedComposer
        title={title}
        busy={busy}
        onRestore={() => onMinimize(false)}
        onClose={() => {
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
                onChange={(event) =>
                  setFields({
                    ...fields,
                    from: event.target.value === from ? "" : event.target.value,
                  })
                }
              >
                <option value={from}>{from}</option>
                {fields.from &&
                  fields.from !== from &&
                  !aliases.some((alias) => alias.address === fields.from) && (
                    <option value={fields.from}>
                      {fields.from} (unavailable)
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
              onChange={(event) =>
                setFields({ ...fields, to: event.target.value })
              }
              placeholder="Destinataires, séparés par des virgules"
              autoComplete="email"
            />
            {!showCopies && (
              <button
                type="button"
                className="compose-copies"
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
                  onChange={(event) =>
                    setFields({ ...fields, cc: event.target.value })
                  }
                />
              </label>
              <label className="compose-row">
                <span>Cci</span>
                <input
                  value={fields.bcc}
                  onChange={(event) =>
                    setFields({ ...fields, bcc: event.target.value })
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
              onChange={(event) =>
                setFields({ ...fields, subject: event.target.value })
              }
            />
          </label>
          <label className="visually-hidden" htmlFor={`body-${state.key}`}>
            Message body
          </label>
          <textarea
            ref={bodyRef}
            id={`body-${state.key}`}
            value={fields.textBody}
            onChange={(event) =>
              setFields({ ...fields, textBody: event.target.value })
            }
            placeholder="Rédigez votre message…"
          />
          <AttachmentList
            attachments={fields.attachments}
            uploading={uploading}
            onRemove={(blobId) =>
              setFields({
                ...fields,
                attachments: fields.attachments.filter(
                  (item) => item.blobId !== blobId,
                ),
              })
            }
          />
          {error && (
            <p className="compose-error" role="alert">
              {error}
            </p>
          )}
          {emptyWarning === fields && (
            <p className="compose-error" role="alert">
              This message has no text. Send it anyway?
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
            Drop files to attach
          </div>
        )}
      </section>
    </>
  );
}
