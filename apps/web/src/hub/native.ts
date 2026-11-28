/** Applications the Android shells can open natively. */
export type NativeApp = "mail" | "drive" | "agenda" | "contacts";

declare global {
  interface Window {
    EsunoNative?: { openApp?: (app: NativeApp) => void };
  }
}

/** True inside the Esuno Android shells (user agent "EsunoApp/<flavor>/<version>"). */
export function inEsunoApp(userAgent = navigator.userAgent) {
  return /\bEsunoApp\/[\w.-]+\/[\w.-]+/.test(userAgent);
}

/**
 * Asks the Android shell to open an application. Returns false when the page
 * runs in a browser or the shell has no bridge, so the caller navigates.
 */
export function openNative(app: NativeApp) {
  const open = window.EsunoNative?.openApp;
  if (!inEsunoApp() || typeof open !== "function") return false;
  open(app);
  return true;
}
