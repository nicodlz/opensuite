import { useRef, useState } from "react";

type Modifiers = { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean };

/** Ids from `from` to `to` in `order`, both included. */
export function rangeOf(order: readonly string[], from: string, to: string) {
  const [start, end] = [order.indexOf(from), order.indexOf(to)];
  if (start < 0 || end < 0) return [to];
  return order.slice(Math.min(start, end), Math.max(start, end) + 1);
}

/**
 * Multiple selection over an ordered list, with the desktop conventions
 * (click, Ctrl/⌘-click, Shift-click) and the touch ones (long-press, then
 * drag over rows to extend). Ids no longer in `order` drop out.
 */
export function useSelection(order: readonly string[]) {
  const [chosen, setChosen] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  // The selection when a touch drag started, which the dragged range adds to.
  const base = useRef<string[]>([]);
  const present = new Set(order);
  const ids = chosen.filter((id) => present.has(id));

  function choose(id: string, modifiers: Modifiers) {
    const additive = modifiers.ctrlKey || modifiers.metaKey;
    if (modifiers.shiftKey && anchor.current && present.has(anchor.current)) {
      const range = rangeOf(order, anchor.current, id);
      setChosen((current) =>
        additive ? [...new Set([...current, ...range])] : range,
      );
      return;
    }
    anchor.current = id;
    if (additive) toggle(id);
    else setChosen([id]);
  }
  function toggle(id: string) {
    anchor.current = id;
    setChosen((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
  }
  /** A long press: the row joins the selection and anchors a drag. */
  function press(id: string) {
    anchor.current = id;
    base.current = ids.includes(id) ? ids : [...ids, id];
    setChosen(base.current);
  }
  /** A touch drag from the anchor to `id`. */
  function drag(id: string) {
    const from = anchor.current;
    if (!from) return;
    setChosen([...new Set([...base.current, ...rangeOf(order, from, id)])]);
  }
  function set(next: readonly string[]) {
    anchor.current = next.at(-1) ?? null;
    setChosen([...next]);
  }
  function clear() {
    anchor.current = null;
    setChosen([]);
  }
  return {
    ids,
    has: (id: string) => ids.includes(id),
    choose,
    toggle,
    press,
    drag,
    set,
    all: () => set(order),
    clear,
  };
}
export type Selection = ReturnType<typeof useSelection>;
