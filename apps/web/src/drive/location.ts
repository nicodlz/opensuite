/**
 * Where the user is in Drive, kept in the address so that Back, a reload and
 * the Android app's back button behave like a native file browser:
 * `/drive?dossier=a,b` (My Drive › a › b), `?vue=recents`, `?vue=partages`
 * (Shared with me, optionally with `dossier`), `?vue=corbeille`.
 */
export type Place = "drive" | "recent" | "shared" | "trash";
export type DriveSearch = { vue?: string; dossier?: string };
export type Location = { place: Place; folders: string[] };

const views: Record<string, Place> = {
  recents: "recent",
  partages: "shared",
  corbeille: "trash",
};
const names: Record<Place, string | undefined> = {
  drive: undefined,
  recent: "recents",
  shared: "partages",
  trash: "corbeille",
};
const idPattern = /^[^,]{1,200}$/;

/** Router `validateSearch` for /drive: keeps only well-formed values. */
export function parseDriveSearch(search: Record<string, unknown>): DriveSearch {
  const result: DriveSearch = {};
  const vue = search["vue"];
  const dossier = search["dossier"];
  if (typeof vue === "string" && Object.hasOwn(views, vue)) result.vue = vue;
  if (typeof dossier === "string" && dossier.length <= 4000) {
    const ids = dossier.split(",").filter((id) => idPattern.test(id));
    if (ids.length > 0) result.dossier = ids.slice(0, 32).join(",");
  }
  return result;
}

export function locationOf(search: DriveSearch): Location {
  const place = (search.vue && views[search.vue]) || "drive";
  const folders =
    place === "recent" ? [] : (search.dossier?.split(",").filter(Boolean) ?? []);
  return { place, folders };
}

export function searchOf(location: Location): DriveSearch {
  const vue = names[location.place];
  const search: DriveSearch = {};
  if (vue) search.vue = vue;
  if (location.folders.length > 0 && location.place !== "recent")
    search.dossier = location.folders.join(",");
  return search;
}

export const placeTitle: Record<Place, string> = {
  drive: "Mon Drive",
  recent: "Récents",
  shared: "Partagés avec moi",
  trash: "Corbeille",
};
