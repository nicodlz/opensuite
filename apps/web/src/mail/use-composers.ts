import type { DraftContent, Message } from "@opensuite/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { canSendFrom, recipientAddresses } from "../aliases/model.ts";
import { accountId, mailKey, useMailClient } from "./client.ts";
import type { ComposerState } from "./composer.tsx";
import { emptyDraft, replyDraft } from "./model.ts";
import { queueSend } from "./undo-send.ts";
import { useMailSupportingClients } from "./supporting-clients.ts";
import { matchRecipients, type AliasMatches } from "./use-mail-data.ts";

type Offer = (offer: {
  message: string;
  undo: () => void;
  onExpire?: () => void;
  duration?: number;
}) => void;
type Notify = (notice: { message: string }) => void;

const without = (set: ReadonlySet<string>, item: string) =>
  new Set([...set].filter((value) => value !== item));

/**
 * Open composer windows: new messages, replies and drafts. At most two stay
 * open; older ones collapse to their title bar. Discarding and sending can
 * be undone for a few seconds.
 */
export function useComposers({
  ownEmail,
  undoSeconds,
  notify,
  offer,
  onLeave,
}: {
  ownEmail: string | undefined;
  undoSeconds: number;
  notify: Notify;
  offer: Offer;
  /** A composer went away; focus returns to the list or reader. */
  onLeave: () => void;
}) {
  const queryClient = useQueryClient();
  const mailClient = useMailClient();
  const { aliases } = useMailSupportingClients();
  const [composers, setComposers] = useState<ComposerState[]>([]);
  const [minimized, setMinimized] = useState<ReadonlySet<string>>(new Set());
  const [discarded, setDiscarded] = useState<ReadonlySet<string>>(new Set());

  function refresh() {
    for (const part of ["drafts", "thread", "threads", "mailboxes"])
      void queryClient.invalidateQueries({ queryKey: [...mailKey, part] });
  }
  function compose(content: DraftContent = emptyDraft(), draftId?: string) {
    const existing = draftId
      ? composers.find((item) => item.draftId === draftId)
      : undefined;
    if (existing) {
      setMinimized((value) => without(value, existing.key));
      return;
    }
    const state = {
      key: crypto.randomUUID(),
      draftId: draftId ?? null,
      content,
    };
    const open = composers.filter((item) => !discarded.has(item.key));
    setMinimized(
      (value) =>
        new Set([
          ...value,
          ...open
            .slice(0, Math.max(0, open.length - 1))
            .map((item) => item.key),
        ]),
    );
    setComposers((items) => [...items, state]);
  }
  function remove(key: string) {
    setComposers((items) => items.filter((item) => item.key !== key));
    setMinimized((value) => without(value, key));
    setDiscarded((value) => without(value, key));
  }
  function discard(key: string, restore: () => Promise<void>) {
    setDiscarded((value) => new Set([...value, key]));
    onLeave();
    // The hidden composer keeps the content until the offer ends.
    offer({
      message: "Brouillon supprimé.",
      undo: () => {
        setDiscarded((value) => without(value, key));
        void restore();
      },
      onExpire: () => remove(key),
    });
  }
  function minimize(key: string, value: boolean) {
    setMinimized((previous) =>
      value ? new Set([...previous, key]) : without(previous, key),
    );
    if (value) onLeave();
  }
  /** Sends a saved draft after the recall delay, unless recalled. */
  function send(key: string, draftId: string, content: DraftContent) {
    remove(key);
    onLeave();
    const deliver = () =>
      mailClient.send({ accountId, draftId }).then(
        () => {
          // Accepted for delivery only: the relay may still refuse it, and
          // then a delivery report arrives in the inbox.
          notify({
            message:
              "Message envoyé. S’il ne peut pas être remis, vous recevrez un avis.",
          });
          refresh();
          return undefined;
        },
        () => {
          notify({
            message:
              "L’envoi n’a pas pu être confirmé. Vérifiez « Envoyés » avant de réessayer.",
          });
          refresh();
        },
      );
    if (undoSeconds <= 0) {
      void deliver();
      return;
    }
    const queued = queueSend(draftId, undoSeconds * 1000, deliver);
    offer({
      message: "Envoi en cours…",
      duration: undoSeconds * 1000,
      undo: () => {
        if (queued.cancel()) {
          notify({ message: "Envoi annulé. Le brouillon est rouvert." });
          compose(content, draftId);
        } else notify({ message: "Trop tard : le message est déjà parti." });
      },
      onExpire: queued.flush,
    });
  }
  function reply(message: Message, mode: "reply" | "all" | "forward") {
    const addresses = recipientAddresses(message);
    const open = (matched: AliasMatches) => {
      const alias = mode === "forward" ? undefined : matched.find(canSendFrom);
      const draft = replyDraft(message, mode, alias?.address ?? ownEmail);
      compose(alias ? { ...draft, from: alias.address } : draft);
    };
    if (mode === "forward" || addresses.length === 0) {
      open([]);
      return;
    }
    const cached = queryClient.getQueryData<AliasMatches>([
      "aliases",
      "match",
      addresses,
    ]);
    if (cached) {
      open(cached);
      return;
    }
    // Matching must not prevent a reply when the alias service is unavailable.
    void Promise.race([
      queryClient
        .fetchQuery({
          queryKey: ["aliases", "match", addresses],
          queryFn: () => matchRecipients(aliases, addresses),
          retry: false,
          staleTime: 30_000,
        })
        .catch(() => []),
      new Promise<AliasMatches>((resolve) =>
        setTimeout(() => resolve([]), 2000),
      ),
    ]).then(open);
  }
  const drafting = composers.some(
    (item) => !minimized.has(item.key) && !discarded.has(item.key),
  );
  return {
    composers,
    minimized,
    discarded,
    drafting,
    compose,
    remove,
    discard,
    minimize,
    send,
    reply,
    refresh,
    setComposers,
    minimizeAll: () => setMinimized(new Set(composers.map((item) => item.key))),
  };
}
export type Composers = ReturnType<typeof useComposers>;
