import { useEffect, useRef, type RefObject } from "react";
import { haptic } from "../shell/native.ts";
import { trackDrag, noop } from "../ui/gestures/drag.ts";
import { animateSpring, gentle, rubberBand } from "../ui/gestures/spring.ts";

const edge = 24;

type Options = {
  /** Gestures apply where the reader covers the list. */
  enabled: boolean;
  canStep: (direction: "next" | "previous") => boolean;
  onBack: () => void;
  onStep: (direction: "next" | "previous") => void;
};

const fromInteractive = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(target.closest("input, textarea, select, [role='menu'], .composer"));

/**
 * Touch gestures of the full-screen reader. From the left edge, the reader
 * follows the finger and uncovers the list; released far enough, it goes
 * Back. Elsewhere, a sideways swipe moves to the next (left) or previous
 * (right) conversation, the way a phone mail app pages through mail.
 * `pane` is the reading pane; `panes` gets `peek` while the list shows.
 */
export function useReaderGestures(
  pane: RefObject<HTMLElement | null>,
  panes: RefObject<HTMLElement | null>,
  options: Options,
) {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  useEffect(() => {
    const element = pane.current;
    if (!element) return undefined;
    let stop: () => void = noop;
    let back = 0;
    let page = 0;
    const width = () => element.offsetWidth || window.innerWidth;
    const content = () => element.querySelector<HTMLElement>(".reading-body");
    function paintBack(value: number) {
      back = value;
      element?.style.setProperty(
        "transform",
        `translate3d(${String(value)}px, 0, 0)`,
      );
      panes.current?.style.setProperty(
        "--peek",
        String(Math.max(0, Math.min(1, value / width()))),
      );
    }
    function endBack() {
      element?.style.removeProperty("transform");
      panes.current?.classList.remove("peek");
      panes.current?.style.removeProperty("--peek");
      back = 0;
    }
    function paintPage(value: number) {
      page = value;
      content()?.style.setProperty(
        "transform",
        `translate3d(${String(value)}px, 0, 0)`,
      );
    }
    function animate(
      from: number,
      to: number,
      velocity: number,
      paint: (value: number) => void,
      done?: () => void,
    ) {
      stop();
      stop = animateSpring({
        from,
        to,
        velocity,
        config: gentle,
        onUpdate: paint,
        onRest: done,
      });
    }
    const stopBack = trackDrag(element, {
      axis: "x",
      accept: (event) =>
        latest.current.enabled &&
        event.clientX <= edge &&
        !fromInteractive(event.target),
      onStart() {
        stop();
        panes.current?.classList.add("peek");
      },
      onMove: ({ delta }) => paintBack(Math.max(0, delta)),
      onEnd({ delta, velocity }) {
        if (delta > width() * 0.35 || (velocity > 0.45 && delta > 40)) {
          haptic("light");
          animate(back, width(), velocity, paintBack, () => {
            latest.current.onBack();
            requestAnimationFrame(endBack);
          });
        } else animate(back, 0, velocity, paintBack, endBack);
      },
      onCancel: () => animate(back, 0, 0, paintBack, endBack),
    });
    const stopPage = trackDrag(element, {
      axis: "x",
      accept: (event) =>
        latest.current.enabled &&
        event.clientX > edge &&
        !fromInteractive(event.target),
      onStart: () => stop(),
      onMove({ delta }) {
        const direction = delta < 0 ? "next" : "previous";
        paintPage(
          latest.current.canStep(direction)
            ? rubberBand(delta, width() * 0.6)
            : rubberBand(delta, 0) * 0.3,
        );
      },
      onEnd({ delta, velocity }) {
        const direction = delta < 0 ? "next" : "previous";
        const far = Math.abs(delta) > width() * 0.3;
        const flung =
          Math.abs(velocity) > 0.5 && Math.sign(velocity) === Math.sign(delta);
        if (!latest.current.canStep(direction) || !(far || flung)) {
          animate(page, 0, velocity, paintPage, () =>
            content()?.style.removeProperty("transform"),
          );
          return;
        }
        haptic("light");
        const sign = direction === "next" ? -1 : 1;
        animate(page, sign * width(), velocity, paintPage, () => {
          latest.current.onStep(direction);
          // The next conversation slides in from the other side.
          requestAnimationFrame(() => {
            page = -sign * width() * 0.35;
            paintPage(page);
            animate(page, 0, 0, paintPage, () =>
              content()?.style.removeProperty("transform"),
            );
          });
        });
      },
      onCancel: () => animate(page, 0, 0, paintPage),
    });
    return () => {
      stop();
      stopBack();
      stopPage();
      endBack();
    };
  }, [pane, panes]);
}
