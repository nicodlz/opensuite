import type { Mailbox } from "@opensuite/contracts";
import { useSyncExternalStore } from "react";

/**
 * Mail settings that only change how this device shows mail. They are stored
 * in this browser (like the theme) because the API has no preferences
 * endpoint; nothing here pretends to reach the server.
 */
type Density = "comfortable" | "compact";
type ReadingPane = "right" | "below" | "off";
type MarkRead = "immediately" | "after2s" | "never";
export type DevicePrefs = {
  density: Density;
  readingPane: ReadingPane;
  conversationView: boolean;
  markRead: MarkRead;
  showImages: "always" | "ask";
  showSnippets: boolean;
};
export const defaultPrefs: DevicePrefs = {
  density: "comfortable",
  readingPane: "right",
  conversationView: true,
  markRead: "immediately",
  showImages: "ask",
  showSnippets: true,
};
const storageKey = "esuno-mail-device-prefs";
const listeners = new Set<() => void>();

const choices: { [K in keyof DevicePrefs]: readonly DevicePrefs[K][] } = {
  density: ["comfortable", "compact"],
  readingPane: ["right", "below", "off"],
  conversationView: [true, false],
  markRead: ["immediately", "after2s", "never"],
  showImages: ["always", "ask"],
  showSnippets: [true, false],
};

/** Keeps only known keys with allowed values; anything else falls back to the default. */
function pick<T>(allowed: readonly T[], value: unknown, fallback: T): T {
  return allowed.find((item) => item === value) ?? fallback;
}
/** Keeps only known keys with allowed values; anything else falls back to the default. */
export function parsePrefs(raw: unknown): DevicePrefs {
  const source: Partial<Record<keyof DevicePrefs, unknown>> =
    raw !== null && typeof raw === "object" ? raw : {};
  return {
    density: pick(choices.density, source.density, defaultPrefs.density),
    readingPane: pick(
      choices.readingPane,
      source.readingPane,
      defaultPrefs.readingPane,
    ),
    conversationView: pick(
      choices.conversationView,
      source.conversationView,
      defaultPrefs.conversationView,
    ),
    markRead: pick(choices.markRead, source.markRead, defaultPrefs.markRead),
    showImages: pick(
      choices.showImages,
      source.showImages,
      defaultPrefs.showImages,
    ),
    showSnippets: pick(
      choices.showSnippets,
      source.showSnippets,
      defaultPrefs.showSnippets,
    ),
  };
}
function read(): DevicePrefs {
  try {
    const stored = localStorage.getItem(storageKey);
    return parsePrefs(stored ? JSON.parse(stored) : null);
  } catch {
    return defaultPrefs;
  }
}
let current: DevicePrefs | undefined;
function snapshot() {
  current ??= read();
  return current;
}
/** Saves one preference on this device; returns false when storage refused it. */
export function setPref<K extends keyof DevicePrefs>(
  key: K,
  value: DevicePrefs[K],
): boolean {
  const next = parsePrefs({ ...snapshot(), [key]: value });
  current = next;
  document.documentElement.dataset["mailDensity"] = next.density;
  for (const listener of listeners) listener();
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}
export function useDevicePrefs(): DevicePrefs {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, snapshot);
}

/** Folder or label name check, mirroring common IMAP/JMAP limits. */
export function validateFolderName(
  name: string,
  existing: readonly Pick<Mailbox, "id" | "name">[],
  selfId?: string,
): string | null {
  const value = name.trim();
  if (!value) return "Saisissez un nom.";
  if (value.length > 100) return "100 caractères au maximum.";
  if (/[/\\]/.test(value)) return "Les caractères / et \\ ne sont pas permis.";
  const lower = value.toLocaleLowerCase("fr");
  const reserved = [
    "inbox",
    "boîte de réception",
    "brouillons",
    "envoyés",
    "archives",
    "corbeille",
    "spam",
  ];
  if (reserved.includes(lower)) return "Ce nom est réservé.";
  if (
    existing.some(
      (box) => box.id !== selfId && box.name.toLocaleLowerCase("fr") === lower,
    )
  )
    return "Un dossier porte déjà ce nom.";
  return null;
}

export const signatureLimit = 10_000;
export function validateSignature(text: string): string | null {
  return text.length > signatureLimit
    ? `${signatureLimit.toLocaleString("fr")} caractères au maximum.`
    : null;
}

export type VacationDraft = {
  enabled: boolean;
  subject: string;
  body: string;
  from: string;
  to: string;
};
/** Returns a field → message map; empty when the reply can be saved. */
export function validateVacation(
  draft: VacationDraft,
): Partial<Record<keyof VacationDraft, string>> {
  const errors: Partial<Record<keyof VacationDraft, string>> = {};
  if (!draft.enabled) return errors;
  if (!draft.body.trim()) errors.body = "Saisissez le message de réponse.";
  if (draft.subject.length > 200) errors.subject = "200 caractères au maximum.";
  if (draft.from && draft.to && draft.to < draft.from)
    errors.to = "La date de fin doit suivre la date de début.";
  return errors;
}

export const roleLabels: Record<Mailbox["role"], string> = {
  inbox: "Boîte de réception",
  drafts: "Brouillons",
  sent: "Envoyés",
  archive: "Archives",
  trash: "Corbeille",
  junk: "Spam",
  custom: "Dossier",
};
/** System folders first in a fixed order, then custom ones alphabetically. */
export function sortFolders(boxes: readonly Mailbox[]) {
  const order = Object.keys(roleLabels);
  return boxes.toSorted((a, b) =>
    a.role === b.role
      ? a.name.localeCompare(b.name, "fr")
      : order.indexOf(a.role) - order.indexOf(b.role),
  );
}
