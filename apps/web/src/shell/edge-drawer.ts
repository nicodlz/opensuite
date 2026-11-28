import { useEffect, useRef, type RefObject } from "react";
import { noop, trackDrag } from "../ui/gestures/drag.ts";
import { animateSpring, gentle } from "../ui/gestures/spring.ts";
import { drawerQuery } from "./media.ts";
import { haptic } from "./native.ts";

/** Width of the screen edge where a swipe opens the drawer. */
const edge = 24;

const blocked = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(
    target.closest(
      "[data-edge-back], [role='dialog']:not(.shell-sidebar), .composer, input[type='range']",
    ),
  );

/**
 * On narrow screens, a swipe from the left edge pulls the navigation drawer
 * out with the finger, and a swipe to the left on the open drawer pushes it
 * back. Pages that use the edge for something else, such as Back in a
 * reader, mark that area with `data-edge-back`.
 */
export function useEdgeDrawer(
  shell: RefObject<HTMLElement | null>,
  drawer: RefObject<HTMLElement | null>,
  open: boolean,
  setOpen: (open: boolean) => void,
) {
  const state = useRef({ open, setOpen });
  useEffect(() => {
    state.current = { open, setOpen };
  });
  useEffect(() => {
    const root = shell.current;
    if (!root) return undefined;
    const query = window.matchMedia(drawerQuery);
    let cancelAnimation: () => void = noop;
    let position = 0;
    const width = () => drawer.current?.offsetWidth ?? 300;
    function paint(offset: number) {
      position = offset;
      const element = drawer.current;
      if (!element) return;
      element.style.transform = `translate3d(${String(offset - width())}px, 0, 0)`;
      root?.style.setProperty(
        "--drawer-progress",
        String(Math.max(0, Math.min(1, offset / width()))),
      );
    }
    function settle(target: "open" | "closed", velocity: number) {
      cancelAnimation();
      cancelAnimation = animateSpring({
        from: position,
        to: target === "open" ? width() : 0,
        velocity,
        config: gentle,
        onUpdate: paint,
        onRest: () => {
          state.current.setOpen(target === "open");
          // Hand over to the stylesheet once React shows the new state.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              root?.classList.remove("drawer-dragging");
              drawer.current?.style.removeProperty("transform");
              root?.style.removeProperty("--drawer-progress");
            }),
          );
        },
      });
    }
    return trackDrag(document, {
      axis: "x",
      accept(event) {
        if (!query.matches || blocked(event.target)) return false;
        if (state.current.open)
          return (
            event.target instanceof Node &&
            (Boolean(drawer.current?.contains(event.target)) ||
              (event.target instanceof Element &&
                event.target.matches(".shell-scrim")))
          );
        return event.clientX <= edge;
      },
      onStart() {
        cancelAnimation();
        root.classList.add("drawer-dragging");
        paint(state.current.open ? width() : 0);
      },
      onMove({ delta }) {
        const base = state.current.open ? width() : 0;
        paint(Math.max(0, Math.min(width(), base + delta)));
      },
      onEnd({ delta, velocity }) {
        const opening = state.current.open
          ? !(delta < -width() * 0.3 || velocity < -0.4)
          : delta > width() * 0.35 || velocity > 0.4;
        if (opening !== state.current.open) haptic("light");
        settle(opening ? "open" : "closed", velocity);
      },
      onCancel() {
        settle(state.current.open ? "open" : "closed", 0);
      },
    });
  }, [shell, drawer]);
}
