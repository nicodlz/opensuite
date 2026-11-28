import { useEffect, type RefObject } from "react";
import { useLatest } from "../use-latest.ts";
import { haptic } from "../../shell/esuno-app.ts";
import { claimGesture, releaseGesture } from "./claim.ts";
import { animateSpring, gentle, velocityTracker } from "./spring.ts";

/**
 * A bottom sheet follows a finger dragging down from its grip or header
 * (`[data-sheet-grip]`), or from its content scrolled to the top. Released
 * far enough or flicked, it slides out and `onDismiss` runs; otherwise it
 * springs back. Only while `enabled` (phones).
 */
export function useSheetDrag(
  sheet: RefObject<HTMLElement | null>,
  enabled: boolean,
  onDismiss: () => void,
) {
  const dismiss = useLatest(onDismiss);
  useEffect(() => {
    const element = sheet.current;
    if (!element || !enabled) return undefined;
    let drag: {
      id: number;
      y: number;
      started: boolean;
      speed: ReturnType<typeof velocityTracker>;
    } | null = null;
    let stop: () => void = () => undefined;
    const place = (y: number) => {
      element.style.transform = y <= 0 ? "" : `translate3d(0,${String(y)}px,0)`;
    };
    function scrolledTop(target: EventTarget | null) {
      for (
        let node = target instanceof Element ? target : null;
        node && node !== element;
        node = node.parentElement
      )
        if (node.scrollTop > 0) return false;
      return true;
    }
    function down(event: PointerEvent) {
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      const grip = target.closest("[data-sheet-grip]") !== null;
      if (!grip && !scrolledTop(target)) return;
      stop();
      drag = {
        id: event.pointerId,
        y: event.clientY,
        started: false,
        speed: velocityTracker(),
      };
    }
    function move(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return;
      const dy = event.clientY - drag.y;
      if (!drag.started) {
        if (dy < 8) {
          if (dy < -8) drag = null;
          return;
        }
        drag.started = true;
        claimGesture("sheet");
      }
      drag.speed.add(dy);
      place(dy);
    }
    function up(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return;
      const { started, y, speed } = drag;
      drag = null;
      if (!started) return;
      releaseGesture("sheet");
      const dy = Math.max(0, event.clientY - y);
      const velocity = speed.velocity();
      const height = element?.offsetHeight ?? 1;
      const away = dy > height * 0.3 || velocity > 0.5;
      stop = animateSpring({
        from: dy,
        to: away ? height + 24 : 0,
        velocity,
        spring: gentle,
        onUpdate: place,
        onDone: () => {
          if (!away) return;
          haptic("light");
          dismiss.current();
        },
      });
    }
    function cancel(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return;
      drag = null;
      releaseGesture("sheet");
      place(0);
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
      releaseGesture("sheet");
    };
  }, [sheet, enabled, dismiss]);
}
