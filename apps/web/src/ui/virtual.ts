import { useEffect, useState, type RefObject } from "react";

/** Rows of `count` items, `columns` per row, `rowHeight` px each. */
export function windowOf({
  count,
  columns,
  rowHeight,
  offset,
  viewport,
  overscan = 6,
}: {
  count: number;
  columns: number;
  rowHeight: number;
  /** Scroll position relative to the top of the list. */
  offset: number;
  viewport: number;
  overscan?: number;
}) {
  const rows = Math.ceil(count / Math.max(1, columns));
  const first = Math.max(0, Math.floor(offset / rowHeight) - overscan);
  const last = Math.min(
    rows,
    Math.ceil((offset + viewport) / rowHeight) + overscan,
  );
  return {
    start: first * columns,
    end: Math.min(count, last * columns),
    before: first * rowHeight,
    after: Math.max(0, (rows - last) * rowHeight),
  };
}

/**
 * The slice of a long list worth rendering in `scroller`. Off below
 * `threshold` items, where rendering everything is cheaper than measuring.
 */
export function useVirtualWindow(
  scroller: RefObject<HTMLElement | null>,
  list: RefObject<HTMLElement | null>,
  { count, columns, rowHeight, threshold = 120 }: {
    count: number;
    columns: number;
    rowHeight: number;
    threshold?: number;
  },
) {
  const enabled = count > threshold;
  const [frame, setFrame] = useState({ offset: 0, viewport: 1200 });
  useEffect(() => {
    const element = scroller.current;
    if (!element || !enabled) return undefined;
    let pending = 0;
    const measure = () => {
      pending = 0;
      const top =
        (list.current?.getBoundingClientRect().top ?? 0) -
        element.getBoundingClientRect().top +
        element.scrollTop;
      setFrame({
        offset: Math.max(0, element.scrollTop - top),
        viewport: element.clientHeight,
      });
    };
    const schedule = () => {
      if (!pending) pending = requestAnimationFrame(measure);
    };
    measure();
    element.addEventListener("scroll", schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    return () => {
      cancelAnimationFrame(pending);
      element.removeEventListener("scroll", schedule);
      observer.disconnect();
    };
  }, [scroller, list, enabled]);
  if (!enabled) return { start: 0, end: count, before: 0, after: 0 };
  return windowOf({ count, columns, rowHeight, ...frame });
}

/** Columns of a grid of tiles at least `min` px wide in `element`. */
export function useColumns(
  element: RefObject<HTMLElement | null>,
  min: number,
  gap: number,
) {
  const [columns, setColumns] = useState(4);
  useEffect(() => {
    const node = element.current;
    if (!node) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      setColumns(Math.max(1, Math.floor((width + gap) / (min + gap))));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [element, min, gap]);
  return columns;
}
