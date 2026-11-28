import { useEffect, useRef, type RefObject } from "react";
import { haptic } from "../shell/native.ts";
import { noop, swallowNextClick, trackDrag } from "../ui/gestures/drag.ts";
import { animateSpring, rubberBand, snappy } from "../ui/gestures/spring.ts";

/** "right" is a finger moving to the right, revealing the left edge. */
export type SwipeSide = "left" | "right";

/** Share of the row width past which a released swipe acts. */
export const armShare = 0.4;
/** The left screen edge belongs to the navigation drawer. */
const drawerEdge = 24;
const longPressDelay = 450;

/** Whether a released swipe acts: far enough, or flung in its direction. */
export function swipeCommits(delta: number, velocity: number, width: number) {
  if (Math.abs(delta) >= width * armShare) return true;
  return (
    Math.abs(velocity) >= 0.6 &&
    Math.sign(velocity) === Math.sign(delta) &&
    Math.abs(delta) >= 56
  );
}

type Options = {
  /** Sides that have an action; a disabled side resists like an edge. */
  enabled: Record<SwipeSide, boolean>;
  /** Whether the row leaves the list when the action runs. */
  removes: (side: SwipeSide) => boolean;
  onSwipe: (side: SwipeSide) => void;
  onLongPress: () => void;
};

// A long press must not open the browser's own menu or text selection.
function blockMenu(event: Event) {
  if (event instanceof PointerEvent && event.pointerType === "mouse") return;
  event.preventDefault();
}

/** Long press with a finger, cancelled by movement or release. */
function trackLongPress(row: HTMLElement, onLongPress: () => void) {
  let timer = 0;
  let start: { x: number; y: number; id: number } | null = null;
  const clear = () => {
    window.clearTimeout(timer);
    start = null;
  };
  function down(event: PointerEvent) {
    if (event.pointerType === "mouse" || !event.isPrimary) return;
    start = { x: event.clientX, y: event.clientY, id: event.pointerId };
    timer = window.setTimeout(() => {
      start = null;
      haptic("medium");
      swallowNextClick(400);
      onLongPress();
    }, longPressDelay);
  }
  function move(event: PointerEvent) {
    if (!start || event.pointerId !== start.id) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10)
      clear();
  }
  row.addEventListener("pointerdown", down);
  row.addEventListener("pointermove", move);
  row.addEventListener("pointerup", clear);
  row.addEventListener("pointercancel", clear);
  row.addEventListener("contextmenu", blockMenu);
  return () => {
    clear();
    row.removeEventListener("pointerdown", down);
    row.removeEventListener("pointermove", move);
    row.removeEventListener("pointerup", clear);
    row.removeEventListener("pointercancel", clear);
    row.removeEventListener("contextmenu", blockMenu);
  };
}

/**
 * Swipe a conversation row sideways to act on it: the row follows the
 * finger over a revealed background, arms past 40 % of its width with a
 * haptic tick, and on release either flies out and acts or springs back.
 * `row` holds `.thread-swipe`, the part that moves.
 */
export function useRowSwipe(
  row: RefObject<HTMLElement | null>,
  options: Options,
) {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  useEffect(() => {
    const element = row.current;
    const content = element?.querySelector<HTMLElement>(".thread-swipe");
    if (!element || !content) return undefined;
    let stop: () => void = noop;
    let offset = 0;
    let armed = false;
    const width = () => element.offsetWidth || 1;
    function paint(value: number) {
      offset = value;
      content?.style.setProperty(
        "transform",
        `translate3d(${String(value)}px, 0, 0)`,
      );
      if (!element) return;
      element.dataset["swipe"] = value > 0 ? "right" : value < 0 ? "left" : "";
      const nowArmed = Math.abs(value) >= width() * armShare;
      if (nowArmed !== armed) {
        armed = nowArmed;
        element.toggleAttribute("data-armed", armed);
        haptic("selection");
      }
      element.style.setProperty(
        "--swipe-progress",
        String(Math.min(1, Math.abs(value) / (width() * armShare))),
      );
    }
    function reset() {
      content?.style.removeProperty("transform");
      element?.removeAttribute("data-swiping");
      element?.removeAttribute("data-armed");
      element?.style.removeProperty("--swipe-progress");
      if (element) element.dataset["swipe"] = "";
      armed = false;
      offset = 0;
    }
    function springTo(target: number, velocity: number, done?: () => void) {
      stop();
      stop = animateSpring({
        from: offset,
        to: target,
        velocity,
        config: snappy,
        onUpdate: paint,
        onRest: done,
      });
    }
    const stopDrag = trackDrag(element, {
      axis: "x",
      accept: (event) =>
        event.clientX > drawerEdge &&
        !(event.target instanceof Element && event.target.closest("input")),
      onStart() {
        stop();
        element.setAttribute("data-swiping", "");
      },
      onMove({ delta }) {
        const side: SwipeSide = delta > 0 ? "right" : "left";
        paint(
          latest.current.enabled[side]
            ? rubberBand(delta, width() * 0.75)
            : rubberBand(delta, 0) * 0.35,
        );
      },
      onEnd({ delta, velocity }) {
        const side: SwipeSide = delta > 0 ? "right" : "left";
        const acts =
          latest.current.enabled[side] &&
          swipeCommits(delta, velocity, width());
        if (!acts) {
          springTo(0, velocity, reset);
          return;
        }
        haptic("success");
        if (latest.current.removes(side)) {
          const out = (side === "right" ? 1 : -1) * (width() + 24);
          springTo(out, velocity, () => latest.current.onSwipe(side));
        } else {
          latest.current.onSwipe(side);
          springTo(0, velocity, reset);
        }
      },
      onCancel: () => springTo(0, 0, reset),
    });
    const stopPress = trackLongPress(element, () =>
      latest.current.onLongPress(),
    );
    return () => {
      stop();
      stopDrag();
      stopPress();
    };
  }, [row]);
}
