// Pure drag-and-drop helpers for Drive. Browser drag events stay in the page.

/** MIME type that marks a drag of Drive items started in this application. */
export const DRIVE_ITEMS_TYPE = "application/x-opensuite-drive-items";

export type DragKind = "items" | "files" | null;

/** Identifies what is being dragged from `DataTransfer.types` alone. */
export function dragKind(types: Iterable<string> | null | undefined): DragKind {
  const list = types ? Array.from(types) : [];
  if (list.includes(DRIVE_ITEMS_TYPE)) return "items";
  if (list.includes("Files")) return "files";
  return null;
}

export type DraggedItem = {
  id: string;
  kind: string;
  parentId: string | null;
  name: string;
};

export function encodeItems(items: readonly DraggedItem[]) {
  return JSON.stringify(
    items.map(({ id, kind, parentId, name }) => ({ id, kind, parentId, name })),
  );
}

function isDraggedItem(value: unknown): value is DraggedItem {
  if (typeof value !== "object" || value === null) return false;
  const record: Record<string, unknown> = { ...value };
  return (
    typeof record["id"] === "string" &&
    typeof record["kind"] === "string" &&
    typeof record["name"] === "string" &&
    (record["parentId"] === null || typeof record["parentId"] === "string")
  );
}

/** Reads items written by `encodeItems`; anything malformed yields no items. */
export function decodeItems(value: string): DraggedItem[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every(isDraggedItem) ? parsed : [];
  } catch {
    return [];
  }
}

export type MoveCheck =
  | { ok: true; items: DraggedItem[] }
  | { ok: false; reason: "empty" | "self" | "same-parent" };

/**
 * Validates moving `items` into `targetId`. `targetPath` lists the folder ids
 * from the root down to the target, so an item found there would be moved into
 * itself or one of its descendants. Items already in the target are skipped.
 */
export function checkMove(
  items: readonly DraggedItem[],
  targetId: string | null,
  targetPath: readonly (string | null)[],
): MoveCheck {
  if (items.length === 0) return { ok: false, reason: "empty" };
  const chain = new Set([...targetPath, targetId]);
  if (items.some((item) => chain.has(item.id)))
    return { ok: false, reason: "self" };
  const moving = items.filter((item) => item.parentId !== targetId);
  return moving.length === 0
    ? { ok: false, reason: "same-parent" }
    : { ok: true, items: moving };
}

export function moveRefusal(reason: "empty" | "self" | "same-parent") {
  return reason === "self"
    ? "Un dossier ne peut pas être déplacé dans lui-même ni dans l’un de ses sous-dossiers."
    : reason === "same-parent"
      ? "Déjà dans ce dossier."
      : "Rien à déplacer.";
}

// Minimal shapes of the File and Directory Entries API, satisfied by the DOM types.
export interface DropEntry {
  readonly name: string;
  readonly isFile: boolean;
  readonly isDirectory: boolean;
}
interface DropFileEntry extends DropEntry {
  file(
    success: (file: File) => void,
    error?: (error: DOMException) => void,
  ): void;
}
interface DropDirectoryReader {
  readEntries(
    success: (entries: DropEntry[]) => void,
    error?: (error: DOMException) => void,
  ): void;
}
interface DropDirectoryEntry extends DropEntry {
  createReader(): DropDirectoryReader;
}
const isFileEntry = (entry: DropEntry): entry is DropFileEntry =>
  entry.isFile && "file" in entry;
const isDirectoryEntry = (entry: DropEntry): entry is DropDirectoryEntry =>
  entry.isDirectory && "createReader" in entry;

/** One dropped item: its entry when the browser exposes one, otherwise its file. */
export type DropSource = { entry: DropEntry | null; file: File | null };

/** Folders to create and files to upload, with paths relative to the drop target. */
export type UploadPlan = {
  /** Folder paths, parents before children. */
  folders: string[][];
  /** Files with the path of the folder that contains them. */
  files: { file: File; path: string[] }[];
  /** Dropped entries that could not be read, by path. */
  skipped?: string[];
};
const isAbort = (error: unknown, signal?: AbortSignal) =>
  signal?.aborted === true ||
  (error instanceof DOMException && error.name === "AbortError");

function readBatch(reader: DropDirectoryReader) {
  return new Promise<DropEntry[]>((resolve, reject) => {
    reader.readEntries(resolve, reject);
  });
}
/** `readEntries` returns entries in batches; read until it returns none. */
export async function readAllEntries(
  reader: DropDirectoryReader,
  found: DropEntry[] = [],
): Promise<DropEntry[]> {
  const batch = await readBatch(reader);
  return batch.length === 0
    ? found
    : readAllEntries(reader, [...found, ...batch]);
}

function sequence<T>(values: readonly T[], run: (value: T) => Promise<void>) {
  return values.reduce<Promise<void>>(async (previous, value) => {
    await previous;
    await run(value);
  }, Promise.resolve());
}

// Runs up to `limit` values at a time, in order. The first rejection stops
// new work and is reported once the running values settle.
async function pool<T>(
  values: readonly T[],
  limit: number,
  run: (value: T) => Promise<void>,
) {
  let next = 0;
  let stopped = false;
  const workers = await Promise.allSettled(
    Array.from(
      { length: Math.min(limit, values.length) },
      async function work() {
        if (stopped || next >= values.length) return;
        const value = values[next++];
        if (value === undefined) return;
        try {
          await run(value);
        } catch (error) {
          stopped = true;
          throw error;
        }
        await work();
      },
    ),
  );
  const rejected = workers.find((worker) => worker.status === "rejected");
  if (rejected) throw rejected.reason;
}

// An unreadable file or folder is reported and skipped; the rest still uploads.
async function walk(entry: DropEntry, path: string[], plan: UploadPlan) {
  try {
    if (isFileEntry(entry)) {
      const file = await new Promise<File>((resolve, reject) => {
        entry.file(resolve, reject);
      });
      plan.files.push({ file, path });
    } else if (isDirectoryEntry(entry)) {
      const folder = [...path, entry.name];
      const children = await readAllEntries(entry.createReader());
      plan.folders.push(folder);
      await sequence(children, (child) => walk(child, folder, plan));
    }
  } catch {
    plan.skipped = [...(plan.skipped ?? []), [...path, entry.name].join("/")];
  }
}

/** Expands dropped files and folders into an upload plan. */
export async function planDrop(sources: readonly DropSource[]) {
  const plan: UploadPlan = { folders: [], files: [] };
  await sequence(sources, async (source) => {
    if (source.entry) await walk(source.entry, [], plan);
    else if (source.file) plan.files.push({ file: source.file, path: [] });
  });
  return plan;
}

/** Builds a plan from a folder picker, which sets `webkitRelativePath`. */
export function planFromFiles(files: readonly File[]): UploadPlan {
  const folders = new Map<string, string[]>();
  const planned = files.map((file) => {
    const segments = (file.webkitRelativePath || file.name)
      .split("/")
      .filter(Boolean);
    const path = segments.slice(0, -1);
    path.forEach((_segment, index) => {
      const prefix = path.slice(0, index + 1);
      folders.set(folderKey(prefix), prefix);
    });
    return { file, path };
  });
  return { folders: [...folders.values()], files: planned };
}

function folderKey(path: readonly string[]) {
  return path.join("\u0000");
}

export type PlanStep =
  | { kind: "folder"; name: string; index: number; total: number }
  | { kind: "file"; file: File; index: number; total: number };

/**
 * Creates the plan's folders below `rootId`, one at a time, then uploads its
 * files into them, `concurrency` at a time. A failed folder or file is
 * recorded and the plan goes on; only cancellation stops it.
 */
export async function executePlan(
  plan: UploadPlan,
  rootId: string | null,
  actions: {
    createFolder: (name: string, parentId: string | null) => Promise<string>;
    /** Resolves `false` when the file was deliberately skipped. */
    upload: (file: File, parentId: string | null) => Promise<boolean | void>;
    step?: (step: PlanStep) => void;
    signal?: AbortSignal;
    concurrency?: number;
  },
) {
  const ids = new Map<string, string | null>([["", rootId]]);
  const failed: string[] = [];
  let uploaded = 0;
  let skipped = 0;
  const parentOf = (path: readonly string[]) => {
    const id = ids.get(folderKey(path));
    if (id === undefined) throw new Error("Parent folder was not created");
    return id;
  };
  await sequence(
    plan.folders.map((path, index) => ({ path, index })),
    async ({ path, index }) => {
      actions.signal?.throwIfAborted();
      const name = path.at(-1) ?? "";
      actions.step?.({
        kind: "folder",
        name,
        index,
        total: plan.folders.length,
      });
      try {
        ids.set(
          folderKey(path),
          await actions.createFolder(name, parentOf(path.slice(0, -1))),
        );
      } catch (error) {
        if (isAbort(error, actions.signal)) throw error;
        failed.push(`${path.join("/")}/`);
      }
    },
  );
  await pool(
    plan.files.map((item, index) => ({ ...item, index })),
    actions.concurrency ?? 1,
    async ({ file, path, index }) => {
      actions.signal?.throwIfAborted();
      actions.step?.({ kind: "file", file, index, total: plan.files.length });
      try {
        if ((await actions.upload(file, parentOf(path))) === false)
          skipped += 1;
        else uploaded += 1;
      } catch (error) {
        if (isAbort(error, actions.signal)) throw error;
        failed.push([...path, file.name].join("/"));
      }
    },
  );
  return { uploaded, skipped, failed };
}
