import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { haptic } from "../shell/native.ts";
import { useToast } from "../ui/toast.tsx";
import { command } from "./client.ts";
import type { DraggedItem } from "./dnd.ts";
import { count, type DriveEntry } from "./model.ts";
import { listKey, type Crumb } from "./queries.ts";

export const failure =
  "Impossible d’effectuer cette action. Vérifiez l’accès et réessayez.";
const items = (value: number) => count(value, "élément");

/** Runs `action` for each value in turn, collecting successes and failures. */
export function run<T>(
  values: readonly T[],
  action: (value: T) => Promise<unknown>,
) {
  return values.reduce<Promise<{ done: T[]; failed: T[] }>>(
    async (previous, value) => {
      const result = await previous;
      try {
        await action(value);
        result.done.push(value);
      } catch {
        result.failed.push(value);
      }
      return result;
    },
    Promise.resolve({ done: [], failed: [] }),
  );
}

export function publicUrl(token: string) {
  return `${window.location.origin}/drive/api/v1/public/${encodeURIComponent(token)}`;
}
export const expiresAfter = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();

type Focus = {
  /** Focus whatever takes the place of `ids` in the list. */
  past: (ids: readonly string[]) => void;
  item: (item: { id: string; name: string }) => void;
};

/**
 * Drive's commands with optimistic listings and notifications that can be
 * undone where the service allows it (move, trash).
 */
export function useDriveActions(focus: Focus, clearSelection: () => void) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  function say(message: string, undo?: () => void) {
    notify(undo ? { message, action: { label: "Annuler", onAction: undo } } : { message });
  }
  const invalidate = (keys: QueryKey[]) =>
    Promise.all(
      keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  const everything = () =>
    invalidate([["drive", "list"], ["drive", "index"]]);
  /** Removes entries from cached listings at once; returns a rollback. */
  async function removeOptimistically(moved: readonly DraggedItem[]) {
    const keys = [...new Set(moved.map((item) => item.parentId))].map((id) =>
      listKey("drive", id),
    );
    await Promise.all(
      keys.map((queryKey) => queryClient.cancelQueries({ queryKey })),
    );
    const ids = new Set(moved.map((item) => item.id));
    const snapshots = keys.map(
      (queryKey) =>
        [queryKey, queryClient.getQueryData<DriveEntry[]>(queryKey)] as const,
    );
    for (const [queryKey, data] of snapshots)
      if (data)
        queryClient.setQueryData<DriveEntry[]>(
          queryKey,
          data.filter((entry) => !ids.has(entry.id)),
        );
    return () => {
      for (const [queryKey, data] of snapshots)
        queryClient.setQueryData(queryKey, data);
    };
  }

  async function createFolder(name: string, parentId: string | null) {
    const created = await command({ action: "folder", name, parentId });
    if (!("kind" in created)) throw new Error("Unexpected response");
    await invalidate([listKey("drive", parentId), ["drive", "index"]]);
    clearSelection();
    say(`Dossier « ${name} » créé.`);
    focus.item(created);
    return created;
  }

  async function rename(entry: DriveEntry, name: string, key: QueryKey) {
    await queryClient.cancelQueries({ queryKey: key });
    const previous = queryClient.getQueryData<DriveEntry[]>(key);
    if (previous)
      queryClient.setQueryData<DriveEntry[]>(
        key,
        previous.map((item) => (item.id === entry.id ? { ...item, name } : item)),
      );
    try {
      await command({ action: "rename", id: entry.id, name });
    } catch (error) {
      queryClient.setQueryData(key, previous);
      throw error;
    }
    await invalidate([key, ["drive", "index"]]);
    say(`Renommé en « ${name} ».`);
    focus.item({ id: entry.id, name });
  }

  async function moveItems(
    moving: readonly DraggedItem[],
    target: Crumb,
    known: readonly DriveEntry[],
  ) {
    focus.past(moving.map((item) => item.id));
    clearSelection();
    const byId = new Map(known.map((entry) => [entry.id, entry]));
    const rollback = await removeOptimistically(moving);
    const targetKey = listKey("drive", target.id);
    const cached = queryClient.getQueryData<DriveEntry[]>(targetKey);
    const arriving = moving.flatMap((item) => {
      const entry = byId.get(item.id);
      return entry ? [{ ...entry, parentId: target.id }] : [];
    });
    if (cached)
      queryClient.setQueryData<DriveEntry[]>(targetKey, [
        ...cached.filter((entry) => !arriving.some((item) => item.id === entry.id)),
        ...arriving,
      ]);
    const result = await run(moving, (item) =>
      command({ action: "move", id: item.id, parentId: target.id }),
    );
    if (result.done.length === 0) rollback();
    await everything();
    if (result.failed.length > 0) {
      say(
        result.done.length === 0
          ? failure
          : `${items(result.done.length)} déplacé(s) vers ${target.name}. ${items(result.failed.length)} n’ont pas pu être déplacés.`,
      );
      return;
    }
    const [first] = result.done;
    say(
      `${result.done.length === 1 && first ? `« ${first.name} »` : items(result.done.length)} déplacé${result.done.length === 1 ? "" : "s"} vers ${target.name}.`,
      () => void undoMove(result.done, target.id),
    );
  }
  async function undoMove(moved: readonly DraggedItem[], from: string | null) {
    const [first] = moved;
    if (first) focus.item(first);
    const rollback = await removeOptimistically(
      moved.map((item) => ({ ...item, parentId: from })),
    );
    const result = await run(moved, (item) =>
      command({ action: "move", id: item.id, parentId: item.parentId }),
    );
    if (result.done.length === 0) rollback();
    await everything();
    say(result.failed.length ? failure : "Déplacement annulé.");
  }

  async function trashItems(trashing: readonly DraggedItem[]) {
    focus.past(trashing.map((item) => item.id));
    clearSelection();
    const rollback = await removeOptimistically(trashing);
    const result = await run(trashing, (item) =>
      command({ action: "trash", id: item.id }),
    );
    if (result.failed.length > 0) rollback();
    // A trashed folder takes its whole tree, so every listing may change.
    await everything();
    const undo = () => void restoreItems(result.done, "restored");
    if (result.failed.length > 0) {
      haptic("warning");
      say(
        result.done.length === 0
          ? failure
          : `${items(result.done.length)} placé(s) dans la corbeille. ${items(result.failed.length)} n’ont pas pu l’être.`,
        result.done.length ? undo : undefined,
      );
      return;
    }
    const [first] = result.done;
    say(
      result.done.length === 1 && first
        ? `« ${first.name} » a été placé dans la corbeille.`
        : `${items(result.done.length)} placés dans la corbeille.`,
      undo,
    );
  }
  // Focus goes to the next trashed item, or after an undo to the first back.
  async function restoreItems(
    restoring: readonly DraggedItem[],
    where: "past" | "restored" = "past",
  ) {
    const [first] = restoring;
    if (where === "past") focus.past(restoring.map((item) => item.id));
    else if (first) focus.item(first);
    clearSelection();
    const result = await run(restoring, (item) =>
      command({ action: "restore", id: item.id }),
    );
    await everything();
    say(
      result.failed.length
        ? failure
        : result.done.length === 1 && first
          ? `« ${first.name} » a été restauré.`
          : `${items(result.done.length)} restaurés.`,
    );
  }
  /** Permanent deletion; resolves false when an item could not be deleted. */
  async function deleteItems(deleting: readonly DraggedItem[]) {
    const result = await run(deleting, (item) =>
      command({ action: "delete", id: item.id }),
    );
    await invalidate([["drive", "list", "trash"]]);
    if (result.failed.length) return false;
    focus.past(deleting.map((item) => item.id));
    clearSelection();
    say(
      result.done.length === 1
        ? "Élément supprimé définitivement."
        : `${items(result.done.length)} supprimés définitivement.`,
    );
    return true;
  }

  /** Creates a seven-day public link and copies it. */
  async function copyLink(entry: DriveEntry) {
    try {
      const result = await command({
        action: "link",
        id: entry.id,
        expiresAt: expiresAfter(7),
      });
      if (!("token" in result)) throw new Error("Missing token");
      await navigator.clipboard.writeText(publicUrl(result.token));
      void queryClient.invalidateQueries({ queryKey: ["drive", "shares", entry.id] });
      haptic("success");
      say("Lien copié. Toute personne disposant du lien peut télécharger le fichier pendant 7 jours.");
    } catch {
      say("Impossible de copier le lien. Réessayez depuis « Partager ».");
    }
  }

  return {
    createFolder,
    rename,
    moveItems,
    trashItems,
    restoreItems,
    deleteItems,
    copyLink,
    say,
  };
}
export type DriveActions = ReturnType<typeof useDriveActions>;
