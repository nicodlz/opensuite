import type { DriveOutput } from "@opensuite/contracts";
import type { GlyphName } from "../ui/glyphs.tsx";

export type DriveEntry = Extract<DriveOutput, { kind: string }>;
const previewTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
]);
export function canPreview(entry: DriveEntry) {
  return (
    entry.kind === "file" &&
    entry.state === "ready" &&
    entry.contentType !== null &&
    previewTypes.has(entry.contentType)
  );
}
/** Whether the preview endpoint returns a picture for a thumbnail. */
export const hasImageThumbnail = (entry: DriveEntry) =>
  canPreview(entry) && entry.contentType !== "application/pdf";

const units = ["Ko", "Mo", "Go", "To"];
/** French byte sizes: "512 o", "1,0 Ko", "18 Go". */
export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} o`;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = value < 10 ? 1 : 0;
  const text = value.toLocaleString("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${text} ${units[unit] ?? "To"}`;
}
export function validName(value: string) {
  return (
    value.length > 0 &&
    value.length <= 255 &&
    !value
      .split("")
      .some((char) => char.charCodeAt(0) < 32 || char === "/" || char === "\\")
  );
}
const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
export function sortEntries(entries: DriveEntry[]) {
  return entries.toSorted(
    (a, b) =>
      Number(b.kind === "folder") - Number(a.kind === "folder") ||
      collator.compare(a.name, b.name),
  );
}
export function contentType(file: File) {
  return /^[\w.+-]+\/[\w.+-]+$/.test(file.type)
    ? file.type
    : "application/octet-stream";
}

export type Category =
  | "folder"
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "doc"
  | "sheet"
  | "archive"
  | "code"
  | "text"
  | "other";
const byExtension: [RegExp, Category][] = [
  [/\.(png|jpe?g|gif|webp|avif|heic|heif|bmp|svg|tiff?)$/i, "image"],
  [/\.(mp4|webm|mov|m4v|ogv|mkv|avi)$/i, "video"],
  [/\.(mp3|wav|ogg|oga|m4a|flac|aac|opus)$/i, "audio"],
  [/\.pdf$/i, "pdf"],
  [/\.(docx?|odt|rtf|pages)$/i, "doc"],
  [/\.(xlsx?|ods|csv|tsv|numbers)$/i, "sheet"],
  [/\.(zip|rar|7z|tar|gz|tgz|bz2|xz)$/i, "archive"],
  [
    /\.(js|mjs|cjs|ts|tsx|jsx|json|py|rb|go|rs|java|kt|c|h|cpp|cs|php|sh|css|scss|html?|xml|ya?ml|toml|sql)$/i,
    "code",
  ],
  [/\.(txt|md|markdown|log|ini|cfg|conf|srt|vtt|tex)$/i, "text"],
];
/** What a file looks like to a person; stored types are often generic. */
export function category(entry: DriveEntry): Category {
  if (entry.kind === "folder") return "folder";
  const type = entry.contentType ?? "";
  if (type === "application/pdf") return "pdf";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  for (const [pattern, value] of byExtension)
    if (pattern.test(entry.name)) return value;
  if (type.startsWith("text/")) return "text";
  return "other";
}
export const categoryGlyph: Record<Category, GlyphName> = {
  folder: "folder",
  image: "image",
  video: "video",
  audio: "audio",
  pdf: "pdf",
  doc: "doc",
  sheet: "sheet",
  archive: "archive",
  code: "code",
  text: "doc",
  other: "file",
};
export const categoryLabel: Record<Category, string> = {
  folder: "Dossier",
  image: "Image",
  video: "Vidéo",
  audio: "Audio",
  pdf: "PDF",
  doc: "Document",
  sheet: "Feuille de calcul",
  archive: "Archive",
  code: "Code",
  text: "Texte",
  other: "Fichier",
};

/** Type filters offered as chips, as in Google Drive. */
export const typeFilters = [
  { id: "folder", label: "Dossiers", match: ["folder"] },
  { id: "image", label: "Images", match: ["image"] },
  { id: "pdf", label: "PDF", match: ["pdf"] },
  { id: "doc", label: "Documents", match: ["doc", "text", "code", "sheet"] },
  { id: "video", label: "Vidéos", match: ["video"] },
  { id: "audio", label: "Audio", match: ["audio"] },
  { id: "archive", label: "Archives", match: ["archive"] },
] as const satisfies readonly {
  id: string;
  label: string;
  match: readonly Category[];
}[];
export type TypeFilter = (typeof typeFilters)[number]["id"];

export const dateFilters = [
  { id: "today", label: "Aujourd’hui", days: 1 },
  { id: "week", label: "7 derniers jours", days: 7 },
  { id: "month", label: "30 derniers jours", days: 30 },
  { id: "year", label: "Cette année", days: 365 },
] as const;
export type DateFilter = (typeof dateFilters)[number]["id"];

export type SortKey = "name" | "created" | "size";
export type Sort = { key: SortKey; descending: boolean };
export const sortLabels: Record<SortKey, string> = {
  name: "Nom",
  created: "Date d’ajout",
  size: "Taille",
};

/** Folders first, then by the chosen key; names break ties. */
export function arrange(entries: readonly DriveEntry[], sort: Sort) {
  const sign = sort.descending ? -1 : 1;
  return entries.toSorted((a, b) => {
    const folders = Number(b.kind === "folder") - Number(a.kind === "folder");
    if (folders) return folders;
    const primary =
      sort.key === "created"
        ? Date.parse(a.createdAt) - Date.parse(b.createdAt)
        : sort.key === "size"
          ? a.size - b.size
          : collator.compare(a.name, b.name);
    return sign * primary || collator.compare(a.name, b.name);
  });
}

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("fr");
/** Search ignores case and accents: "ete" finds "Été". */
export const matches = (name: string, query: string) =>
  fold(name).includes(fold(query.trim()));

export function applyFilters(
  entries: readonly DriveEntry[],
  filters: { type: TypeFilter | null; date: DateFilter | null; query: string },
  now = Date.now(),
) {
  const types = filters.type
    ? new Set<Category>(
        typeFilters.find((filter) => filter.id === filters.type)?.match ?? [],
      )
    : null;
  const days = dateFilters.find((filter) => filter.id === filters.date)?.days;
  const since =
    filters.date === "today"
      ? new Date(now).setHours(0, 0, 0, 0)
      : filters.date === "year"
        ? new Date(new Date(now).getFullYear(), 0, 1).getTime()
        : days === undefined
          ? null
          : now - days * 86_400_000;
  return entries.filter(
    (entry) =>
      (!types || types.has(category(entry))) &&
      (since === null || Date.parse(entry.createdAt) >= since) &&
      (!filters.query || matches(entry.name, filters.query)),
  );
}

const dayFormat = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
});
const yearFormat = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("fr-FR", {
  hour: "2-digit",
  minute: "2-digit",
});
const longFormat = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeStyle: "short",
});
/** Short date as in file lists: a time today, else a day. */
export function shortDate(iso: string, now = new Date()) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  if (date.toDateString() === now.toDateString())
    return timeFormat.format(date);
  return date.getFullYear() === now.getFullYear()
    ? dayFormat.format(date)
    : yearFormat.format(date);
}
export const longDate = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : longFormat.format(date);
};

/** "1 élément", "3 éléments". */
export function count(value: number, singular: string, plural = `${singular}s`) {
  return `${value.toLocaleString("fr-FR")} ${value === 1 ? singular : plural}`;
}
