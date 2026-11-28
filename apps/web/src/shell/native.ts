import { isEsunoApp } from "./esuno-app.ts";

type HapticKind = "light" | "medium" | "selection" | "success" | "warning";
declare global {
  interface Window {
    /** Bridge injected by the Esuno Android app; absent in browsers. */
    EsunoNative?: { haptic?: (kind?: string) => void };
  }
}

/** The app flavor from "EsunoApp/<flavor>/<version>", else null. */
export function esunoAppFlavor(userAgent = navigator.userAgent) {
  return /EsunoApp\/([\w-]+)/.exec(userAgent)?.[1] ?? null;
}

/** Marks the document so CSS can hide chrome that only makes sense on the web. */
export function markEsunoApp(root = document.documentElement) {
  if (!isEsunoApp()) return;
  root.dataset["esunoApp"] = esunoAppFlavor() ?? "app";
}

/** A short vibration from the Android app; nothing in a browser. */
export function haptic(kind: HapticKind = "light") {
  try {
    window.EsunoNative?.haptic?.(kind);
  } catch {
    // The bridge is best effort.
  }
}
