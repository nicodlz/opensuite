import { useEffect, useRef } from "react";

/** Keys that start a two-key shortcut, such as G then I for the inbox. */
const prefixes = new Set(["g", "*"]);
const chordTimeout = 1500;

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    (target instanceof HTMLInputElement &&
      !["checkbox", "radio", "button"].includes(target.type)));

/** The shortcut name for a key after an optional prefix: "j", "g i". */
export function shortcutName(prefix: string | null, key: string) {
  return prefix ? `${prefix} ${key.toLowerCase()}` : key;
}

/**
 * Mail keyboard shortcuts, Gmail style, while no field, dialog, menu or
 * composer has focus. `handlers` is read at each key press and maps names
 * from `shortcutName` to actions.
 */
export function useMailKeys(
  disabled: boolean,
  handlers: () => Record<string, () => void>,
) {
  const latest = useRef({ disabled, handlers });
  useEffect(() => {
    latest.current = { disabled, handlers };
  });
  useEffect(() => {
    let prefix: string | null = null;
    let timer = 0;
    function onKey(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        latest.current.disabled ||
        isTyping(event.target)
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(
          ".composer, [role=dialog], [role=menu], [role=listbox]",
        )
      )
        return;
      if (
        event.key === "Enter" &&
        event.target instanceof HTMLElement &&
        event.target.tagName === "BUTTON"
      )
        return;
      if (!prefix && prefixes.has(event.key) && !event.repeat) {
        prefix = event.key;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          prefix = null;
        }, chordTimeout);
        event.preventDefault();
        return;
      }
      const name = shortcutName(prefix, event.key);
      prefix = null;
      window.clearTimeout(timer);
      const handler = latest.current.handlers()[name];
      if (!handler || event.repeat) return;
      event.preventDefault();
      handler();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
}
