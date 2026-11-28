import type { Mailbox } from "@opensuite/contracts";
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

/** `value`, once it has stopped changing for `delay` milliseconds. */
export function useDebounced<T>(value: T, delay: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** The tab names the folder and its unread count. */
export function useMailTitle(folder: Mailbox | undefined) {
  useEffect(() => {
    document.title = folder
      ? `${folder.name}${folder.unread ? ` (${String(folder.unread)})` : ""} · Esuno Mail`
      : "Esuno Mail";
  }, [folder]);
}

/** The remembered width of the list beside the reader. */
export function useListWidth(
  panes: RefObject<HTMLElement | null>,
  width: number,
) {
  useLayoutEffect(() => {
    panes.current?.style.setProperty("--list-width", `${String(width)}px`);
  }, [panes, width]);
}
