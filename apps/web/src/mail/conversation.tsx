import * as React from "react";
import type { Mailbox, Message } from "@opensuite/contracts";
import { useEffect, useRef, useState } from "react";
import type { Alias } from "../aliases/client.ts";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icons.tsx";
import { MessageView } from "./reading-pane.tsx";

/** Subject, folder and labels, with a control to open every message. */
function ConversationHeader({
  subject,
  folder,
  mailboxes,
  labels,
  allOpen,
  onToggleAll,
}: {
  subject: string;
  folder: Mailbox | undefined;
  mailboxes: Mailbox[];
  labels: string[];
  /** Undefined when there is a single message. */
  allOpen: boolean | undefined;
  onToggleAll: () => void;
}) {
  return (
    <header className="reading-subject">
      <h2 tabIndex={-1}>{subject}</h2>
      <div className="reading-tags">
        {folder && <span className="folder-pill">{folder.name}</span>}
        {labels.map((id) => (
          <span className="folder-pill label" key={id}>
            {mailboxes.find((item) => item.id === id)?.name ?? id}
          </span>
        ))}
        {allOpen !== undefined && (
          <button type="button" className="link-button" onClick={onToggleAll}>
            {allOpen ? "Tout réduire" : "Tout développer"}
          </button>
        )}
      </div>
    </header>
  );
}

function ReplyActions({
  message,
  onReply,
}: {
  message: Message;
  onReply: (message: Message, mode: "reply" | "all" | "forward") => void;
}) {
  return (
    <div className="reply-actions om-reply-bar">
      <Button variant="secondary" onClick={() => onReply(message, "reply")}>
        <Icon name="reply" size={18} /> Répondre
      </Button>
      {message.to.length + message.cc.length > 1 && (
        <Button variant="secondary" onClick={() => onReply(message, "all")}>
          <Icon name="replyAll" size={18} /> Répondre à tous
        </Button>
      )}
      <Button variant="secondary" onClick={() => onReply(message, "forward")}>
        <Icon name="forward" size={18} /> Transférer
      </Button>
    </div>
  );
}

/** The messages of one conversation; give it a `key` per conversation. */
export function Conversation({
  messages,
  focusMessageId,
  aliasesByMessage,
  folder,
  mailboxes,
  labels,
  onReply,
}: {
  messages: Message[];
  focusMessageId: string | null;
  aliasesByMessage: Record<string, Alias[]>;
  folder: Mailbox | undefined;
  mailboxes: Mailbox[];
  labels: string[];
  onReply: (message: Message, mode: "reply" | "all" | "forward") => void;
}) {
  const last = messages.at(-1);
  const [open, setOpen] = useState<Set<string>>(
    () =>
      new Set(
        messages
          .filter(
            (message, index) =>
              index === messages.length - 1 ||
              message.id === focusMessageId ||
              message.unread,
          )
          .map((message) => message.id),
      ),
  );
  const messageStack = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusMessageId) {
      const target = Array.from(messageStack.current?.children ?? []).find(
        (element) => element.getAttribute("data-message-id") === focusMessageId,
      );
      target?.scrollIntoView({ block: "start" });
    }
  }, [focusMessageId]);
  const allOpen = open.size === messages.length;
  // Like Gmail: the first message, a fold for the closed middle, the rest.
  const [unfolded, setUnfolded] = useState(false);
  const [closedLast, setClosedLast] = useState(false);
  const lastOpenIndex = messages.findLastIndex(
    (message, index) => index < messages.length - 1 && open.has(message.id),
  );
  const foldEnd = Math.max(lastOpenIndex, messages.length - 2);
  const folded =
    !unfolded && messages.length > 4
      ? messages.slice(1, foldEnd).filter((message) => !open.has(message.id))
      : [];
  const foldedIds = new Set(folded.map((message) => message.id));
  const firstFolded = folded[0]?.id;
  function toggle(id: string) {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  }
  return (
    <div className="reading-scroll">
      <ConversationHeader
        subject={messages[0]?.subject || "(Sans objet)"}
        folder={folder}
        mailboxes={mailboxes}
        labels={labels}
        allOpen={messages.length > 1 ? allOpen : undefined}
        onToggleAll={() => {
          setUnfolded(true);
          setClosedLast(false);
          setOpen(
            allOpen
              ? new Set(last ? [last.id] : [])
              : new Set(messages.map((message) => message.id)),
          );
        }}
      />
      <div className="message-stack" ref={messageStack}>
        {messages.map((message) =>
          message.id === firstFolded ? (
            <button
              key="fold"
              type="button"
              className="om-fold"
              onClick={() => setUnfolded(true)}
            >
              <span className="om-fold-count">{folded.length}</span>
              messages plus anciens
            </button>
          ) : foldedIds.has(message.id) ? null : (
            <MessageView
              key={message.id}
              message={message}
              aliases={aliasesByMessage[message.id] ?? []}
              expanded={
                message.id === last?.id ? !closedLast : open.has(message.id)
              }
              onToggle={() => {
                if (message.id === last?.id) setClosedLast(!closedLast);
                else toggle(message.id);
              }}
            />
          ),
        )}
      </div>
      {last && <ReplyActions message={last} onReply={onReply} />}
    </div>
  );
}
