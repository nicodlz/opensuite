import * as React from "react";
import type { Draft, Mailbox } from "@opensuite/contracts";
import type { ComponentProps } from "react";
import { Button } from "../ui/button.tsx";
import type { MailPrefs, SwipeAction } from "./prefs.ts";
import {
  DraftItems,
  ListSkeleton,
  MailEmpty,
  ThreadItems,
} from "./thread-list.tsx";

type Items = Omit<
  ComponentProps<typeof ThreadItems>,
  | "stale"
  | "hasMore"
  | "loadingMore"
  | "onMore"
  | "onRefresh"
  | "swipe"
  | "canArchive"
>;

/** A swipe that would archive in Archives does nothing there. */
const swipeIn = (folder: Mailbox | undefined, action: SwipeAction) =>
  folder?.role === "archive" && action === "archive" ? "none" : action;

/**
 * What the list area shows: drafts, conversations, or the loading, failed
 * and empty states, each with what the user can do next.
 */
export function ListBody({
  isDrafts,
  drafts,
  onOpenDraft,
  threads,
  mailboxes,
  searching,
  folder,
  swipePrefs,
  onRefresh,
  items,
}: {
  isDrafts: boolean;
  drafts: { isPending: boolean; data: { drafts: Draft[] } | undefined };
  onOpenDraft: (draft: Draft) => void;
  threads: {
    isPending: boolean;
    isError: boolean;
    isPlaceholderData: boolean;
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    fetchNextPage: () => Promise<unknown>;
  };
  mailboxes: { isPending: boolean; isError: boolean };
  searching: boolean;
  folder: Mailbox | undefined;
  swipePrefs: Pick<MailPrefs, "swipeLeft" | "swipeRight">;
  onRefresh: () => Promise<unknown>;
  items: Items;
}) {
  if (isDrafts) {
    const list = drafts.data?.drafts ?? [];
    if (drafts.isPending) return <ListSkeleton />;
    if (list.length) return <DraftItems drafts={list} onOpen={onOpenDraft} />;
    return (
      <MailEmpty icon="draft" title="Aucun brouillon">
        <p>Les messages commencés mais pas encore envoyés s’affichent ici.</p>
      </MailEmpty>
    );
  }
  if (threads.isPending || mailboxes.isPending) return <ListSkeleton />;
  if (threads.isError || mailboxes.isError)
    return (
      <MailEmpty
        icon="status"
        title={
          navigator.onLine ? "Messagerie indisponible" : "Vous êtes hors ligne"
        }
        alert
      >
        <p>Vérifiez votre connexion, puis réessayez.</p>
        <Button variant="secondary" onClick={() => void onRefresh()}>
          Réessayer
        </Button>
      </MailEmpty>
    );
  if (!items.threads.length)
    return (
      <MailEmpty
        icon={searching ? "search" : "inbox"}
        title={
          searching
            ? "Aucune conversation trouvée"
            : "Tout est lu, rien à traiter"
        }
      >
        <p>
          {searching
            ? "Essayez d’autres mots ou retirez un filtre."
            : `Aucune conversation dans ${folder?.name ?? "ce dossier"}.`}
        </p>
      </MailEmpty>
    );
  return (
    <ThreadItems
      {...items}
      stale={threads.isPlaceholderData}
      hasMore={threads.hasNextPage}
      loadingMore={threads.isFetchingNextPage}
      onMore={() => {
        if (!threads.isFetchingNextPage) void threads.fetchNextPage();
      }}
      onRefresh={onRefresh}
      swipe={{
        right: swipeIn(folder, swipePrefs.swipeRight),
        left: swipeIn(folder, swipePrefs.swipeLeft),
      }}
      canArchive={folder?.role !== "archive"}
    />
  );
}
