import { useSyncExternalStore } from "react";

/** What a horizontal swipe on a conversation does. */
export type SwipeAction = "archive" | "trash" | "read" | "none";
export type MailPrefs = {
  density: "comfortable" | "compact";
  /** Where an open conversation shows on wide screens. */
  readingPane: "right" | "off";
  swipeRight: SwipeAction;
  swipeLeft: SwipeAction;
  /** Seconds during which a sent message can be recalled; 0 sends at once. */
  undoSend: 0 | 5 | 10 | 20 | 30;
  /** Width of the conversation list beside the reader, in pixels. */
  listWidth: number;
};

export const defaultPrefs: MailPrefs = {
  density: "comfortable",
  readingPane: "right",
  swipeRight: "archive",
  swipeLeft: "trash",
  undoSend: 5,
  listWidth: 420,
};
export const swipeChoices: SwipeAction[] = ["archive", "trash", "read", "none"];
export const undoSendChoices: MailPrefs["undoSend"][] = [0, 5, 10, 20, 30];
export const listWidthLimits = { min: 320, max: 720 };

const storageKey = "esuno-mail-prefs";
const listeners = new Set<() => void>();

const pick = <T>(value: unknown, choices: readonly T[], fallback: T): T =>
  choices.find((choice) => choice === value) ?? fallback;

/** Valid preferences from stored JSON; anything unknown keeps its default. */
export function parsePrefs(raw: string | null): MailPrefs {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed === "object" && parsed !== null)
      data = Object.fromEntries(Object.entries(parsed));
  } catch {
    data = {};
  }
  const width = Number(data["listWidth"]);
  return {
    density: pick(
      data["density"],
      ["comfortable", "compact"] as const,
      defaultPrefs.density,
    ),
    readingPane: pick(
      data["readingPane"],
      ["right", "off"] as const,
      defaultPrefs.readingPane,
    ),
    swipeRight: pick(data["swipeRight"], swipeChoices, defaultPrefs.swipeRight),
    swipeLeft: pick(data["swipeLeft"], swipeChoices, defaultPrefs.swipeLeft),
    undoSend: pick(data["undoSend"], undoSendChoices, defaultPrefs.undoSend),
    listWidth: Number.isFinite(width)
      ? Math.min(listWidthLimits.max, Math.max(listWidthLimits.min, width))
      : defaultPrefs.listWidth,
  };
}

function read(): MailPrefs {
  try {
    return parsePrefs(localStorage.getItem(storageKey));
  } catch {
    return defaultPrefs;
  }
}
let current = read();

export function setPrefs(change: Partial<MailPrefs>) {
  current = { ...current, ...change };
  try {
    localStorage.setItem(storageKey, JSON.stringify(current));
  } catch {
    // Without storage the choice lasts until the page is reloaded.
  }
  for (const listener of listeners) listener();
}

export function useMailPrefs(): MailPrefs {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}

export const swipeLabels: Record<SwipeAction, string> = {
  archive: "Archiver",
  trash: "Supprimer",
  read: "Lu / non lu",
  none: "Aucune action",
};
