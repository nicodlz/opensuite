import type { Mailbox, ThreadSummary } from "@opensuite/contracts";
import { plural } from "./model.ts";

/** The line under the list title: drafts, results or unread conversations. */
export function listSubtitle({
  isDrafts,
  drafts,
  searching,
  results,
  more,
  folder,
}: {
  isDrafts: boolean;
  drafts: number;
  searching: boolean;
  results: number;
  more: boolean;
  folder: Mailbox | undefined;
}) {
  if (isDrafts) return plural(drafts, "brouillon");
  if (searching) return plural(results, "résultat") + (more ? " et plus" : "");
  if (folder?.unread)
    return `${String(folder.unread)} non ${folder.unread > 1 ? "lues" : "lue"}`;
  return plural(folder?.total ?? results, "conversation");
}

/** Labels that every ticked conversation has. */
export function sharedLabels(
  checked: ReadonlySet<string>,
  list: ThreadSummary[],
) {
  return (
    [...checked].reduce<string[] | null>((shared, id) => {
      const labels = list.find((thread) => thread.id === id)?.labels ?? [];
      return shared === null
        ? labels
        : shared.filter((label) => labels.includes(label));
    }, null) ?? []
  );
}

/**
 * Ticks or unticks `id`; with `range` (Shift), every conversation between
 * the last one ticked and `id` too.
 */
export function toggleRange(
  checked: ReadonlySet<string>,
  list: ThreadSummary[],
  anchor: string | null,
  id: string,
  value: boolean,
  range: boolean,
) {
  const next = new Set(checked);
  const a = list.findIndex((thread) => thread.id === anchor);
  const b = list.findIndex((thread) => thread.id === id);
  const ids =
    range && a >= 0 && b >= 0
      ? list
          .slice(Math.min(a, b), Math.max(a, b) + 1)
          .map((thread) => thread.id)
      : [id];
  for (const item of ids)
    if (value) next.add(item);
    else next.delete(item);
  return next;
}
