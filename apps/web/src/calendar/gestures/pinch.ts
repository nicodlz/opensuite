import { useEffect, type RefObject } from "react";
import { useLatest } from "../use-latest.ts";
import { haptic } from "../../shell/esuno-app.ts";
import { claimGesture, releaseGesture } from "./claim.ts";

export const minHour = 28;
export const maxHour = 128;
const clampHour = (value: number) =>
  Math.round(Math.min(maxHour, Math.max(minHour, value)));

/**
 * Pinching the time grid, or Ctrl + wheel (a trackpad pinch), changes the
 * height of an hour. The time under the fingers stays put. While the
 * fingers move only the `--cal-hour` variable changes; the new height is
 * committed with `onCommit` when they lift.
 */
export function usePinchZoom(
  scroller: RefObject<HTMLElement | null>,
  hour: number,
  onCommit: (hour: number) => void,
) {
  const current = useLatest(hour);
  const commit = useLatest(onCommit);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    let pinch: {
      distance: number;
      hour: number;
      minute: number;
      y: number;
    } | null = null;
    let live = current.current;
    function apply(next: number, focusY: number, minute: number) {
      if (!element) return;
      live = next;
      element.style.setProperty("--cal-hour", `${String(next)}px`);
      const top = element.getBoundingClientRect().top;
      const body = element.querySelector<HTMLElement>(".cal-columns");
      const offset = body
        ? body.getBoundingClientRect().top - top + element.scrollTop
        : 0;
      element.scrollTop = offset + (minute * next) / 60 - (focusY - top);
    }
    function minuteAt(y: number) {
      const body = element?.querySelector<HTMLElement>(".cal-columns");
      if (!element || !body) return 0;
      const rect = body.getBoundingClientRect();
      return ((y - rect.top) / live) * 60;
    }
    function measure(touches: TouchList) {
      const [a, b] = [touches[0], touches[1]];
      if (!a || !b) return null;
      return {
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        y: (a.clientY + b.clientY) / 2,
      };
    }
    function start(event: TouchEvent) {
      if (event.touches.length !== 2) return;
      const shape = measure(event.touches);
      if (!shape) return;
      claimGesture("pinch");
      live = current.current;
      pinch = { ...shape, hour: live, minute: minuteAt(shape.y) };
    }
    function move(event: TouchEvent) {
      if (!pinch) return;
      event.preventDefault();
      const shape = measure(event.touches);
      if (!shape) return;
      const next = clampHour((pinch.hour * shape.distance) / pinch.distance);
      if ((next === minHour || next === maxHour) && next !== live)
        haptic("light");
      apply(next, shape.y, pinch.minute);
    }
    function end(event: TouchEvent) {
      if (!pinch || event.touches.length >= 2) return;
      pinch = null;
      releaseGesture("pinch");
      commit.current(live);
    }
    let wheelTimer = 0;
    function wheel(event: WheelEvent) {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const minute = minuteAt(event.clientY);
      const next = clampHour(live * Math.exp(-event.deltaY / 200));
      apply(next, event.clientY, minute);
      window.clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(() => commit.current(live), 160);
    }
    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchmove", move, { passive: false });
    element.addEventListener("touchend", end);
    element.addEventListener("touchcancel", end);
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      element.removeEventListener("touchstart", start);
      element.removeEventListener("touchmove", move);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", end);
      element.removeEventListener("wheel", wheel);
      window.clearTimeout(wheelTimer);
      releaseGesture("pinch");
    };
  }, [scroller, current, commit]);
}
