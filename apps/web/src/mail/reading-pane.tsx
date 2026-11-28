import * as React from "react";
import type { Message } from "@opensuite/contracts";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Alias } from "../aliases/client.ts";
import { aliasState } from "../aliases/model.ts";
import { useBoundSessionExpiry } from "../auth/session-boundary.tsx";
import { Icon } from "../ui/icons.tsx";
import { accountId, useMailClient, useAttachmentFetch } from "./client.ts";
import { InvitationCard } from "./invitation-card.tsx";
import { mayHaveInvitation } from "./invitation-model.ts";
import { formatDate, formatFullDate, initials } from "./model.ts";
import { AttachmentChips } from "./message-attachments.tsx";
import { ReadingToolbar } from "./reading-toolbar.tsx";
import { useSwipe } from "./swipe.ts";
import { sanitizeEmail } from "./sanitize.ts";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
const name = (address: Message["from"]) => address.name ?? address.email;
const list = (items: Message["from"][]) => items.map(name).join(", ");

/** "à moi, Léa" under the sender, which opens the full addressing. */
function Addressing({ message }: { message: Message }) {
  const [open, setOpen] = useState(false);
  const short =
    list([...message.to, ...message.cc]) || "destinataires non divulgués";
  return (
    <div className="om-addressing">
      <button
        type="button"
        className="om-addressing-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>à {short}</span>
        <Icon name="chevronDown" size={14} />
      </button>
      {open && (
        <dl className="om-addressing-details">
          <dt>De</dt>
          <dd>
            {name(message.from)} &lt;{message.from.email}&gt;
          </dd>
          {message.to.length > 0 && (
            <>
              <dt>À</dt>
              <dd>
                {message.to
                  .map((item) => `${name(item)} <${item.email}>`)
                  .join(", ")}
              </dd>
            </>
          )}
          {message.cc.length > 0 && (
            <>
              <dt>Cc</dt>
              <dd>
                {message.cc
                  .map((item) => `${name(item)} <${item.email}>`)
                  .join(", ")}
              </dd>
            </>
          )}
          <dt>Date</dt>
          <dd>{formatFullDate(message.sentAt)}</dd>
        </dl>
      )}
    </div>
  );
}

/** Loads inline CID images once per message, as same-origin blob URLs. */
function useInlineImages(message: Message) {
  const mailClient = useMailClient();
  const fetchAttachment = useAttachmentFetch();
  const expire = useBoundSessionExpiry();
  const [loaded, setLoaded] = useState<{
    parts: Message["attachments"];
    images: Record<string, string>;
  } | null>(null);
  const parts = useMemo(
    () =>
      message.attachments.filter(
        (part) => part.cid && /^image\/(png|jpeg|gif|webp)$/i.test(part.type),
      ),
    [message.attachments],
  );
  useEffect(() => {
    if (!parts.length) return undefined;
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
          const response = await fetchAttachment(target);
          if (response.status === 401) expire();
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
        setLoaded({
          parts,
          images: Object.fromEntries(entries.filter((entry) => entry !== null)),
        });
      return undefined;
    });
    return () => {
      cancelled = true;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [parts, mailClient, fetchAttachment, expire]);
  return loaded?.parts === parts ? loaded.images : {};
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
}: {
  message: Message;
  aliases: Alias[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const [images, setImages] = useState(false);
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
        <span className="message-avatar" aria-hidden="true">
          {initials(sender)}
        </span>
        <span className="om-collapsed-text">
          <strong>{sender}</strong>
          <span className="message-snippet">
            {message.textBody.slice(0, 160)}
          </span>
        </span>
        {message.attachments.some((part) => !part.cid) && (
          <Icon name="paperclip" size={14} />
        )}
        <time dateTime={message.sentAt}>{formatDate(message.sentAt)}</time>
      </button>
    );
  return (
    <article className="message om-message" data-message-id={message.id}>
      <div className="message-header om-message-header">
        <span className="message-avatar" aria-hidden="true">
          {initials(sender)}
        </span>
        <div className="message-meta">
          <p className="om-sender">
            <strong>{sender}</strong>
            <time
              dateTime={message.sentAt}
              title={formatFullDate(message.sentAt)}
            >
              {formatDate(message.sentAt)}
            </time>
          </p>
          <Addressing message={message} />
          {aliases.map((alias) => (
            <p
              className="message-alias"
              key={alias.id}
              title="Déduit des en-têtes ; le destinataire réel peut différer."
            >
              Alias destinataire : {alias.address} (
              {alias.enabled ? aliasState(alias) : "Désactivé"})
            </p>
          ))}
        </div>
        <button
          type="button"
          className="om-collapse"
          aria-label="Réduire le message"
          onClick={onToggle}
        >
          <Icon name="minus" size={16} />
        </button>
      </div>
      {mayHaveInvitation(message) && <InvitationCard message={message} />}
      {sanitized.blockedImages && (
        <div className="image-notice">
          <Icon name="settings" size={16} />
          <span>Images distantes bloquées pour votre confidentialité.</span>
          <button type="button" onClick={() => setImages(true)}>
            Afficher les images
          </button>
        </div>
      )}
      <MessageFrame title={`Message de ${sender}`} srcDoc={sanitized.srcDoc} />
      <AttachmentChips parts={message.attachments} />
    </article>
  );
}

/**
 * The open conversation's actions above its content (`children`). On touch
 * screens, swiping sideways moves between conversations and a swipe from
 * the left edge goes back to the list.
 */
export function ReadingPane({
  children,
  ...toolbar
}: React.ComponentProps<typeof ReadingToolbar> & { children: ReactNode }) {
  const swipe = useSwipe({ onBack: toolbar.onBack, onStep: toolbar.onStep });
  return (
    <>
      <ReadingToolbar {...toolbar} />
      <div className="om-swipe" {...swipe}>
        {children}
      </div>
    </>
  );
}

export { MessageView };
