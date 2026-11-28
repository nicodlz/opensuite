import type { PointerEvent as ReactPointerEvent } from "react";
import { useRef } from "react";
import { haptic } from "../shell/esuno-app.ts";
import {
  claimGesture,
  gestureTaken,
  releaseGesture,
} from "./gestures/claim.ts";

/** A finger held this long without moving picks up what is under it. */
export const longPress = 400;

type Handlers = {
  move: (event: PointerEvent) => void;
  end: (event: PointerEvent, dragged: boolean) => void;
  cancel: () => void;
  /** A finger has been held long enough to drag. */
  held?: () => void;
  /** Touch drags start at once, as from a resize handle. */
  immediate?: boolean;
};

/**
 * Follow one pointer until release. Mouse and pen drags start after a few
 * pixels; touch drags need a long press so that swipes keep scrolling and
 * paging. Escape cancels.
 */
export function trackPointer(down: ReactPointerEvent, handlers: Handlers) {
  const touch = down.pointerType === "touch";
  // No emulated mouse press after a finger lifts: it would focus the grid,
  // away from what the tap opens. Scrolling is not affected.
  if (touch) down.preventDefault();
  const { clientX, clientY, pointerId } = down;
  let held = touch && handlers.immediate === true;
  let dragged = false;
  if (held) claimGesture("drag");
  const timer =
    touch && !held
      ? window.setTimeout(() => {
          if (gestureTaken("drag")) return;
          held = true;
          claimGesture("drag");
          haptic("medium");
          handlers.held?.();
        }, longPress)
      : undefined;
  function cleanup() {
    window.clearTimeout(timer);
    releaseGesture("drag");
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    document.removeEventListener("keydown", key, true);
    document.removeEventListener("touchmove", blockScroll);
  }
  function move(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    const distance = Math.hypot(
      event.clientX - clientX,
      event.clientY - clientY,
    );
    if (!dragged) {
      if (touch && !held) {
        if (distance > 8) {
          cleanup();
          handlers.cancel();
        }
        return;
      }
      if (distance < 4) return;
      dragged = true;
      if (!touch) claimGesture("drag");
    }
    handlers.move(event);
  }
  function up(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    cleanup();
    handlers.end(event, dragged);
  }
  function cancel() {
    cleanup();
    handlers.cancel();
  }
  function key(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  }
  function blockScroll(event: TouchEvent) {
    if (held) event.preventDefault();
  }
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  document.addEventListener("keydown", key, true);
  document.addEventListener("touchmove", blockScroll, { passive: false });
}

/** Run `action` on a press that is neither a drag nor a scroll gesture. */
export function onTap(
  down: ReactPointerEvent<HTMLElement>,
  action: (element: HTMLElement) => void,
) {
  const element = down.currentTarget;
  if (down.button !== 0) return;
  if (down.target instanceof Element && down.target.closest("button")) return;
  trackPointer(down, {
    move: () => undefined,
    end: (_event, dragged) => {
      if (!dragged && !gestureTaken("tap")) action(element);
    },
    cancel: () => undefined,
  });
}

/** Ignore the click that follows a completed drag. */
export function useClickGuard() {
  const guard = useRef(false);
  return {
    arm() {
      guard.current = true;
      window.setTimeout(() => {
        guard.current = false;
      }, 0);
    },
    blocked: () => guard.current,
  };
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** Cell index under a pointer in a `columns` × `rows` grid element. */
export function cellAt(
  element: HTMLElement | null,
  x: number,
  y: number,
  columns: number,
  rows = 1,
) {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  const column = clamp(
    Math.floor(((x - rect.left) / rect.width) * columns),
    0,
    columns - 1,
  );
  const row = clamp(
    Math.floor(((y - rect.top) / rect.height) * rows),
    0,
    rows - 1,
  );
  return row * columns + column;
}
