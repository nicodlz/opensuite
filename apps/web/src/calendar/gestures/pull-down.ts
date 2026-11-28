import { useEffect, type RefObject } from "react";
import { useLatest } from "../use-latest.ts";
import { haptic } from "../../shell/esuno-app.ts";
import { claimGesture, gestureTaken, releaseGesture } from "./claim.ts";
import { animateSpring, gentle, velocityTracker } from "./spring.ts";

/**
 * Pull-down panel on phones: dragging `handle` down reveals `panel` (the
 * month) with the finger and springs it open or closed on release; dragging
 * up closes it. The panel's height is animated through `--pull` (0 to 1).
 */
export function usePullDown(
  handle: RefObject<HTMLElement | null>,
  getPanel: () => HTMLElement | null,
  open: boolean,
  onChange: (open: boolean) => void,
) {
  const state = useLatest(open);
  const change = useLatest(onChange);
  const find = useLatest(getPanel);
  useEffect(() => {
    const element = handle.current;
    if (!element) return undefined;
    let drag: {
      id: number;
      y: number;
      started: boolean;
      height: number;
      speed: ReturnType<typeof velocityTracker>;
    } | null = null;
    let stop: () => void = () => undefined;
    const set = (share: number) =>
      find.current()?.style.setProperty("--pull", String(share));
    function down(event: PointerEvent) {
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      const height = find.current()?.scrollHeight ?? 0;
      if (height === 0) return;
      stop();
      drag = {
        id: event.pointerId,
        y: event.clientY,
        started: false,
        height,
        speed: velocityTracker(),
      };
    }
    function move(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return;
      const dy = event.clientY - drag.y;
      if (!drag.started) {
        if (gestureTaken("pull")) {
          drag = null;
          return;
        }
        if (Math.abs(dy) < 10) return;
        if ((state.current && dy > 0) || (!state.current && dy < 0)) {
          drag = null;
          return;
        }
        drag.started = true;
        claimGesture("pull");
        find.current()?.setAttribute("data-dragging", "");
      }
      const base = state.current ? 1 : 0;
      drag.speed.add(dy / drag.height);
      set(Math.min(1, Math.max(0, base + dy / drag.height)));
    }
    function up(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return;
      const { started, y, height, speed } = drag;
      drag = null;
      if (!started) return;
      releaseGesture("pull");
      const base = state.current ? 1 : 0;
      const share = Math.min(
        1,
        Math.max(0, base + (event.clientY - y) / height),
      );
      const velocity = speed.velocity();
      const next =
        velocity > 0.002 ? true : velocity < -0.002 ? false : share > 0.5;
      stop = animateSpring({
        from: share,
        to: next ? 1 : 0,
        velocity,
        spring: gentle,
        onUpdate: set,
        onDone: () => {
          find.current()?.removeAttribute("data-dragging");
          find.current()?.style.removeProperty("--pull");
          if (next !== state.current) {
            haptic("light");
            change.current(next);
          }
        },
      });
    }
    function cancel(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return;
      drag = null;
      releaseGesture("pull");
      find.current()?.removeAttribute("data-dragging");
      find.current()?.style.removeProperty("--pull");
    }
    element.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      stop();
      element.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      releaseGesture("pull");
    };
  }, [handle, state, change, find]);
}
