import * as React from "react";
import type { Message } from "@opensuite/contracts";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Alias } from "../aliases/client.ts";
import { aliasState } from "../aliases/model.ts";
import { expireSession } from "../auth/components.tsx";
import { Icon } from "../ui/icons.tsx";
import { accountId, mailClient } from "./client.ts";
import { InvitationCard } from "./invitation-card.tsx";
import { mayHaveInvitation } from "./invitation-model.ts";
import { avatarTone, formatDate, formatFullDate, initials } from "./model.ts";
import { ReadingToolbar } from "./reading-toolbar.tsx";
import { sanitizeEmail } from "./sanitize.ts";

async function download(blobId: string, name: string) {
  try {
    const { url } = await mailClient.download({ accountId, blobId });
    const response = await fetch(url);
    if (response.status === 401) expireSession();
    if (!response.ok) throw new Error("Download failed");
    const objectUrl = URL.createObjectURL(
      new Blob([await response.blob()], { type: "application/octet-stream" }),
    );
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = name;
    link.rel = "noopener noreferrer";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    return true;
  } catch {
    return false;
  }
}
function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
const recipientNames = (message: Message, ownEmail: string) =>
  [...message.to, ...message.cc]
    .map((address) =>
      address.email.toLowerCase() === ownEmail.toLowerCase()
        ? "moi"
        : (address.name ?? address.email),
    )
    .join(", ");
function formatSize(bytes: number) {
  if (bytes < 1024 * 1024)
    return `${String(Math.max(1, Math.ceil(bytes / 1024)))} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
}
type ReplyMode = "reply" | "all" | "forward";

/** Loads inline CID images once per message, as same-origin blob URLs. */
function useInlineImages(message: Message) {
  const [images, setImages] = useState<Record<string, string>>({});
  const parts = message.attachments.filter(
    (part) => part.cid && /^image\/(png|jpeg|gif|webp)$/i.test(part.type),
  );
  const signature = parts.map((part) => `${part.blobId}:${part.cid}`).join();
  useEffect(() => {
    if (!signature) return undefined;
    let cancelled = false;
    const urls: string[] = [];
    void Promise.all(
      parts.map(async (part) => {
        try {
          const { url } = await mailClient.download({
            accountId,
            blobId: part.blobId,
          });
          const target = new URL(url, window.location.origin);
          if (
            target.origin !== window.location.origin &&
            target.protocol !== "blob:"
          )
            return null;
          const response = await fetch(target);
          if (response.status === 401) expireSession();
          if (!response.ok) return null;
          const objectUrl = URL.createObjectURL(
            new Blob([await response.blob()], { type: part.type }),
          );
          if (cancelled) {
            URL.revokeObjectURL(objectUrl);
            return null;
          }
          urls.push(objectUrl);
          return [part.cid?.replace(/^<|>$/g, "") ?? "", objectUrl] satisfies [
            string,
            string,
          ];
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (!cancelled)
        setImages(
          Object.fromEntries(entries.filter((entry) => entry !== null)),
        );
      return undefined;
    });
    return () => {
      cancelled = true;
      for (const url of urls) URL.revokeObjectURL(url);
    };
    // The signature captures every input that changes the loaded parts.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  return images;
}

function MessageFrame({ title, srcDoc }: { title: string; srcDoc: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(160);
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return undefined;
    let observer: ResizeObserver | undefined;
    function measure() {
      const body = frame?.contentDocument?.body;
      if (!body) return;
      setHeight(Math.ceil(body.scrollHeight) + 8);
      observer?.disconnect();
      observer = new ResizeObserver(() =>
        setHeight(Math.ceil(body.scrollHeight) + 8),
      );
      observer.observe(body);
    }
    frame.addEventListener("load", measure);
    measure();
    return () => {
      frame.removeEventListener("load", measure);
      observer?.disconnect();
    };
  }, []);
  return (
    <iframe
      ref={ref}
      title={title}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      srcDoc={srcDoc}
      className="message-frame"
      style={{ height }}
    />
  );
}

function MessageView({
  message,
  expanded,
  onToggle,
  aliases,
  onReply,
  ownEmail,
}: {
  ownEmail: string;
  message: Message;
  aliases: Alias[];
  expanded: boolean;
  onToggle: () => void;
  onReply: (message: Message, mode: ReplyMode) => void;
}) {
  const [images, setImages] = useState(false);
  const [attachmentError, setAttachmentError] = useState(false);
  const inlineImages = useInlineImages(message);
  const sender = message.from.name ?? message.from.email;
  const sanitized = useMemo(
    () =>
      expanded
        ? sanitizeEmail(
            message.htmlBody ||
              `<p>${escapeHtml(message.textBody).replaceAll("\n", "<br>")}</p>`,
            images,
            inlineImages,
          )
        : null,
    [expanded, message.htmlBody, message.textBody, images, inlineImages],
  );
  if (!expanded || !sanitized)
    return (
      <button
        type="button"
        className="message collapsed"
        data-message-id={message.id}
        onClick={onToggle}
        aria-expanded="false"
      >
        <span
          className="message-avatar"
          data-tone={avatarTone(message.from.email)}
          aria-hidden="true"
        >
          {initials(sender)}
        </span>
        <strong>{sender}</strong>
        <span className="message-snippet">
          {message.textBody.slice(0, 160)}
        </span>
        <time dateTime={message.sentAt}>{formatDate(message.sentAt)}</time>
      </button>
    );
  const recipients = recipientNames(message, ownEmail);
  return (
    <article className="message" data-message-id={message.id}>
      <div className="message-header">
        <span
          className="message-avatar"
          data-tone={avatarTone(message.from.email)}
          aria-hidden="true"
        >
          {initials(sender)}
        </span>
        <div className="message-meta">
          <p>
            <strong>{sender}</strong>{" "}
            <span className="message-address">
              &lt;{message.from.email}&gt;
            </span>
          </p>
          <p className="message-recipients">À {recipients || "—"}</p>
          {aliases.map((alias) => (
            <p
              className="message-alias"
              key={alias.id}
              title="Déduit des en-têtes du message ; le destinataire réel de l’enveloppe peut être différent."
            >
              Alias destinataire reconnu : {alias.address} (
              {alias.enabled ? aliasState(alias) : "Désactivé"})
            </p>
          ))}
          {aliases.length > 0 && (
            <p className="message-recipients">
              Déduit des en-têtes du message ; le destinataire réel peut être
              différent.
            </p>
          )}
        </div>
        <div className="message-side">
          <time
            dateTime={message.sentAt}
            title={formatFullDate(message.sentAt)}
          >
            {formatDate(message.sentAt)}
          </time>
          <button
            type="button"
            className="tool-button"
            aria-label={`Répondre à ${sender}`}
            title="Répondre (R)"
            onClick={() => onReply(message, "reply")}
          >
            <Icon name="reply" size={18} />
          </button>
          <button
            type="button"
            className="tool-button message-forward"
            aria-label={`Transférer le message de ${sender}`}
            title="Transférer (F)"
            onClick={() => onReply(message, "forward")}
          >
            <Icon name="forward" size={18} />
          </button>
        </div>
      </div>
      {mayHaveInvitation(message) && <InvitationCard message={message} />}
      {sanitized.blockedImages && (
        <div className="image-notice">
          <Icon name="settings" size={16} />
          <span>
            Les images distantes sont bloquées pour protéger votre vie privée.
          </span>
          <button type="button" onClick={() => setImages(true)}>
            Afficher les images
          </button>
        </div>
      )}
      <MessageFrame title={`Message de ${sender}`} srcDoc={sanitized.srcDoc} />
      {attachmentError && (
        <p role="alert" className="message-error">
          Impossible de télécharger la pièce jointe. Réessayez.
        </p>
      )}
      {message.attachments.length > 0 && (
        <ul className="attachment-list" aria-label="Pièces jointes">
          {message.attachments.map((attachment) => (
            <li key={attachment.id}>
              <button
                type="button"
                onClick={() => {
                  void download(attachment.blobId, attachment.name).then(
                    (success) => setAttachmentError(!success),
                  );
                }}
              >
                <span className="attachment-icon" aria-hidden="true">
                  <Icon name="download" size={16} />
                </span>
                <span className="attachment-name">{attachment.name}</span>
                <span className="visually-hidden">, télécharger</span>
                <small>{formatSize(attachment.size)}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

/** The open conversation's actions above its content (`children`). */
export function ReadingPane({
  children,
  ...toolbar
}: React.ComponentProps<typeof ReadingToolbar> & { children: ReactNode }) {
  return (
    <>
      <ReadingToolbar {...toolbar} />
      <div className="reading-body">{children}</div>
    </>
  );
}

export { MessageView };
