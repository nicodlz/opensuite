import { useEffect, useEffectEvent } from "react";

export type ShortcutHandlers = {
  search: () => void;
  newFolder: () => void;
  upload: () => void;
  rename: () => void;
  share: () => void;
  move: () => void;
  details: () => void;
  toggleView: () => void;
  trash: () => void;
  selectAll: () => void;
  clear: () => void;
  up: () => void;
  help: () => void;
};

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.matches("input:not([type=checkbox]):not([type=radio]), textarea, select"));

/** Which shortcut a key press means, or null. Exported for tests. */
export function shortcutFor(event: {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): keyof ShortcutHandlers | null {
  if (event.altKey) return null;
  const command = event.ctrlKey || event.metaKey;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (command) return key === "a" ? "selectAll" : null;
  if (event.shiftKey && key === "f") return "newFolder";
  if (event.shiftKey && key === "u") return "upload";
  const plain: Record<string, keyof ShortcutHandlers> = {
    "/": "search",
    "?": "help",
    n: "rename",
    ".": "share",
    z: "move",
    d: "details",
    v: "toggleView",
    Delete: "trash",
    "#": "trash",
    Escape: "clear",
    Backspace: "up",
  };
  return plain[key] ?? null;
}

/** Google Drive's keyboard shortcuts, outside fields, dialogs and menus. */
export function useDriveShortcuts(handlers: ShortcutHandlers, enabled: boolean) {
  const handle = useEffectEvent((event: KeyboardEvent) => {
    if (!enabled || event.defaultPrevented || typing(event.target)) return;
    if (
      event.target instanceof Element &&
      event.target.closest("[role='dialog'], [role='menu'], [role='alertdialog']")
    )
      return;
    const name = shortcutFor(event);
    if (!name) return;
    event.preventDefault();
    handlers[name]();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handle(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);
}
