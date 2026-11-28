import * as React from "react";
import type { Mailbox, Message } from "@opensuite/contracts";
import { useEffect, useRef, useState } from "react";
import type { Alias } from "../aliases/client.ts";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icons.tsx";
import { MessageView } from "./reading-pane.tsx";

type ReplyMode = "reply" | "all" | "forward";

/** Subject, folder and labels, with a control to open every message. */
function ConversationHeader({
  subject,
  folder,
  mailboxes,
  labels,
  count,
  allOpen,
  onToggleAll,
}: {
  subject: string;
  folder: Mailbox | undefined;
  mailboxes: Mailbox[];
  labels: string[];
  count: number;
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
          <>
            <span className="reading-count">{count} messages</span>
            <button type="button" className="link-button" onClick={onToggleAll}>
              {allOpen ? "Tout réduire" : "Tout développer"}
            </button>
          </>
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
  onReply: (message: Message, mode: ReplyMode) => void;
}) {
  const several = message.to.length + message.cc.length > 1;
  return (
    <div className="reply-actions">
      <Button variant="secondary" onClick={() => onReply(message, "reply")}>
        <Icon name="reply" size={18} /> Répondre
      </Button>
      {several && (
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

/**
 * Which messages show: the last, the one a notification points to and the
 * unread ones are open; with more than four messages, the closed ones in the
 * middle fold into one "older messages" line, as in Gmail.
 */
export function initialOpen(
  messages: Message[],
  focusMessageId: string | null,
) {
  return new Set(
    messages
      .filter(
        (message, index) =>
          index === messages.length - 1 ||
          message.id === focusMessageId ||
          message.unread,
      )
      .map((message) => message.id),
  );
}
export function foldedRange(messages: Message[], open: ReadonlySet<string>) {
  if (messages.length <= 4) return null;
  // Keep the first and the last two in view; fold the closed ones between.
  const middle = messages.slice(1, -2);
  const firstOpen = middle.findIndex((message) => open.has(message.id));
  const end = firstOpen < 0 ? middle.length : firstOpen;
  return end >= 2 ? { start: 1, end: 1 + end } : null;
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
  ownEmail,
}: {
  ownEmail: string;
  messages: Message[];
  focusMessageId: string | null;
  aliasesByMessage: Record<string, Alias[]>;
  folder: Mailbox | undefined;
  mailboxes: Mailbox[];
  labels: string[];
  onReply: (message: Message, mode: ReplyMode) => void;
}) {
  const last = messages.at(-1);
  const [open, setOpen] = useState<Set<string>>(() =>
    initialOpen(messages, focusMessageId),
  );
  const [unfolded, setUnfolded] = useState(false);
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
  const folded = unfolded ? null : foldedRange(messages, open);
  return (
    <div className="reading-scroll">
      <ConversationHeader
        subject={messages[0]?.subject || "(Sans objet)"}
        folder={folder}
        mailboxes={mailboxes}
        labels={labels}
        count={messages.length}
        allOpen={messages.length > 1 ? allOpen : undefined}
        onToggleAll={() => {
          setUnfolded(!allOpen);
          setOpen(
            allOpen
              ? new Set(last ? [last.id] : [])
              : new Set(messages.map((message) => message.id)),
          );
        }}
      />
      <div className="message-stack" ref={messageStack}>
        {messages.map((message, index) => {
          if (folded && index > folded.start && index < folded.end) return null;
          if (folded && index === folded.start)
            return (
              <button
                key="folded"
                type="button"
                className="message-fold"
                onClick={() => setUnfolded(true)}
              >
                <span>{folded.end - folded.start}</span>
                messages plus anciens
              </button>
            );
          return (
            <MessageView
              key={message.id}
              message={message}
              aliases={aliasesByMessage[message.id] ?? []}
              expanded={open.has(message.id) || message.id === last?.id}
              onToggle={() => setOpen(new Set([...open, message.id]))}
              onReply={onReply}
              ownEmail={ownEmail}
            />
          );
        })}
      </div>
      {last && <ReplyActions message={last} onReply={onReply} />}
    </div>
  );
}
