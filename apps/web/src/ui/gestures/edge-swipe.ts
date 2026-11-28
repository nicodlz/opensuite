import { useEffect, useEffectEvent } from "react";
import { drawerQuery } from "../../shell/media.ts";
import { haptic } from "../../shell/native.ts";
import { animateSpring } from "./spring.ts";
import { attachTouchGesture, horizontal, type TouchGesture } from "./touch.ts";

const noop = () => {};
/** Touches starting this close to the left edge (px) are edge swipes. */
const EDGE = 24;
const BACK_DISTANCE = 96;

function edgeStart(x: number) {
  const safe = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--safe-left"),
  );
  return x <= EDGE + (Number.isFinite(safe) ? safe : 0);
}
/** Overlays (preview, dialogs, sheets) own their gestures. */
const blocked = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest(
    "[role='dialog'], [data-no-edge-swipe], input, textarea, .shell-sidebar",
  ) !== null;

function backIndicator() {
  const node = document.createElement("div");
  node.className = "edge-back";
  node.innerHTML =
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
  document.body.append(node);
  return node;
}

/** Back by swiping from the left edge, with an arrow that follows the finger. */
function backGesture(onBack: () => void): TouchGesture {
  let node: HTMLDivElement | null = null;
  let armed = false;
  let cancel = noop;
  const paint = (dx: number) => {
    if (!node) return;
    const progress = Math.min(1, dx / BACK_DISTANCE);
    node.style.opacity = String(progress);
    node.style.transform = `translateX(${Math.min(dx, BACK_DISTANCE) * 0.6 - 44 + 12}px) scale(${0.7 + progress * 0.3})`;
  };
  const release = (from: number) => {
    const current = node;
    cancel();
    cancel = animateSpring({
      from,
      to: 0,
      onUpdate: paint,
      onRest: () => current?.remove(),
    });
  };
  return {
    start: (point, event) => edgeStart(point.x) && !blocked(event.target),
    decide: (dx, dy) =>
      horizontal(dx, dy) && dx > 0
        ? "claim"
        : Math.abs(dy) > 8
          ? "release"
          : "wait",
    move: (dx) => {
      cancel();
      node ??= backIndicator();
      const past = dx >= BACK_DISTANCE;
      if (past && !armed) haptic("selection");
      armed = past;
      paint(Math.max(0, dx));
    },
    end: (dx, _dy, velocity) => {
      const go = dx >= BACK_DISTANCE || (dx > 40 && velocity.x > 700);
      release(Math.max(0, dx));
      node = null;
      armed = false;
      if (go) {
        haptic("light");
        onBack();
      }
    },
    cancel: () => {
      release(0);
      node = null;
    },
  };
}

const sidebar = () => document.querySelector<HTMLElement>(".shell-sidebar");
function clearDrawerStyle(element: HTMLElement | null) {
  if (!element) return;
  element.style.removeProperty("transform");
  element.style.removeProperty("transition");
  element.style.removeProperty("visibility");
}

/** Opens the navigation drawer by dragging it in from the left edge. */
function drawerGesture(): TouchGesture {
  let width = 300;
  let cancel = noop;
  const paint = (element: HTMLElement, offset: number) => {
    element.style.transform = `translateX(${offset - width}px)`;
  };
  return {
    start: (point, event) =>
      edgeStart(point.x) &&
      !blocked(event.target) &&
      !document.querySelector(".shell.nav-open"),
    decide: (dx, dy) =>
      horizontal(dx, dy) && dx > 0
        ? "claim"
        : Math.abs(dy) > 8
          ? "release"
          : "wait",
    move: (dx) => {
      const element = sidebar();
      if (!element) return;
      cancel();
      width = element.offsetWidth || width;
      element.style.transition = "none";
      element.style.visibility = "visible";
      paint(element, Math.min(width, Math.max(0, dx)));
    },
    end: (dx, _dy, velocity) => {
      const element = sidebar();
      if (!element) return;
      const open = dx > width * 0.35 || velocity.x > 500;
      cancel = animateSpring({
        from: Math.min(width, Math.max(0, dx)),
        to: open ? width : 0,
        velocity: velocity.x,
        onUpdate: (value) => paint(element, value),
        onRest: () => {
          if (open) {
            haptic("light");
            document.querySelector<HTMLElement>(".shell-menu-button")?.click();
          }
          // Let the shell's own classes take over once React has rendered.
          requestAnimationFrame(() => clearDrawerStyle(element));
        },
      });
    },
    cancel: () => clearDrawerStyle(sidebar()),
  };
}

/** Closes the open drawer by dragging it back to the left. */
function drawerCloseGesture(): TouchGesture {
  let cancel = noop;
  return {
    start: () => document.querySelector(".shell.nav-open") !== null,
    decide: (dx, dy) =>
      horizontal(dx, dy) && dx < 0
        ? "claim"
        : Math.abs(dy) > 8
          ? "release"
          : "wait",
    move: (dx) => {
      const element = sidebar();
      if (!element) return;
      cancel();
      element.style.transition = "none";
      element.style.transform = `translateX(${Math.min(0, dx)}px)`;
    },
    end: (dx, _dy, velocity) => {
      const element = sidebar();
      if (!element) return;
      const width = element.offsetWidth || 300;
      const close = -dx > width * 0.3 || velocity.x < -500;
      cancel = animateSpring({
        from: Math.min(0, dx),
        to: close ? -width : 0,
        velocity: velocity.x,
        onUpdate: (value) => {
          element.style.transform = `translateX(${value}px)`;
        },
        onRest: () => {
          if (close)
            document
              .querySelector<HTMLElement>(".shell-drawer-close")
              ?.click();
          requestAnimationFrame(() => clearDrawerStyle(element));
        },
      });
    },
    cancel: () => clearDrawerStyle(sidebar()),
  };
}

/**
 * Edge swipes on phones: from the left edge, Back when `canGoBack`, else the
 * navigation drawer opens with the finger. An open drawer closes by dragging
 * it left.
 */
export function useEdgeSwipe(canGoBack: boolean, onBack: () => void) {
  const back = useEffectEvent(onBack);
  useEffect(() => {
    if (!window.matchMedia(drawerQuery).matches) return undefined;
    const detachEdge = attachTouchGesture(
      document,
      canGoBack ? backGesture(() => back()) : drawerGesture(),
    );
    const drawer = sidebar();
    const detachDrawer = drawer
      ? attachTouchGesture(drawer, drawerCloseGesture())
      : () => {};
    return () => {
      detachEdge();
      detachDrawer();
    };
  }, [canGoBack]);
}
