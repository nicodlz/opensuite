import type { MailAction, Mailbox, ThreadSummary } from "@opensuite/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type RefObject } from "react";
import { accountId, mailKey, useMailClient } from "./client.ts";
import { conversationFocus, restingFocus } from "./focus.ts";
import type { SwipeAction } from "./prefs.ts";
import type { QuickAction } from "./thread-row.tsx";
import { applyChange, removes, type ThreadPages } from "./use-mail-data.ts";

type Offer = (offer: { message: string; undo: () => void }) => void;
type Notify = (notice: { message: string }) => void;

/** What a finished action says, such as "Conversation archivée." */
export function actionMessage(change: MailAction, count: number) {
  const many = count > 1;
  const subject = many ? `${String(count)} conversations` : "Conversation";
  const verb = (one: string, other: string) => (many ? other : one);
  const done: Record<MailAction["type"], string> = {
    archive: `${subject} ${verb("archivée", "archivées")}.`,
    trash: `${subject} ${verb("placée", "placées")} dans la corbeille.`,
    delete: `${subject} ${verb("supprimée", "supprimées")} définitivement.`,
    move: `${subject} ${verb("déplacée", "déplacées")}.`,
    read: `${subject} ${verb("marquée", "marquées")} comme ${
      change.type === "read" && !change.value
        ? verb("non lue", "non lues")
        : verb("lue", "lues")
    }.`,
    star:
      change.type === "star" && !change.value
        ? `${subject} ${verb("n’est plus suivie", "ne sont plus suivies")}.`
        : `${subject} ${verb("suivie", "suivies")}.`,
    labels: `Libellés ${many ? "des conversations" : "de la conversation"} mis à jour.`,
  };
  return done[change.type];
}

/**
 * Archive, trash, delete, move, read, star and labels on conversations,
 * shown at once (optimistic) and offered for Undo where it can be undone.
 * Removing the open or keyboard-selected conversation moves to the next.
 */
export function useMailActions({
  listKey,
  list,
  folder,
  current,
  selected,
  listRef,
  onScreen,
  setSelected,
  setReading,
  clearChecked,
  focusAfter,
  notify,
  offer,
}: {
  listKey: readonly unknown[];
  list: ThreadSummary[];
  folder: string;
  current: Mailbox | undefined;
  selected: string | null;
  listRef: RefObject<HTMLElement | null>;
  /** What is on screen when an Undo is chosen later. */
  onScreen: RefObject<{ folder: string; reading: boolean }>;
  setSelected: (id: string | null) => void;
  setReading: (reading: boolean) => void;
  clearChecked: () => void;
  focusAfter: (
    target: () => HTMLElement | null,
    options?: { follow?: boolean },
  ) => void;
  notify: Notify;
  offer: Offer;
}) {
  const queryClient = useQueryClient();
  const mailClient = useMailClient();
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null);
  const action = useMutation({
    mutationFn: async ({
      threadIds,
      change,
    }: {
      threadIds: string[];
      change: MailAction;
    }) => {
      const results = await Promise.allSettled(
        threadIds.map((threadId) =>
          mailClient.action({ accountId, threadId, action: change }),
        ),
      );
      if (results.some((result) => result.status === "rejected"))
        throw new Error("Action failed");
    },
    onMutate: async ({ threadIds, change }) => {
      await queryClient.cancelQueries({ queryKey: listKey });
      const previous = queryClient.getQueryData<ThreadPages>(listKey);
      queryClient.setQueryData<ThreadPages>(listKey, (pages) =>
        applyChange(pages, threadIds, change),
      );
      return { previous };
    },
    onError: (_error, variables, context) => {
      if (context?.previous)
        queryClient.setQueryData(listKey, context.previous);
      const first = variables.threadIds[0];
      if (
        removes(variables.change) &&
        first &&
        variables.threadIds.length === 1
      ) {
        setSelected(first);
        setReading(true);
      }
      notify({
        message:
          variables.change.type === "move"
            ? "Impossible de confirmer le déplacement. Actualisez les dossiers avant de réessayer."
            : "Impossible de mettre à jour la conversation. Réessayez.",
      });
    },
    onSettled: (_data, _error, { change }) => {
      void queryClient.invalidateQueries({
        queryKey: [...mailKey, "mailboxes"],
      });
      if (change.type !== "read" && change.type !== "star")
        void queryClient.invalidateQueries({
          queryKey: [...mailKey, "threads"],
        });
      if (change.type === "move")
        void queryClient.invalidateQueries({
          queryKey: [...mailKey, "thread"],
        });
    },
  });

  /** Where the keyboard goes once `threadIds` leave the list. */
  function moveOn(threadIds: string[]) {
    const removedSelected = selected !== null && threadIds.includes(selected);
    const anchor = removedSelected
      ? selected
      : list.find((thread) => threadIds.includes(thread.id))?.id;
    const index = list.findIndex((thread) => thread.id === anchor);
    const rest = list.filter((thread) => !threadIds.includes(thread.id));
    const next = rest[Math.min(index, rest.length - 1)]?.id ?? null;
    if (removedSelected) {
      setSelected(next);
      setReading(false);
    }
    focusAfter(
      () =>
        (next ? conversationFocus(listRef.current, next) : null) ??
        restingFocus(listRef.current),
      { follow: true },
    );
  }

  function perform(threadIds: string[], requested: MailAction) {
    if (!threadIds.length) return;
    // The server moves out of this folder only, keeping the others.
    const change: MailAction =
      requested.type === "move"
        ? { ...requested, fromMailboxId: folder }
        : requested;
    if (!removes(change)) {
      action.mutate({ threadIds, change });
      if (threadIds.length > 1)
        notify({ message: actionMessage(change, threadIds.length) });
      return;
    }
    const settled = action.mutateAsync({ threadIds, change }).then(
      () => true,
      () => false,
    );
    const message = actionMessage(change, threadIds.length);
    // A thread already in the destination cannot be moved back out of it.
    const already =
      change.type === "move" &&
      list.some(
        (thread) =>
          threadIds.includes(thread.id) &&
          thread.mailboxIds.includes(change.mailboxId),
      );
    moveOn(threadIds);
    clearChecked();
    if (change.type === "delete" || already) {
      notify({ message });
      return;
    }
    const from = folder;
    offer({
      message,
      undo: () => {
        // Moving back only after the first request avoids reordering them.
        // After a partial failure some threads did move: move all of them
        // back (a thread that never left stays where it is).
        void settled.then(() => {
          action.mutate({
            threadIds,
            change:
              change.type === "move"
                ? {
                    type: "move",
                    mailboxId: from,
                    fromMailboxId: change.mailboxId,
                  }
                : { type: "move", mailboxId: from },
          });
          return undefined;
        });
        notify({
          message:
            threadIds.length > 1
              ? "Conversations restaurées."
              : "Conversation restaurée.",
        });
        // Back in the list it left, the conversation becomes the current
        // one, unless another is open in the reader.
        const [first] = threadIds;
        if (!first || onScreen.current.folder !== from) return;
        if (!onScreen.current.reading) setSelected(first);
        focusAfter(() => conversationFocus(listRef.current, first), {
          follow: true,
        });
      },
    });
  }
  /** Permanent deletion asks first; everything else acts at once. */
  function request(threadIds: string[], change: MailAction) {
    if (change.type === "delete") setConfirmDelete(threadIds);
    else perform(threadIds, change);
  }
  /** Trash, which in Trash itself means deleting for good. */
  const trashChange = (): MailAction =>
    current?.role === "trash" ? { type: "delete" } : { type: "trash" };
  function quick(id: string, change: QuickAction) {
    request([id], change.type === "trash" ? trashChange() : change);
  }
  function swiped(id: string, swipe: SwipeAction) {
    const thread = list.find((item) => item.id === id);
    if (swipe === "archive") perform([id], { type: "archive" });
    else if (swipe === "trash") request([id], trashChange());
    else if (swipe === "read" && thread) {
      const value = thread.unread;
      perform([id], { type: "read", value });
      offer({
        message: value
          ? "Conversation marquée comme lue."
          : "Conversation marquée comme non lue.",
        undo: () => perform([id], { type: "read", value: !value }),
      });
    }
  }
  return {
    perform,
    request,
    trashChange,
    quick,
    swiped,
    confirmDelete,
    setConfirmDelete,
  };
}
