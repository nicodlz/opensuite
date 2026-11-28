import type { ThemeChoice } from "@opensuite/design-tokens";
import { useSyncExternalStore } from "react";
import { syncSystemBars } from "./esuno-app.ts";

const storageKey = "opensuite-theme";
const listeners = new Set<() => void>();

function read(): ThemeChoice {
  try {
    const stored = localStorage.getItem(storageKey);
    return stored === "light" || stored === "dark" || stored === "system"
      ? stored
      : "light";
  } catch {
    return "light";
  }
}
const systemDark =
  typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;
function apply(choice: ThemeChoice) {
  document.documentElement.dataset["theme"] = choice;
  syncSystemBars(
    choice === "dark" || (choice === "system" && systemDark?.matches === true),
  );
}
let current = read();
apply(current);
systemDark?.addEventListener("change", () => {
  if (current === "system") apply(current);
});

export function setTheme(value: string) {
  if (value !== "system" && value !== "light" && value !== "dark") return;
  current = value;
  localStorage.setItem(storageKey, value);
  apply(value);
  for (const listener of listeners) listener();
}
export function useTheme(): ThemeChoice {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
