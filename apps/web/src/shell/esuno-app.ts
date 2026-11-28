/**
 * The Esuno mobile apps are native shells (WebView) around this web
 * interface. They append `EsunoApp/<flavor>/<version>` to the user agent,
 * such as `EsunoApp/mail/1.4.0`, and may expose `window.EsunoNative` for
 * device features such as haptic feedback. Web-only chrome (product
 * switching, install and browser notification prompts) is hidden inside them.
 *
 * This is the only place that recognises the native shell; `native.ts`
 * re-exports it for older imports.
 */
declare global {
  interface Window {
    /** Bridge injected by the Esuno apps; absent in browsers. */
    EsunoNative?: { haptic?: (kind?: string) => void };
  }
}

export type HapticKind = "light" | "medium" | "selection" | "success" | "warning";
export type EsunoApp = { flavor: string; version: string };

const agentPattern = /\bEsunoApp\/([a-z][\w-]*)\/([0-9A-Za-z.+_-]+)/i;

/** The native shell around this page, from its user agent, else null. */
export function esunoApp(userAgent = navigator.userAgent): EsunoApp | null {
  const match = agentPattern.exec(userAgent);
  const flavor = match?.[1];
  const version = match?.[2];
  return flavor && version ? { flavor: flavor.toLowerCase(), version } : null;
}

/** Whether this page runs inside an Esuno native app. */
export function isEsunoApp(userAgent?: string) {
  return esunoApp(userAgent) !== null;
}

/** The app flavor ("mail", "drive", "agenda"…), else null. */
export function esunoAppFlavor(userAgent?: string) {
  return esunoApp(userAgent)?.flavor ?? null;
}

/**
 * Where a native app opens when it starts at the root of a shared origin:
 * the Mail flavor starts in Mail. Null keeps the current location.
 */
export function nativeStartPath(
  app: EsunoApp | null,
  pathname: string,
  split: boolean,
): string | null {
  if (!app || split || pathname !== "/") return null;
  return app.flavor === "mail" ? "/mail" : null;
}

/** Marks the root element so CSS can hide chrome that only makes sense on the web. */
export function markEsunoApp(root = document.documentElement) {
  const app = esunoApp();
  if (app) root.dataset["esunoApp"] = app.flavor;
}

/** Marks the document and moves a Mail app that starts at "/" to Mail. */
export function prepareNativeShell(split: boolean) {
  const app = esunoApp();
  if (!app) return;
  markEsunoApp();
  const start = nativeStartPath(app, window.location.pathname, split);
  if (start) window.history.replaceState(null, "", start);
}

/** Asks the native shell for a short vibration; nothing in a browser. */
export function haptic(kind: HapticKind = "light") {
  try {
    window.EsunoNative?.haptic?.(kind);
  } catch {
    // A failing bridge must never break the gesture that asked for it.
  }
}
