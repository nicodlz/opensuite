import { useEffect, useRef, type RefObject } from "react";
import { noop } from "../ui/gestures/drag.ts";
import { haptic } from "../shell/native.ts";
import { animateSpring, rubberBand, snappy } from "../ui/gestures/spring.ts";

/** Pull distance at which releasing refreshes, in pixels. */
export const pullThreshold = 72;
const restingSpinner = 56;

/** Pull distance shown for a finger moved `distance` pixels down. */
export const pullDistance = (distance: number) =>
  rubberBand(Math.max(0, distance) * 0.55, pullThreshold * 1.2);

/**
 * Pull down at the top of `scroller` to refresh. The `indicator` element
 * follows the finger; it spins at rest while `onRefresh` runs. Touch events
 * are used because the browser takes over pointer events once it scrolls.
 */
export function usePullToRefresh(
  scroller: RefObject<HTMLElement | null>,
  indicator: RefObject<HTMLElement | null>,
  onRefresh: () => Promise<unknown>,
) {
  const refresh = useRef(onRefresh);
  useEffect(() => {
    refresh.current = onRefresh;
  });
  useEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    let start: { y: number; x: number } | null = null;
    let pulling = false;
    let busy = false;
    let pull = 0;
    let armed = false;
    let stop: () => void = noop;
    function paint(value: number) {
      pull = value;
      const dot = indicator.current;
      if (!dot) return;
      dot.style.transform = `translate3d(-50%, ${String(value - 48)}px, 0) rotate(${String(value * 4)}deg)`;
      dot.style.opacity = String(Math.min(1, value / pullThreshold));
      const nowArmed = value >= pullThreshold;
      if (nowArmed !== armed && !busy) {
        armed = nowArmed;
        dot.toggleAttribute("data-armed", armed);
        if (armed) haptic("selection");
      }
    }
    function settle(target: number, done?: () => void) {
      stop();
      stop = animateSpring({
        from: pull,
        to: target,
        config: snappy,
        onUpdate: paint,
        onRest: done,
      });
    }
    function begin(event: TouchEvent) {
      const touch = event.touches[0];
      if (busy || event.touches.length !== 1 || !touch) return;
      start =
        element && element.scrollTop <= 0
          ? { y: touch.clientY, x: touch.clientX }
          : null;
      pulling = false;
    }
    function move(event: TouchEvent) {
      const touch = event.touches[0];
      if (!start || !touch || !element) return;
      const dy = touch.clientY - start.y;
      const dx = touch.clientX - start.x;
      if (!pulling) {
        // Sideways or upward movement belongs to rows and scrolling.
        if (Math.abs(dx) > Math.abs(dy) || dy <= 4 || element.scrollTop > 0) {
          if (Math.abs(dx) > 8 || dy < -4) start = null;
          return;
        }
        pulling = true;
        stop();
        indicator.current?.setAttribute("data-visible", "");
      }
      if (event.cancelable) event.preventDefault();
      paint(pullDistance(dy));
    }
    function end() {
      if (!start) return;
      start = null;
      if (!pulling) return;
      pulling = false;
      const dot = indicator.current;
      if (pull < pullThreshold) {
        settle(0, () => dot?.removeAttribute("data-visible"));
        return;
      }
      busy = true;
      haptic("light");
      dot?.setAttribute("data-busy", "");
      settle(restingSpinner);
      void refresh
        .current()
        .catch(() => undefined)
        .finally(() => {
          busy = false;
          armed = false;
          dot?.removeAttribute("data-busy");
          dot?.removeAttribute("data-armed");
          settle(0, () => dot?.removeAttribute("data-visible"));
        });
    }
    element.addEventListener("touchstart", begin, { passive: true });
    element.addEventListener("touchmove", move, { passive: false });
    element.addEventListener("touchend", end);
    element.addEventListener("touchcancel", end);
    return () => {
      stop();
      element.removeEventListener("touchstart", begin);
      element.removeEventListener("touchmove", move);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", end);
    };
  }, [scroller, indicator]);
}
