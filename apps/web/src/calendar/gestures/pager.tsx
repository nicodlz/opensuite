import * as React from "react";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  type ReactNode,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import { haptic } from "../../shell/esuno-app.ts";
import { useLatest } from "../use-latest.ts";
import { claimGesture, gestureTaken, releaseGesture } from "./claim.ts";
import {
  animateSpring,
  prefersReducedMotion,
  velocityTracker,
} from "./spring.ts";

export type PagerHandle = {
  /** Slides to the next (1) or previous (-1) period, then shows it. */
  step: (direction: number) => void;
};

/** A swipe of this share of the width, or a flick, changes the period. */
const distanceShare = 0.28;
const flickSpeed = 0.35;
const lockDistance = 10;

type Drag = {
  id: number;
  x: number;
  y: number;
  locked: "x" | "y" | null;
  speed: ReturnType<typeof velocityTracker>;
};

/**
 * Horizontal swipe between periods. The current period sits between the
 * previous and the next one, which follow the finger; on release a spring
 * carries the flick to the next period or back. Vertical moves stay native
 * scrolling (`touch-action: pan-y`). Without `neighbors` (desktop), periods
 * change instantly.
 */
export function Pager({
  render,
  neighbors,
  onStep,
  handle,
  className = "",
}: {
  render: (offset: -1 | 0 | 1) => ReactNode;
  neighbors: boolean;
  onStep: (direction: number) => void;
  handle?: Ref<PagerHandle>;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const offset = useRef(0);
  const stop = useRef<() => void>(() => undefined);
  const latest = useLatest(onStep);

  const place = useCallback((x: number) => {
    offset.current = x;
    const element = track.current;
    if (element)
      element.style.transform =
        x === 0 ? "" : `translate3d(${String(x)}px, 0, 0)`;
  }, []);

  const settle = useCallback(
    (direction: number, velocity: number) => {
      const width = root.current?.clientWidth ?? 0;
      stop.current();
      stop.current = animateSpring({
        from: offset.current,
        to: -direction * width,
        velocity,
        onUpdate: place,
        onDone: () => {
          stop.current = () => undefined;
          if (direction !== 0) {
            flushSync(() => latest.current(direction));
            haptic("selection");
          }
          place(0);
        },
      });
    },
    [place, latest],
  );

  useImperativeHandle(
    handle,
    () => ({
      step(direction) {
        if (!neighbors || prefersReducedMotion()) latest.current(direction);
        else settle(direction, 0);
      },
    }),
    [neighbors, settle, latest],
  );

  useEffect(() => {
    const element = root.current;
    if (!element || !neighbors) return undefined;
    let drag: Drag | null = null;
    function down(event: PointerEvent) {
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      // The screen edge belongs to the drawer and Back swipes.
      if (event.clientX <= 24) return;
      stop.current();
      drag = {
        id: event.pointerId,
        x: event.clientX - offset.current,
        y: event.clientY,
        locked: offset.current === 0 ? null : "x",
        speed: velocityTracker(),
      };
    }
    function move(event: PointerEvent) {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (drag.locked === null) {
        if (
          gestureTaken("pager") ||
          (Math.abs(dy) > lockDistance && Math.abs(dy) > Math.abs(dx))
        ) {
          drag = null;
          return;
        }
        if (Math.abs(dx) < lockDistance) return;
        drag.locked = "x";
        claimGesture("pager");
      }
      drag.speed.add(dx);
      place(dx);
    }
    function up(event: PointerEvent) {
      if (!drag || event.pointerId !== drag.id) return;
      const current = drag;
      drag = null;
      if (current.locked !== "x") return;
      releaseGesture("pager");
      const width = element?.clientWidth ?? 1;
      const velocity = current.speed.velocity();
      const far = Math.abs(offset.current) > width * distanceShare;
      const flick =
        Math.abs(velocity) > flickSpeed &&
        Math.sign(velocity) === Math.sign(offset.current);
      const direction = far || flick ? (offset.current < 0 ? 1 : -1) : 0;
      settle(direction, velocity);
    }
    function cancel(event: PointerEvent) {
      if (!drag || event.pointerId !== drag.id) return;
      // A second finger (pinch) or the browser taking over the gesture.
      const locked = drag.locked === "x";
      drag = null;
      releaseGesture("pager");
      if (locked) settle(0, 0);
    }
    element.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      element.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      releaseGesture("pager");
    };
  }, [neighbors, place, settle]);

  useEffect(() => () => stop.current(), []);
  useTrackpadSwipe(root, neighbors, settle, latest);

  return (
    <div
      ref={root}
      className={`cal-pager ${className}`}
      data-neighbors={neighbors || undefined}
    >
      <div ref={track} className="cal-track">
        {neighbors && (
          <div className="cal-panel" data-offset="-1" inert aria-hidden="true">
            {render(-1)}
          </div>
        )}
        <div className="cal-panel" data-current>
          {render(0)}
        </div>
        {neighbors && (
          <div className="cal-panel" data-offset="1" inert aria-hidden="true">
            {render(1)}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Two-finger horizontal swipes on a trackpad change the period once per
 * gesture, sliding when neighbors are shown.
 */
function useTrackpadSwipe(
  root: React.RefObject<HTMLDivElement | null>,
  neighbors: boolean,
  settle: (direction: number, velocity: number) => void,
  latest: React.RefObject<(direction: number) => void>,
) {
  useEffect(() => {
    const element = root.current;
    if (!element) return undefined;
    let total = 0;
    let quietUntil = 0;
    let reset = 0;
    function wheel(event: WheelEvent) {
      if (event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY))
        return;
      event.preventDefault();
      window.clearTimeout(reset);
      reset = window.setTimeout(() => {
        total = 0;
      }, 180);
      if (performance.now() < quietUntil) return;
      total += event.deltaX;
      if (Math.abs(total) < 90) return;
      const direction = total > 0 ? 1 : -1;
      total = 0;
      quietUntil = performance.now() + 600;
      if (neighbors && !prefersReducedMotion()) settle(direction, 0);
      else latest.current(direction);
    }
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      element.removeEventListener("wheel", wheel);
      window.clearTimeout(reset);
    };
  }, [root, neighbors, settle, latest]);
}
