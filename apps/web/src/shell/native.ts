/**
 * The Android apps are native shells (WebView) around this web interface.
 * They append `EsunoApp/<flavor>/<version>` to the user agent and may expose
 * `window.EsunoNative` for device features such as haptic feedback.
 */
declare global {
  interface Window {
    EsunoNative?: { haptic?: (kind?: string) => void };
  }
}

export type HapticKind = "light" | "medium" | "selection" | "success";
export type EsunoApp = { flavor: string; version: string };

const agentPattern = /\bEsunoApp\/([a-z][a-z0-9-]*)\/([0-9A-Za-z.+_-]+)/i;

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

/**
 * Marks the root element so CSS can hide web-only chrome (product switcher,
 * install and notification suggestions), and moves a Mail app to Mail.
 */
export function prepareNativeShell(split: boolean) {
  const app = esunoApp();
  if (!app) return;
  document.documentElement.dataset["esunoApp"] = app.flavor;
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
