import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  locationOf,
  parseDriveSearch,
  placeTitle,
  searchOf,
  type Location,
  type Place,
} from "./location.ts";
import {
  applyFilters,
  arrange,
  matches,
  type DateFilter,
  type DriveEntry,
  type Sort,
  type TypeFilter,
} from "./model.ts";
import {
  indexQuery,
  listKey,
  listQuery,
  scopeOf,
  useCrumbs,
  type DriveIndex,
} from "./queries.ts";

function stored<T>(key: string, fallback: T, valid: (value: unknown) => value is T) {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return valid(value) ? value : fallback;
  } catch {
    return fallback;
  }
}
function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Preferences are a convenience.
  }
}
const isView = (value: unknown): value is "list" | "grid" =>
  value === "list" || value === "grid";
const isSort = (value: unknown): value is Sort =>
  typeof value === "object" &&
  value !== null &&
  "key" in value &&
  "descending" in value &&
  (value.key === "name" || value.key === "created" || value.key === "size") &&
  typeof value.descending === "boolean";

/** Folder ids from the root of My Drive to `id`, from the walked index. */
export function pathTo(index: DriveIndex | undefined, id: string) {
  const path: string[] = [];
  let current: string | null = id;
  while (current !== null && path.length < 32) {
    path.unshift(current);
    current = index?.folders.get(current)?.parentId ?? null;
  }
  return path;
}

/**
 * Everything the Drive page shows, derived from the address and the
 * listings: the location, its breadcrumb, the visible items after search,
 * filters and sorting, and where each search result lives.
 */
export function useDriveState() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const router = useRouter();
  const location = locationOf(parseDriveSearch(useSearch({ strict: false })));
  const { place, folders } = location;
  const parentId = folders.at(-1) ?? null;
  const scope = scopeOf(place, parentId);
  const crumbs = useCrumbs(location);
  const [view, setView] = useState(() => stored("drive-view", "list", isView));
  const [sort, setSort] = useState<Sort>(() => stored("drive-sort", { key: "name", descending: false }, isSort));
  const [filters, setFilters] = useState<{ type: TypeFilter | null; date: DateFilter | null }>({ type: null, date: null });
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), 200);
    return () => clearTimeout(timer);
  }, [input]);
  useEffect(() => remember("drive-view", view), [view]);
  useEffect(() => remember("drive-sort", sort), [sort]);

  const searching = query !== "" && (place === "drive" || place === "recent");
  const list = useQuery({
    ...listQuery(scope, parentId),
    enabled: place !== "recent",
    placeholderData: keepPreviousData,
  });
  const index = useQuery({
    ...indexQuery(queryClient),
    enabled: place === "recent" || searching,
  });
  const source: DriveEntry[] = searching
    ? (index.data?.entries ?? []).filter((entry) => matches(entry.name, query))
    : place === "recent"
      ? arrange(
          (index.data?.entries ?? []).filter((entry) => entry.kind === "file"),
          { key: "created", descending: true },
        ).slice(0, 100)
      : (list.data ?? []);
  const filtered = applyFilters(source, {
    ...filters,
    query: searching ? "" : query,
  });
  const visible = place === "recent" && !searching ? filtered : arrange(filtered, sort);
  const active = place === "recent" || searching ? index : list;
  const folderName = (entry: DriveEntry) =>
    entry.parentId === null
      ? placeTitle.drive
      : (index.data?.folders.get(entry.parentId)?.name ?? "…");

  function go(next: Location, replace = false) {
    setInput("");
    setQuery("");
    setFilters({ type: null, date: null });
    void navigate({ to: "/drive", search: searchOf(next), replace });
  }
  function goPlace(next: Place) {
    go({ place: next, folders: [] });
  }
  /** Back where the user came from, else the parent folder. */
  function up() {
    if (folders.length === 0) return;
    if (router.history.canGoBack()) router.history.back();
    else go({ place, folders: folders.slice(0, -1) }, true);
  }
  function openFolder(entry: DriveEntry) {
    if (searching || place === "recent")
      go({ place: "drive", folders: pathTo(index.data, entry.id) });
    else go({ place, folders: [...folders, entry.id] });
  }
  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: listKey(scope, parentId) }),
      queryClient.invalidateQueries({ queryKey: ["drive", "index"] }),
    ]);
  }
  return {
    location,
    place,
    folders,
    parentId,
    scope,
    crumbs,
    here: crumbs.at(-1) ?? { id: null, name: placeTitle[place] },
    view,
    setView,
    sort,
    setSort,
    filters,
    setFilters,
    input,
    setInput,
    query,
    searching,
    visible,
    all: source,
    status: {
      pending: active.isPending,
      error: active.isError,
      stale: place !== "recent" && list.isPlaceholderData,
      fetching: active.isFetching,
      partial: (place === "recent" || searching) && index.data?.complete === false,
      retry: () => void active.refetch(),
    },
    locationOf: searching || place === "recent" ? folderName : null,
    canCreate: place === "drive" || (place === "shared" && parentId !== null),
    canMove: place === "drive" || place === "recent",
    go,
    goPlace,
    up,
    openFolder,
    refresh,
  };
}
export type DriveState = ReturnType<typeof useDriveState>;
