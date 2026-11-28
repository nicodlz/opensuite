import { useRef, type TouchEvent } from "react";

/** Pixels of horizontal travel that commit a swipe. */
const COMMIT = 72;
/** Touches that start this close to the left edge are a Back gesture. */
const EDGE = 24;

const reduced = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Touch handlers for the phone reader: a swipe from the left edge goes back,
 * other horizontal swipes step to the newer (right) or older (left)
 * conversation. The element under the finger follows it while dragging.
 */
export function useSwipe({
  onBack,
  onStep,
}: {
  onBack: () => void;
  onStep: (direction: "next" | "previous") => void;
}) {
  const start = useRef<{ x: number; y: number; edge: boolean } | null>(null);
  const axis = useRef<"x" | "y" | null>(null);
  const target = useRef<HTMLElement | null>(null);
  function reset() {
    const element = target.current;
    if (element) {
      element.style.transition = reduced() ? "" : "transform 180ms ease-out";
      element.style.transform = "";
      element.style.opacity = "";
    }
    start.current = null;
    axis.current = null;
  }
  return {
    onTouchStart(event: TouchEvent<HTMLElement>) {
      const touch = event.touches[0];
      if (!touch || event.touches.length > 1) return;
      // Leave sideways scrolling of wide content (tables, code) alone.
      if (
        event.target instanceof Element &&
        event.target.closest("pre, table, input, textarea")
      )
        return;
      start.current = { x: touch.clientX, y: touch.clientY, edge: touch.clientX < EDGE };
      axis.current = null;
      target.current =
        event.currentTarget.querySelector<HTMLElement>(".reading-scroll") ??
        event.currentTarget;
      target.current.style.transition = "";
    },
    onTouchMove(event: TouchEvent<HTMLElement>) {
      const touch = event.touches[0];
      const from = start.current;
      if (!touch || !from) return;
      const dx = touch.clientX - from.x;
      const dy = touch.clientY - from.y;
      if (!axis.current && Math.hypot(dx, dy) > 10)
        axis.current = Math.abs(dx) > Math.abs(dy) * 1.4 ? "x" : "y";
      if (axis.current !== "x" || reduced() || !target.current) return;
      target.current.style.transform = `translateX(${String(dx * 0.6)}px)`;
      target.current.style.opacity = String(1 - Math.min(Math.abs(dx) / 600, 0.4));
    },
    onTouchEnd(event: TouchEvent<HTMLElement>) {
      const touch = event.changedTouches[0];
      const from = start.current;
      const horizontal = axis.current === "x";
      reset();
      if (!touch || !from || !horizontal) return;
      const dx = touch.clientX - from.x;
      if (Math.abs(dx) < COMMIT) return;
      if (from.edge && dx > 0) onBack();
      else onStep(dx < 0 ? "next" : "previous");
    },
    onTouchCancel: reset,
  };
}
