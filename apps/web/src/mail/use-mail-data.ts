import type {
  MailAction,
  MailSearch,
  ThreadSummary,
} from "@opensuite/contracts";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQueries,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { useCallback } from "react";
import type { aliasesClient } from "../aliases/client.ts";
import { recipientAddresses } from "../aliases/model.ts";
import { accountId, mailKey, useMailClient } from "./client.ts";
import { useMailSupportingClients } from "./supporting-clients.ts";

type Aliases = Pick<typeof aliasesClient, "list" | "match">;
// Alias lookups are optional in Mail. Handle failures before they reach the
// global query error handler, which otherwise redirects on a 401.
const listSenders = (aliases: Aliases) => aliases.list({}).catch(() => []);
export const matchRecipients = (aliases: Aliases, addresses: string[]) =>
  aliases.match({ addresses }).catch(() => []);
export type AliasMatches = Awaited<ReturnType<typeof matchRecipients>>;

const threadKey = (id: string) => [...mailKey, "thread", id] as const;
type ThreadPage = { threads: ThreadSummary[]; nextCursor: string | null };
export type ThreadPages = InfiniteData<ThreadPage, string | undefined>;
const pageSize = 50;
const firstPage: string | undefined = undefined;

export const removes = (change: MailAction) =>
  change.type === "archive" ||
  change.type === "trash" ||
  change.type === "delete" ||
  change.type === "move";

/** The list with `change` applied to `threadIds`, as the server will have it. */
export function applyChange(
  pages: ThreadPages | undefined,
  threadIds: string[],
  change: MailAction,
): ThreadPages | undefined {
  if (!pages) return pages;
  const ids = new Set(threadIds);
  return {
    ...pages,
    pages: pages.pages.map((page) => ({
      ...page,
      threads: page.threads.flatMap((thread) => {
        if (!ids.has(thread.id)) return [thread];
        if (removes(change)) return [];
        if (change.type === "read")
          return [{ ...thread, unread: !change.value }];
        if (change.type === "star")
          return [{ ...thread, starred: change.value }];
        return [{ ...thread, labels: change.labels }];
      }),
    })),
  };
}

/** French names for the standard folders; labels keep their own. */
const folderNames: Record<string, string> = {
  inbox: "Boîte de réception",
  drafts: "Brouillons",
  sent: "Envoyés",
  archive: "Archives",
  junk: "Spam",
  trash: "Corbeille",
};
export function localizeFolder<T extends { role: string; name: string }>(
  box: T,
): T {
  const name = folderNames[box.role];
  return name ? { ...box, name } : box;
}

const folderOrder: Record<string, number> = {
  inbox: 0,
  drafts: 1,
  sent: 2,
  archive: 3,
  junk: 4,
  trash: 5,
};

/** Everything Mail reads from the server for the current view. */
export function useMailData({
  selectedFolder,
  search,
  sort,
  selected,
  reading,
}: {
  selectedFolder: string;
  search: MailSearch;
  sort: "newest" | "oldest";
  selected: string | null;
  reading: boolean;
}) {
  const queryClient = useQueryClient();
  const mailClient = useMailClient();
  const { aliases, addresses: addressClient } = useMailSupportingClients();
  const identity = useQuery({
    queryKey: [...mailKey, "identity"],
    queryFn: () => mailClient.identity({ accountId }),
    staleTime: Infinity,
  });
  const mailboxes = useQuery({
    queryKey: [...mailKey, "mailboxes"],
    queryFn: () => mailClient.mailboxes({ accountId }),
    refetchInterval: 60_000,
  });
  const boxes = (mailboxes.data?.mailboxes ?? []).map(localizeFolder);
  const folder =
    selectedFolder || boxes.find((item) => item.role === "inbox")?.id || "";
  const current = boxes.find((item) => item.id === folder);
  const isDrafts = current?.role === "drafts";
  const drafts = useQuery({
    queryKey: [...mailKey, "drafts"],
    queryFn: () => mailClient.drafts({ accountId }),
    enabled: isDrafts,
  });
  const listKey = [...mailKey, "threads", folder, search, sort] as const;
  const threads = useInfiniteQuery({
    queryKey: listKey,
    enabled: Boolean(folder) && !isDrafts,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    initialPageParam: firstPage,
    getNextPageParam: (last: ThreadPage) => last.nextCursor ?? undefined,
    queryFn: ({ pageParam }) =>
      mailClient.threads({
        accountId,
        mailboxId: folder,
        limit: pageSize,
        sort,
        search,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
  });
  const list = threads.data?.pages.flatMap((page) => page.threads) ?? [];
  const fetchThread = useCallback(
    (threadId: string) => mailClient.thread({ accountId, threadId }),
    [mailClient],
  );
  const detail = useQuery({
    queryKey: threadKey(selected ?? ""),
    queryFn: () => fetchThread(selected ?? ""),
    enabled: Boolean(selected && reading),
    staleTime: 60_000,
  });
  const aliasList = useQuery({
    queryKey: ["aliases", "list"],
    queryFn: () => listSenders(aliases),
    retry: false,
    staleTime: 30_000,
  });
  const mailboxAddresses = useQuery({
    queryKey: ["addresses"],
    queryFn: () => addressClient.list({}),
    retry: false,
    staleTime: 30_000,
  });
  const messages = reading ? (detail.data?.messages ?? []) : [];
  const matches = useQueries({
    queries: messages.map((message) => {
      const addresses = recipientAddresses(message);
      return {
        queryKey: ["aliases", "match", addresses],
        queryFn: () => matchRecipients(aliases, addresses),
        enabled: addresses.length > 0,
        retry: false,
        staleTime: 30_000,
      };
    }),
  });
  const aliasesByMessage = Object.fromEntries(
    messages.map((message, index) => [message.id, matches[index]?.data ?? []]),
  );
  const prefetch = useCallback(
    (threadId: string) => {
      void queryClient.prefetchQuery({
        queryKey: threadKey(threadId),
        queryFn: () => fetchThread(threadId),
        staleTime: 60_000,
      });
    },
    [queryClient, fetchThread],
  );
  const system = boxes
    .filter((item) => item.role !== "custom")
    .toSorted(
      (a, b) => (folderOrder[a.role] ?? 99) - (folderOrder[b.role] ?? 99),
    );
  const labels = boxes.filter((item) => item.role === "custom");
  return {
    identity,
    mailboxes,
    boxes,
    system,
    labels,
    folder,
    current,
    isDrafts,
    drafts,
    listKey,
    threads,
    list,
    detail,
    messages,
    aliasList,
    mailboxAddresses,
    aliasesByMessage,
    prefetch,
  };
}
