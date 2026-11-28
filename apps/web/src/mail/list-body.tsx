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

const emptyFolders: Partial<
  Record<Mailbox["role"], { title: string; text: string }>
> = {
  inbox: {
    title: "Vous êtes à jour",
    text: "Les nouveaux messages arriveront ici.",
  },
  trash: {
    title: "La corbeille est vide",
    text: "Les conversations supprimées s’affichent ici.",
  },
  junk: { title: "Aucun spam", text: "Le courrier indésirable arrive ici." },
  sent: {
    title: "Aucun message envoyé",
    text: "Vos envois s’afficheront ici.",
  },
  archive: {
    title: "Aucune conversation archivée",
    text: "Archivez pour ranger sans supprimer.",
  },
};
/** What an empty folder says, by its role. */
const emptyFolder = (folder: Mailbox | undefined) =>
  (folder && emptyFolders[folder.role]) ?? {
    title: "Aucune conversation",
    text: `Rien dans « ${folder?.name ?? "ce dossier"} » pour l’instant.`,
  };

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
  if (!items.threads.length) {
    const empty = searching
      ? {
          title: "Aucune conversation trouvée",
          text: "Essayez d’autres mots ou retirez un filtre.",
        }
      : emptyFolder(folder);
    return (
      <MailEmpty icon={searching ? "search" : "inbox"} title={empty.title}>
        <p>{empty.text}</p>
      </MailEmpty>
    );
  }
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
