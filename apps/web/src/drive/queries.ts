import {
  queryOptions,
  useQueries,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { entries } from "./client.ts";
import type { Location, Place } from "./location.ts";
import { placeTitle } from "./location.ts";
import type { DriveEntry } from "./model.ts";

export type Scope = "drive" | "shared" | "trash";
export type Crumb = { id: string | null; name: string };

export function listQuery(scope: Scope, parentId: string | null) {
  return queryOptions({
    queryKey: ["drive", "list", scope, parentId],
    queryFn: () =>
      scope === "shared" && parentId === null
        ? entries({ action: "shared" })
        : entries({ action: "list", parentId, trash: scope === "trash" }),
    staleTime: 30_000,
  });
}
export const listKey = (scope: Scope, parentId: string | null): QueryKey =>
  listQuery(scope, parentId).queryKey;

/** Which listing shows `parentId` in a place. */
export function scopeOf(place: Place, parentId: string | null): Scope {
  if (place === "trash") return "trash";
  return place === "shared" && parentId === null ? "shared" : "drive";
}

/**
 * The breadcrumb of a location. Each folder's name comes from the listing
 * of its parent, usually cached already; after a reload the listings load
 * once, which also makes going up instant.
 */
export function useCrumbs(location: Location): Crumb[] {
  const { place, folders } = location;
  const parents = folders.map((_, index) =>
    index === 0 ? null : (folders[index - 1] ?? null),
  );
  const results = useQueries({
    queries: parents.map((parent) => listQuery(scopeOf(place, parent), parent)),
  });
  return [
    { id: null, name: placeTitle[place] },
    ...folders.map((id, index) => ({
      id,
      name:
        results[index]?.data?.find((entry) => entry.id === id)?.name ?? "…",
    })),
  ];
}

const MAX_FOLDERS = 400;
const MAX_ENTRIES = 10_000;
export type DriveIndex = {
  entries: DriveEntry[];
  /** Folder names by id, to show where a result is. */
  folders: Map<string, DriveEntry>;
  /** False when the walk stopped at its bounds. */
  complete: boolean;
};

/**
 * Every item of My Drive, walked folder by folder through the cached
 * listings. The contract has no search or recent-files endpoint yet, so
 * Recent and search across Drive use this bounded walk.
 */
export function indexQuery(queryClient: QueryClient) {
  return queryOptions({
    queryKey: ["drive", "index"],
    staleTime: 30_000,
    queryFn: async (): Promise<DriveIndex> => {
      const found: DriveEntry[] = [];
      const folders = new Map<string, DriveEntry>();
      const walk = async (
        queue: (string | null)[],
        walked: number,
      ): Promise<boolean> => {
        if (queue.length === 0) return true;
        if (walked >= MAX_FOLDERS || found.length > MAX_ENTRIES) return false;
        const batch = queue.slice(0, 6);
        const next = queue.slice(6);
        const listings = await Promise.all(
          batch.map((parent) =>
            queryClient
              .fetchQuery(listQuery("drive", parent))
              .catch((): DriveEntry[] => []),
          ),
        );
        for (const entry of listings.flat()) {
          found.push(entry);
          if (entry.kind === "folder" && entry.state === "ready") {
            folders.set(entry.id, entry);
            next.push(entry.id);
          }
        }
        return walk(next, walked + batch.length);
      };
      const complete = await walk([null], 0);
      return { entries: found, folders, complete };
    },
  });
}
