import { ORPCError } from "@orpc/client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { billingQuery } from "../billing/client.ts";
import { haptic } from "../shell/native.ts";
import { command, entries, uploadFile } from "./client.ts";
import { executePlan, type UploadPlan } from "./dnd.ts";
import { count, type DriveEntry } from "./model.ts";
import { listKey } from "./queries.ts";

export type UploadJob = {
  plan: UploadPlan;
  parentId: string | null;
  /** Destination shown in the panel and the final notification. */
  label: string;
  /** In My Drive the user owns every existing file and can replace it. */
  owned: boolean;
};
export type UploadStatus =
  | "queued"
  | "uploading"
  | "checking"
  | "finalizing"
  | "done"
  | "skipped"
  | "failed";
export type UploadItem = {
  key: string;
  name: string;
  size: number;
  destination: string;
  status: UploadStatus;
  progress: number;
};
export type ConflictChoice = "replace" | "keep" | "skip";
export type Conflict = {
  name: string;
  replaceable: boolean;
  resolve: (choice: ConflictChoice, all: boolean) => void;
};

const phaseStatus: Record<string, UploadStatus> = {
  Uploading: "uploading",
  "Checking file": "checking",
  Finalizing: "finalizing",
};
const isAbort = (error: unknown) =>
  error instanceof DOMException && error.name === "AbortError";

/** A free "name (n).ext" among `taken`. */
export function freeName(taken: ReadonlySet<string>, wanted: string) {
  const dot = wanted.lastIndexOf(".");
  const [stem, extension] =
    dot > 0 ? [wanted.slice(0, dot), wanted.slice(dot)] : [wanted, ""];
  let copy = 1;
  while (taken.has(`${stem} (${copy})${extension}`)) copy++;
  return `${stem} (${copy})${extension}`;
}

/**
 * Upload queue with a per-file panel, as in Google Drive: jobs run one after
 * another, files of a job four at a time. Name conflicts are asked one at a
 * time; "apply to all" answers the rest of the job.
 */
export function useUploads(say: (message: string) => void) {
  const queryClient = useQueryClient();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [quotaError, setQuotaError] = useState(false);
  const queue = useRef<(UploadJob & { keys: Map<File, string> })[]>([]);
  const controller = useRef<AbortController | null>(null);
  const store = useRef(new Map<string, UploadItem>());
  const frame = useRef(0);
  const conflictTurn = useRef<Promise<unknown>>(Promise.resolve());
  const conflictChoice = useRef<ConflictChoice | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  // Parallel transfers report many times per frame; render at most once.
  function publish() {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      setItems([...store.current.values()]);
    });
  }
  function update(key: string, patch: Partial<UploadItem>) {
    const item = store.current.get(key);
    if (!item) return;
    store.current.set(key, { ...item, ...patch });
    publish();
  }

  function askConflict(name: string, replaceable: boolean, signal: AbortSignal) {
    const turn = conflictTurn.current.then(() => {
      const remembered = conflictChoice.current;
      if (remembered)
        return remembered === "replace" && !replaceable ? "keep" : remembered;
      return new Promise<ConflictChoice>((resolve) => {
        if (signal.aborted) return resolve("skip");
        const stop = () => answer("skip", false);
        const answer = (choice: ConflictChoice, everywhere: boolean) => {
          signal.removeEventListener("abort", stop);
          if (everywhere) conflictChoice.current = choice;
          setConflict(null);
          resolve(choice);
        };
        signal.addEventListener("abort", stop, { once: true });
        setConflict({ name, replaceable, resolve: answer });
      });
    });
    conflictTurn.current = turn;
    return turn;
  }

  async function runJob(
    job: UploadJob,
    signal: AbortSignal,
    keys: Map<File, string>,
    affected: Set<string | null>,
  ) {
    conflictChoice.current = null;
    // Existing folders are merged into; names are resolved with the user.
    const fresh = new Set<string>();
    const listings = new Map<string | null, Promise<DriveEntry[]>>();
    const existing = (folder: string | null) => {
      if (folder !== null && fresh.has(folder)) return Promise.resolve([]);
      const listing =
        listings.get(folder) ??
        entries({ action: "list", parentId: folder, trash: false }).catch(
          (): DriveEntry[] => [],
        );
      listings.set(folder, listing);
      return listing;
    };
    const reserved = new Map<string | null, Set<string>>();
    const named = async (folder: string | null, kind: string, name: string) =>
      (await existing(folder)).find(
        (entry) =>
          entry.kind === kind && entry.state === "ready" && entry.name === name,
      );
    let quota = false;
    const unreplaced: string[] = [];
    const result = await executePlan(job.plan, job.parentId, {
      signal,
      concurrency: 4,
      createFolder: async (name, parent) => {
        const match = await named(parent, "folder", name);
        if (match) return match.id;
        const created = await command({ action: "folder", name, parentId: parent });
        if (!("kind" in created)) throw new Error("Unexpected response");
        affected.add(parent);
        fresh.add(created.id);
        return created.id;
      },
      upload: async (file, parent) => {
        affected.add(parent);
        const key = keys.get(file) ?? "";
        const twin = await named(parent, "file", file.name);
        const choice = twin
          ? await askConflict(file.name, job.owned, signal)
          : "keep";
        if (choice === "skip") {
          update(key, { status: "skipped", progress: 1 });
          return false;
        }
        let name = file.name;
        if (twin && choice === "keep") {
          const taken = new Set([
            ...(await existing(parent)).map((entry) => entry.name),
            ...(reserved.get(parent) ?? []),
          ]);
          name = freeName(taken, file.name);
          reserved.set(parent, taken.add(name));
        }
        update(key, { status: "uploading", name });
        try {
          await uploadFile(
            file,
            parent,
            signal,
            (phase, value) =>
              update(key, {
                status: phaseStatus[phase] ?? "uploading",
                progress: phase === "Uploading" ? value : 1,
              }),
            name,
          );
          update(key, { status: "done", progress: 1 });
          // The replaced file goes to the trash, where it can be restored.
          if (twin && choice === "replace")
            await command({ action: "trash", id: twin.id }).catch(() =>
              unreplaced.push(file.name),
            );
          return true;
        } catch (error) {
          if (
            error instanceof ORPCError &&
            (error.code === "QUOTA_EXCEEDED" || error.code === "NO_PLAN")
          )
            quota = true;
          update(key, { status: isAbort(error) ? "skipped" : "failed" });
          throw error;
        }
      },
    });
    return { ...result, quota, unreplaced };
  }

  async function drain() {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    const affected = new Set<string | null>();
    let uploaded = 0;
    let skipped = 0;
    let quota = false;
    const failed: string[] = [];
    const unreplaced: string[] = [];
    let label = "";
    setQuotaError(false);
    try {
      const next = async (): Promise<void> => {
        const job = queue.current.shift();
        if (!job) return;
        label = job.label;
        affected.add(job.parentId);
        failed.push(...(job.plan.skipped ?? []));
        const result = await runJob(job, abort.signal, job.keys, affected);
        uploaded += result.uploaded;
        skipped += result.skipped;
        quota ||= result.quota;
        failed.push(...result.failed);
        unreplaced.push(...result.unreplaced);
        await next();
      };
      await next();
      const parts = [
        uploaded > 0
          ? `${count(uploaded, "fichier importé", "fichiers importés")} dans ${label}.`
          : "",
        skipped > 0 ? `${count(skipped, "fichier existant ignoré", "fichiers existants ignorés")}.` : "",
        unreplaced.length > 0
          ? `${count(unreplaced.length, "fichier remplacé n’a", "fichiers remplacés n’ont")} pas pu être mis à la corbeille.`
          : "",
        failed.length > 0
          ? `Échec pour ${count(failed.length, "élément")} : ${failed.slice(0, 3).join(", ")}${failed.length > 3 ? "…" : ""}`
          : "",
      ].filter(Boolean);
      setQuotaError(quota);
      haptic(failed.length > 0 ? "warning" : "success");
      say(parts.join(" ") || "Importation terminée.");
    } catch (error) {
      queue.current = [];
      for (const item of store.current.values())
        if (item.status !== "done" && item.status !== "failed")
          update(item.key, { status: "skipped" });
      say(
        isAbort(error)
          ? "Importation annulée."
          : error instanceof Error
            ? error.message
            : "L’importation a échoué. Réessayez.",
      );
    } finally {
      controller.current = null;
      await Promise.all(
        [...affected].map((id) =>
          queryClient.invalidateQueries({ queryKey: listKey("drive", id) }),
        ),
      );
      void queryClient.invalidateQueries({ queryKey: ["drive", "index"] });
      void queryClient.invalidateQueries({ queryKey: billingQuery.queryKey });
    }
  }

  function enqueue(job: UploadJob) {
    if (job.plan.files.length === 0 && job.plan.folders.length === 0) return;
    const keys = new Map<File, string>();
    for (const { file } of job.plan.files) {
      const key = crypto.randomUUID();
      keys.set(file, key);
      store.current.set(key, {
        key,
        name: file.name,
        size: file.size,
        destination: job.label,
        status: "queued",
        progress: 0,
      });
    }
    publish();
    queue.current.push({ ...job, keys });
    void drain();
  }
  function cancel() {
    queue.current = [];
    controller.current?.abort();
  }
  function dismiss() {
    if (controller.current) return;
    store.current.clear();
    publish();
  }
  return {
    items,
    active: items.some(
      (item) => item.status !== "done" && item.status !== "failed" && item.status !== "skipped",
    ),
    conflict,
    quotaError,
    enqueue,
    cancel,
    dismiss,
  };
}
export type Uploads = ReturnType<typeof useUploads>;
