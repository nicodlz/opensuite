/**
 * The Esuno mobile apps are native shells around this web interface. Their
 * WebView appends `EsunoApp/<flavor>/<version>` to the user agent, such as
 * `EsunoApp/agenda/1.4.0`. Web-only chrome (product switching, install and
 * browser notification prompts) is hidden inside them.
 */
const marker = /\bEsunoApp\/([\w.-]+)\/([\w.-]+)/;

export type EsunoApp = { flavor: string; version: string };

export function esunoApp(userAgent = navigator.userAgent): EsunoApp | null {
  const match = marker.exec(userAgent);
  const [, flavor, version] = match ?? [];
  return flavor && version ? { flavor, version } : null;
}

export function isEsunoApp(userAgent = navigator.userAgent): boolean {
  return esunoApp(userAgent) !== null;
}

/**
 * Asks the native shell for a short vibration, if it offers one:
 * `window.EsunoNative.haptic(kind)`. Browsers do nothing.
 */
export function haptic(kind: "light" | "medium" | "selection" = "light") {
  const native: unknown = Reflect.get(window, "EsunoNative");
  if (typeof native !== "object" || native === null) return;
  const send: unknown = Reflect.get(native, "haptic");
  if (typeof send !== "function") return;
  try {
    Reflect.apply(send, native, [kind]);
  } catch {
    // A failing bridge must never break the gesture that asked for it.
  }
}
