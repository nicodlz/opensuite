import * as React from "react";
import { useRef, type RefObject } from "react";
import { listWidthLimits, setPrefs } from "./prefs.ts";

const clamp = (value: number) =>
  Math.round(
    Math.min(listWidthLimits.max, Math.max(listWidthLimits.min, value)),
  );

/**
 * The divider between the list and the reader. Drag it, or focus it and use
 * the arrow keys, to resize the list; the width is remembered.
 */
export function PaneResizer({
  panes,
  width,
}: {
  panes: RefObject<HTMLElement | null>;
  width: number;
}) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const apply = (value: number) =>
    panes.current?.style.setProperty("--list-width", `${String(value)}px`);
  return (
    <button
      type="button"
      className="pane-resizer"
      aria-label={`Largeur de la liste : ${String(width)} pixels. Flèches gauche et droite pour la modifier.`}
      title="Glisser pour redimensionner, double-clic pour rétablir"
      onKeyDown={(event) => {
        const step = event.shiftKey ? 64 : 16;
        if (event.key === "ArrowLeft")
          setPrefs({ listWidth: clamp(width - step) });
        else if (event.key === "ArrowRight")
          setPrefs({ listWidth: clamp(width + step) });
        else return;
        event.preventDefault();
      }}
      onPointerDown={(event) => {
        drag.current = { x: event.clientX, width };
        event.currentTarget.setPointerCapture(event.pointerId);
        panes.current?.classList.add("resizing");
      }}
      onPointerMove={(event) => {
        if (drag.current)
          apply(clamp(drag.current.width + event.clientX - drag.current.x));
      }}
      onPointerUp={(event) => {
        const start = drag.current;
        drag.current = null;
        panes.current?.classList.remove("resizing");
        if (start)
          setPrefs({ listWidth: clamp(start.width + event.clientX - start.x) });
      }}
      onDoubleClick={() => setPrefs({ listWidth: 420 })}
    />
  );
}
