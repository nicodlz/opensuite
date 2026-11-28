import * as React from "react";
import type { Draft, Mailbox, ThreadSummary } from "@opensuite/contracts";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Button } from "../ui/button.tsx";
import { Icon, type IconName } from "../ui/icons.tsx";
import { usePullToRefresh } from "./pull-refresh.ts";
import { ThreadRow, type ThreadRowProps } from "./thread-row.tsx";

/** A centred message for an empty, failed or finished list. */
export function MailEmpty({
  icon,
  title,
  children,
  alert,
}: {
  icon: IconName;
  title: string;
  children?: ReactNode;
  alert?: boolean;
}) {
  return (
    <div className="mail-empty" role={alert ? "alert" : undefined}>
      <span className="mail-empty-art" aria-hidden="true">
        <Icon name={icon} size={32} />
      </span>
      <strong>{title}</strong>
      {children}
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div className="skeleton-list" aria-label="Chargement des conversations">
      {Array.from({ length: 8 }, (_, index) => (
        <span key={index} className="skeleton-row">
          <span className="skeleton-avatar" />
          <span className="skeleton-lines">
            <span />
            <span />
            <span />
          </span>
        </span>
      ))}
    </div>
  );
}

/**
 * Rows that move because others left or arrived slide to their new place
 * (transform only), instead of jumping.
 */
function useFlip(list: React.RefObject<HTMLUListElement | null>, ids: string) {
  const positions = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const element = list.current;
    if (!element || !ids) {
      positions.current = new Map();
      return;
    }
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const next = new Map<string, number>();
    for (const row of element.querySelectorAll<HTMLElement>(
      "[data-thread-id]",
    )) {
      const item = row.closest("li");
      const id = row.dataset["threadId"];
      if (!item || !id) continue;
      next.set(id, item.offsetTop);
      const before = positions.current.get(id);
      if (before === undefined || before === item.offsetTop || reduce) continue;
      item.animate(
        [
          { transform: `translateY(${String(before - item.offsetTop)}px)` },
          { transform: "translateY(0)" },
        ],
        { duration: 240, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
      );
    }
    positions.current = next;
  }, [list, ids]);
}

type ListProps = Omit<
  ThreadRowProps,
  "thread" | "selected" | "checked" | "labels"
> & {
  threads: ThreadSummary[];
  selected: string | null;
  checked: ReadonlySet<string>;
  labelsFor: (thread: ThreadSummary) => Mailbox[];
  stale: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
  onRefresh: () => Promise<unknown>;
  scroller: React.RefObject<HTMLDivElement | null>;
};

/**
 * The conversations of the folder or search, loading older ones as the end
 * comes into view. Pull down at the top to refresh.
 */
export function ThreadItems({
  threads,
  selected,
  checked,
  labelsFor,
  stale,
  hasMore,
  loadingMore,
  onMore,
  onRefresh,
  scroller,
  ...row
}: ListProps) {
  const list = useRef<HTMLUListElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLDivElement>(null);
  usePullToRefresh(scroller, indicator, onRefresh);
  useFlip(list, threads.map((thread) => thread.id).join());
  const more = useRef(onMore);
  useEffect(() => {
    more.current = onMore;
  });
  useEffect(() => {
    const target = sentinel.current;
    if (!target || !hasMore) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) more.current();
      },
      { root: scroller.current, rootMargin: "600px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, scroller]);
  return (
    <>
      <div className="pull-indicator" ref={indicator} aria-hidden="true">
        <Icon name="repeat" size={20} />
      </div>
      <ul ref={list} className={`thread-items ${stale ? "stale" : ""}`}>
        {threads.map((thread) => (
          <ThreadRow
            key={thread.id}
            thread={thread}
            selected={selected === thread.id}
            checked={checked.has(thread.id)}
            labels={labelsFor(thread)}
            {...row}
          />
        ))}
      </ul>
      {hasMore ? (
        <div ref={sentinel} className="list-more">
          {loadingMore ? (
            <span
              className="list-spinner"
              aria-label="Chargement des conversations plus anciennes"
            />
          ) : (
            <Button variant="ghost" size="small" onClick={onMore}>
              Afficher plus
            </Button>
          )}
        </div>
      ) : (
        threads.length > 8 && <p className="list-end">Vous avez tout vu.</p>
      )}
    </>
  );
}

/** The Drafts folder lists drafts, which open in a composer. */
export function DraftItems({
  drafts,
  onOpen,
}: {
  drafts: Draft[];
  onOpen: (draft: Draft) => void;
}) {
  return (
    <ul className="thread-items draft-items">
      {drafts.map((draft) => (
        <li key={draft.id} className="draft-row">
          <button type="button" onClick={() => onOpen(draft)}>
            <span className="draft-label">Brouillon</span>
            <span className="draft-to">
              {draft.to
                .map((address) => address.name ?? address.email)
                .join(", ") || "Aucun destinataire"}
            </span>
            <strong>{draft.subject || "(Sans objet)"}</strong>
            <span className="draft-text">{draft.textBody.slice(0, 160)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
