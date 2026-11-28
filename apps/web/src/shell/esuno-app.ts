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
    EsunoNative?: {
      haptic?: (kind?: string) => void;
      openApp?: (app: string, path?: string) => unknown;
      signOut?: () => void;
      setSystemBars?: (options: { dark: boolean }) => void;
      /** Notification permission of the app: a permission name or boolean. */
      pushStatus?: () => unknown;
      requestPushPermission?: () => unknown;
    };
  }
}

export type HapticKind =
  "light" | "medium" | "selection" | "success" | "warning";
export type EsunoApp = { flavor: string; version: string };
/** Applications the Android shells can open natively. */
export type NativeApp = "mail" | "drive" | "agenda" | "contacts";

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

/** Where each app flavor starts when it opens at the root of a shared origin. */
const startPaths: Record<string, string> = {
  mail: "/mail",
  agenda: "/calendar",
  drive: "/drive",
  contacts: "/contacts",
  esuno: "/hub",
};

/**
 * Where a native app opens when it starts at the root of a shared origin:
 * Mail in Mail, Agenda in Calendar, Drive in Drive, the Esuno app in the hub.
 * Null keeps the current location (split origins already start in the app).
 */
export function nativeStartPath(
  app: EsunoApp | null,
  pathname: string,
  split: boolean,
): string | null {
  if (!app || split || pathname !== "/") return null;
  return startPaths[app.flavor] ?? null;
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

/**
 * Tells the Android shell whether the page is dark, so that the status and
 * navigation bar icons stay readable over it. Nothing in a browser.
 */
export function syncSystemBars(dark: boolean) {
  const bridge = window.EsunoNative;
  if (!isEsunoApp() || typeof bridge?.setSystemBars !== "function") return;
  try {
    bridge.setSystemBars({ dark });
  } catch {
    // The bars keep the system colours.
  }
}

/** Asks the native shell for a short vibration; nothing in a browser. */
export function haptic(kind: HapticKind = "light") {
  try {
    window.EsunoNative?.haptic?.(kind);
  } catch {
    // A failing bridge must never break the gesture that asked for it.
  }
}

/**
 * Asks the Android shell to open an application. Returns false when the page
 * runs in a browser or the shell has no bridge, so the caller navigates. When
 * the shell cannot open the app (not installed, unknown), it falls back to
 * navigating to `fallback` in this page.
 */
export function openNative(app: NativeApp, fallback: string) {
  const open = window.EsunoNative?.openApp;
  if (!isEsunoApp() || typeof open !== "function") return false;
  // Contacts live inside the Mail app.
  const [target, path] =
    app === "contacts" ? ["mail", "/contacts"] : [app, undefined];
  const navigate = () => window.location.assign(fallback);
  try {
    void Promise.resolve(open(target, path))
      .then((opened) => {
        if (opened === false) navigate();
        return undefined;
      })
      .catch(navigate);
  } catch {
    navigate();
  }
  return true;
}

/**
 * Lets the Android shell end the session on its side (cookies, push token,
 * back to its sign-in). Returns false in a browser.
 */
export function nativeSignOut() {
  const bridge = window.EsunoNative;
  if (!isEsunoApp() || typeof bridge?.signOut !== "function") return false;
  bridge.signOut();
  return true;
}

/** Whether notifications go through the Android shell instead of Web Push. */
export function nativePushAvailable() {
  const bridge = window.EsunoNative;
  return (
    isEsunoApp() &&
    typeof bridge?.pushStatus === "function" &&
    typeof bridge.requestPushPermission === "function"
  );
}

/** Reads a bridge answer (sync or promise, name or boolean) as a permission. */
async function asPermission(answer: unknown): Promise<NotificationPermission> {
  const raw: unknown = await answer;
  // The shell answers { permission, token, registered, products }.
  const value: unknown =
    typeof raw === "object" && raw !== null && "permission" in raw
      ? raw.permission
      : raw;
  if (value === true || value === "granted") return "granted";
  if (value === false || value === "denied") return "denied";
  return "default";
}

/** The app's notification permission, or null outside the Android shell. */
export async function nativePushStatus() {
  if (!nativePushAvailable()) return null;
  return asPermission(window.EsunoNative?.pushStatus?.());
}

/** Asks the Android shell for notification permission; null in a browser. */
export async function requestNativePushPermission() {
  if (!nativePushAvailable()) return null;
  return asPermission(window.EsunoNative?.requestPushPermission?.());
}
