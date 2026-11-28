import { useEffect, useEffectEvent, type RefObject } from "react";
import { haptic } from "../../shell/native.ts";
import { suppressNextClick } from "./touch.ts";

const HOLD_MS = 420;
const MOVE_TOLERANCE = 10;
const AUTOSCROLL_ZONE = 56;

let lastPress = -Infinity;
/** Whether a long press just ended; the tap the browser may add is ignored. */
export const pressedRecently = () => performance.now() - lastPress < 300;
/** Marks a long press as ended until the next touch, which is a new gesture. */
function markPressed() {
  lastPress = performance.now();
  document.addEventListener(
    "pointerdown",
    () => {
      lastPress = -Infinity;
    },
    { capture: true, once: true },
  );
}

/** The list index of the row under a point, from `data-index`. */
function indexAt(x: number, y: number) {
  const element = document.elementFromPoint(x, y)?.closest("[data-index]");
  const value = element?.getAttribute("data-index");
  return value === null || value === undefined ? null : Number(value);
}

/**
 * Long-press a row (`data-index`) to select it, then keep the finger down
 * and drag over other rows to select the range, as in Google Drive and
 * Google Photos. Near the top or bottom of `scroller`, the list scrolls by
 * itself. The browser's own long-press menu is suppressed on these rows.
 */
export function useLongPressSelect(
  container: RefObject<HTMLElement | null>,
  scroller: RefObject<HTMLElement | null>,
  handlers: {
    onLongPress: (index: number) => void;
    onRange: (anchor: number, index: number) => void;
  },
  enabled = true,
) {
  const press = useEffectEvent(handlers.onLongPress);
  const range = useEffectEvent(handlers.onRange);
  useEffect(() => {
    const element = container.current;
    if (!element || !enabled) return undefined;
    let timer = 0;
    let frame = 0;
    let anchor: number | null = null;
    let origin = { x: 0, y: 0 };
    let finger = { x: 0, y: 0 };
    let last: number | null = null;
    const stop = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      timer = 0;
      frame = 0;
      anchor = null;
      last = null;
    };
    const extend = () => {
      if (anchor === null) return;
      const index = indexAt(finger.x, finger.y);
      if (index !== null && index !== last) {
        last = index;
        haptic("selection");
        range(anchor, index);
      }
    };
    const autoscroll = () => {
      const area = scroller.current;
      if (!area || anchor === null) return;
      const box = area.getBoundingClientRect();
      const speed =
        finger.y < box.top + AUTOSCROLL_ZONE
          ? -(box.top + AUTOSCROLL_ZONE - finger.y) / 3
          : finger.y > box.bottom - AUTOSCROLL_ZONE
            ? (finger.y - (box.bottom - AUTOSCROLL_ZONE)) / 3
            : 0;
      if (speed) {
        area.scrollTop += speed;
        extend();
      }
      frame = requestAnimationFrame(autoscroll);
    };
    function onStart(event: TouchEvent) {
      const touch = event.touches[0];
      if (event.touches.length !== 1 || !touch) return stop();
      const row = event.target instanceof Element
        ? event.target.closest("[data-index]")
        : null;
      // Buttons inside the row (its menu, its checkbox) keep their tap.
      if (
        !row ||
        (event.target instanceof Element &&
          event.target.closest("[data-no-long-press]"))
      )
        return undefined;
      origin = { x: touch.clientX, y: touch.clientY };
      finger = origin;
      const index = Number(row.getAttribute("data-index"));
      timer = window.setTimeout(() => {
        timer = 0;
        anchor = index;
        last = index;
        haptic("medium");
        press(index);
        frame = requestAnimationFrame(autoscroll);
      }, HOLD_MS);
      return undefined;
    }
    function onMove(event: TouchEvent) {
      const touch = event.touches[0];
      if (!touch) return;
      finger = { x: touch.clientX, y: touch.clientY };
      if (timer) {
        if (
          Math.hypot(finger.x - origin.x, finger.y - origin.y) > MOVE_TOLERANCE
        )
          stop();
        return;
      }
      if (anchor === null) return;
      if (event.cancelable) event.preventDefault();
      extend();
    }
    function onEnd() {
      if (anchor !== null) {
        markPressed();
        suppressNextClick();
      }
      stop();
    }
    function onContextMenu(event: MouseEvent) {
      // Android fires this for a long press; the selection replaces it.
      if (
        event.target instanceof Element &&
        event.target.closest("[data-index]") &&
        (timer || anchor !== null || matchMedia("(pointer: coarse)").matches)
      )
        event.preventDefault();
    }
    element.addEventListener("touchstart", onStart, { passive: true });
    element.addEventListener("touchmove", onMove, { passive: false });
    element.addEventListener("touchend", onEnd);
    element.addEventListener("touchcancel", stop);
    element.addEventListener("contextmenu", onContextMenu);
    return () => {
      stop();
      element.removeEventListener("touchstart", onStart);
      element.removeEventListener("touchmove", onMove);
      element.removeEventListener("touchend", onEnd);
      element.removeEventListener("touchcancel", stop);
      element.removeEventListener("contextmenu", onContextMenu);
    };
  }, [container, scroller, enabled]);
}
