import * as React from "react";
import type { Mailbox, ThreadSummary } from "@opensuite/contracts";
import { memo, useEffect, useRef } from "react";
import { Icon, type IconName } from "../ui/icons.tsx";
import {
  avatarTone,
  formatDate,
  formatFullDate,
  initials,
  participantNames,
} from "./model.ts";
import type { SwipeAction } from "./prefs.ts";
import { useRowSwipe, type SwipeSide } from "./row-swipe.ts";

export type QuickAction =
  | { type: "archive" }
  | { type: "trash" }
  | { type: "read"; value: boolean }
  | { type: "star"; value: boolean };

const swipeIcon: Record<SwipeAction, IconName> = {
  archive: "archive",
  trash: "trash",
  read: "unread",
  none: "close",
};
function swipeText(action: SwipeAction, unread: boolean) {
  if (action === "archive") return "Archiver";
  if (action === "trash") return "Supprimer";
  if (action === "read")
    return unread ? "Marquer comme lu" : "Marquer comme non lu";
  return "";
}

/** Buttons shown on a row under a mouse pointer or keyboard focus. */
function QuickActions({
  unread,
  canArchive,
  onQuick,
}: {
  unread: boolean;
  canArchive: boolean;
  onQuick: (change: QuickAction) => void;
}) {
  const read = unread ? "Marquer comme lu" : "Marquer comme non lu";
  return (
    <span className="thread-actions">
      {canArchive && (
        <button
          type="button"
          aria-label="Archiver la conversation"
          title="Archiver (E)"
          onClick={() => onQuick({ type: "archive" })}
        >
          <Icon name="archive" size={18} />
        </button>
      )}
      <button
        type="button"
        aria-label="Supprimer la conversation"
        title="Supprimer (#)"
        onClick={() => onQuick({ type: "trash" })}
      >
        <Icon name="trash" size={18} />
      </button>
      <button
        type="button"
        aria-label={read}
        title={read}
        onClick={() => onQuick({ type: "read", value: unread })}
      >
        <Icon name={unread ? "check" : "unread"} size={18} />
      </button>
    </span>
  );
}

function Reveal({
  side,
  action,
  unread,
}: {
  side: SwipeSide;
  action: SwipeAction;
  unread: boolean;
}) {
  if (action === "none") return null;
  return (
    <span className={`reveal reveal-${side}`} data-action={action}>
      <Icon name={swipeIcon[action]} size={22} />
      <span>{swipeText(action, unread)}</span>
    </span>
  );
}

export type ThreadRowProps = {
  thread: ThreadSummary;
  ownEmail: string;
  selected: boolean;
  checked: boolean;
  /** Some row is ticked: tapping a row ticks it instead of opening it. */
  selecting: boolean;
  labels: Mailbox[];
  swipe: Record<SwipeSide, SwipeAction>;
  canArchive: boolean;
  onOpen: (id: string) => void;
  onCheck: (id: string, value: boolean, range: boolean) => void;
  onPrefetch: (id: string) => void;
  onQuick: (id: string, change: QuickAction) => void;
  onSwipe: (id: string, action: SwipeAction) => void;
};

function ThreadRowView({
  thread,
  ownEmail,
  selected,
  checked,
  selecting,
  labels,
  swipe,
  canArchive,
  onOpen,
  onCheck,
  onPrefetch,
  onQuick,
  onSwipe,
}: ThreadRowProps) {
  const row = useRef<HTMLLIElement>(null);
  const open = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (selected) open.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  useRowSwipe(row, {
    enabled: { right: swipe.right !== "none", left: swipe.left !== "none" },
    removes: (side) => swipe[side] === "archive" || swipe[side] === "trash",
    onSwipe: (side) => onSwipe(thread.id, swipe[side]),
    onLongPress: () => onCheck(thread.id, !checked, false),
  });
  const person = thread.participants[0];
  const sender = person?.name ?? person?.email ?? "Expéditeur inconnu";
  const names = participantNames(thread.participants, ownEmail) || sender;
  return (
    <li
      ref={row}
      className={`thread-row ${selected ? "selected" : ""} ${thread.unread ? "unread" : ""} ${checked ? "checked" : ""}`}
    >
      <div className="thread-reveal" aria-hidden="true">
        <Reveal side="right" action={swipe.right} unread={thread.unread} />
        <Reveal side="left" action={swipe.left} unread={thread.unread} />
      </div>
      <div className="thread-swipe">
        <label
          className="thread-select"
          data-tone={avatarTone(person?.email ?? sender)}
        >
          <span className="thread-avatar" aria-hidden="true">
            {initials(sender)}
          </span>
          <span className="thread-checkmark" aria-hidden="true">
            <Icon name="check" size={18} />
          </span>
          <input
            type="checkbox"
            checked={checked}
            aria-label={`Sélectionner la conversation de ${sender}`}
            onClick={(event) => {
              event.stopPropagation();
              onCheck(thread.id, event.currentTarget.checked, event.shiftKey);
            }}
            onChange={() => undefined}
          />
        </label>
        <button
          type="button"
          className={`thread-star ${thread.starred ? "on" : ""}`}
          aria-label={thread.starred ? "Ne plus suivre" : "Suivre"}
          title={thread.starred ? "Ne plus suivre (S)" : "Suivre (S)"}
          aria-pressed={thread.starred}
          onClick={() =>
            onQuick(thread.id, { type: "star", value: !thread.starred })
          }
        >
          <Icon name="star" size={18} filled={thread.starred} />
        </button>
        <button
          ref={open}
          type="button"
          className="thread-open"
          data-thread-id={thread.id}
          aria-current={selected ? "true" : undefined}
          onClick={(event) => {
            if (selecting) onCheck(thread.id, !checked, event.shiftKey);
            else onOpen(thread.id);
          }}
          onPointerEnter={() => onPrefetch(thread.id)}
          onFocus={() => onPrefetch(thread.id)}
        >
          {thread.unread && <span className="thread-dot" aria-hidden="true" />}
          <span className="thread-sender">
            {thread.unread && <span className="visually-hidden">Non lu, </span>}
            <span className="thread-names">{names}</span>
            {thread.messageCount > 1 && (
              <span
                className="thread-count"
                aria-label={`${String(thread.messageCount)} messages`}
              >
                {thread.messageCount}
              </span>
            )}
          </span>
          <span className="thread-text">
            <span className="thread-subject">
              {thread.subject || "(Sans objet)"}
            </span>
            {thread.preview && (
              <span className="thread-preview">
                <span className="thread-dash" aria-hidden="true">
                  {" "}
                  –{" "}
                </span>
                {thread.preview}
              </span>
            )}
          </span>
          {labels.length > 0 && (
            <span className="thread-tags">
              {labels.map((label) => (
                <span key={label.id}>{label.name}</span>
              ))}
            </span>
          )}
          <span className="thread-meta">
            {thread.hasAttachment && (
              <Icon name="paperclip" size={16} label="Pièce jointe" />
            )}
            <time
              dateTime={thread.updatedAt}
              title={formatFullDate(thread.updatedAt)}
            >
              {formatDate(thread.updatedAt)}
            </time>
          </span>
        </button>
        <QuickActions
          unread={thread.unread}
          canArchive={canArchive}
          onQuick={(change) => onQuick(thread.id, change)}
        />
      </div>
    </li>
  );
}

/** One conversation in the list; rerenders only when its props change. */
export const ThreadRow = memo(ThreadRowView);
