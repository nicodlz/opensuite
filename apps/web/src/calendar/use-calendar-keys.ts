import { useEffect } from "react";
import { useLatest } from "./use-latest.ts";

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

export type KeyActions = {
  /** A modal window is open: only it receives keys. */
  modal: boolean;
  /** A popover is open: Escape closes it. */
  popover: boolean;
  closePopover: () => void;
  today: () => void;
  view: (key: "d" | "w" | "m" | "a") => void;
  step: (direction: number) => void;
  create: () => void;
  /** Edit and delete the event whose details are open, if any. */
  edit: () => void;
  remove: () => void;
  search: () => void;
  help: () => void;
};

/**
 * Calendar shortcuts, as in other calendars: T, D/W/M/A, J/K (or N/P), C,
 * E, Delete, / and ?. Ignored while typing or with a modifier key.
 */
export function useCalendarKeys(actions: KeyActions) {
  const latest = useLatest(actions);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const current = latest.current;
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      if (current.modal || isTyping(event.target)) return;
      if (event.key === "Escape") {
        if (current.popover) {
          event.preventDefault();
          current.closePopover();
        }
        return;
      }
      if (event.repeat) return;
      const table: Record<string, () => void> = {
        t: current.today,
        d: () => current.view("d"),
        w: () => current.view("w"),
        m: () => current.view("m"),
        a: () => current.view("a"),
        j: () => current.step(1),
        n: () => current.step(1),
        k: () => current.step(-1),
        p: () => current.step(-1),
        c: current.create,
        e: current.edit,
        "/": current.search,
        "?": current.help,
      };
      const named =
        event.key === "Delete" || event.key === "Backspace"
          ? current.remove
          : table[event.key.length === 1 ? event.key.toLowerCase() : ""];
      if (!named) return;
      event.preventDefault();
      named();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [latest]);
}
