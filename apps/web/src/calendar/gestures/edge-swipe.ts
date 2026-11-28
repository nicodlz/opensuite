import { useEffect } from "react";
import { useLatest } from "../use-latest.ts";
import { haptic } from "../../shell/esuno-app.ts";
import { drawerQuery } from "../../shell/media.ts";
import { claimGesture, gestureTaken, releaseGesture } from "./claim.ts";
import { animateSpring, gentle, velocityTracker } from "./spring.ts";

/** Width of the screen edge that starts a swipe. */
const edge = 24;

type Target = {
  element: HTMLElement;
  /** Translation of the element for a finger `dx` from where it started. */
  position: (dx: number) => number;
  width: number;
  /** Swiping toward positive x completes the gesture. */
  finish: (dx: number, velocity: number) => boolean;
  complete: (from: number, velocity: number) => void;
  revert: (from: number, velocity: number) => void;
  scrim?: HTMLElement | null;
};

// The shell drawer: its sidebar, scrim and menu button (see shell.css).
const sidebar = () => document.querySelector<HTMLElement>(".shell-sidebar");
const scrim = () => document.querySelector<HTMLElement>(".shell-scrim");
const drawerOpen = () => document.querySelector(".shell.nav-open") !== null;

function setDrawerStyles(element: HTMLElement, x: number, width: number) {
  element.style.visibility = "visible";
  element.style.transition = "none";
  element.style.transform = `translate3d(${String(x)}px, 0, 0)`;
  const shade = scrim();
  if (!shade) return;
  shade.style.display = "block";
  shade.style.position = "fixed";
  shade.style.inset = "0";
  shade.style.zIndex = "55";
  shade.style.border = "0";
  shade.style.background = "rgb(0 0 0 / 0.5)";
  shade.style.transition = "none";
  shade.style.opacity = String(Math.max(0, Math.min(1, 1 + x / width)));
}

function clearDrawerStyles() {
  for (const element of [sidebar(), scrim()]) element?.removeAttribute("style");
}

/** Clear the inline styles once the shell has rendered its new state. */
function handBack() {
  requestAnimationFrame(() => requestAnimationFrame(clearDrawerStyles));
}

function drawerTarget(opening: boolean): Target | null {
  const element = sidebar();
  if (!element) return null;
  const width = element.offsetWidth || 300;
  const toggle = () =>
    (opening
      ? document.querySelector<HTMLElement>(".shell-menu-button")
      : scrim()
    )?.click();
  const move = (from: number, to: number, velocity: number, done: () => void) =>
    animateSpring({
      from,
      to,
      velocity,
      spring: gentle,
      onUpdate: (x) => setDrawerStyles(element, x, width),
      onDone: done,
    });
  return {
    element,
    width,
    position: (dx) =>
      opening ? Math.min(0, -width + dx) : Math.min(0, Math.max(-width, dx)),
    finish: (dx, velocity) =>
      opening
        ? dx > width * 0.35 || velocity > 0.4
        : dx < -width * 0.35 || velocity < -0.4,
    complete: (from, velocity) =>
      move(from, opening ? 0 : -width, velocity, () => {
        toggle();
        haptic("light");
        handBack();
      }),
    revert: (from, velocity) =>
      move(from, opening ? -width : 0, velocity, clearDrawerStyles),
  };
}

function layerTarget(layer: HTMLElement, onBack: () => void): Target {
  const width = layer.offsetWidth || window.innerWidth;
  const place = (x: number) => {
    layer.style.transform = x === 0 ? "" : `translate3d(${String(x)}px,0,0)`;
  };
  const move = (from: number, to: number, velocity: number, done: () => void) =>
    animateSpring({ from, to, velocity, onUpdate: place, onDone: done });
  return {
    element: layer,
    width,
    position: (dx) => Math.max(0, dx),
    finish: (dx, velocity) => dx > width * 0.35 || velocity > 0.45,
    complete: (from, velocity) =>
      move(from, width, velocity, () => {
        haptic("light");
        onBack();
      }),
    revert: (from, velocity) => move(from, 0, velocity, () => place(0)),
  };
}

/**
 * Phone edge gestures. From the left edge, a finger slides the open layer
 * (`[data-swipe-back]`, such as the event editor) away like Back, or, when
 * nothing is open, pulls the navigation drawer out. A drawer that is open
 * slides back closed.
 */
export function useEdgeSwipe(onBack: () => void) {
  const back = useLatest(onBack);
  useEffect(() => {
    const narrow = window.matchMedia(drawerQuery);
    let drag: {
      id: number;
      x: number;
      y: number;
      target: Target | null;
      started: boolean;
      speed: ReturnType<typeof velocityTracker>;
      fromEdge: boolean;
    } | null = null;

    function pick(fromEdge: boolean): Target | null {
      const layers =
        document.querySelectorAll<HTMLElement>("[data-swipe-back]");
      const layer = layers[layers.length - 1];
      if (layer)
        return fromEdge ? layerTarget(layer, () => back.current()) : null;
      if (drawerOpen()) return drawerTarget(false);
      return fromEdge ? drawerTarget(true) : null;
    }
    function down(event: PointerEvent) {
      if (event.pointerType !== "touch" || !narrow.matches || !event.isPrimary)
        return;
      const fromEdge = event.clientX <= edge;
      if (!fromEdge && !drawerOpen()) return;
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        target: null,
        started: false,
        speed: velocityTracker(),
        fromEdge,
      };
    }
    function move(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.started) {
        if (gestureTaken("edge") || Math.abs(dy) > Math.abs(dx) + 4) {
          drag = null;
          return;
        }
        if (Math.abs(dx) < 8) return;
        drag.target = pick(drag.fromEdge);
        if (!drag.target) {
          drag = null;
          return;
        }
        drag.started = true;
        claimGesture("edge");
      }
      const target = drag.target;
      if (!target) return;
      drag.speed.add(dx);
      const x = target.position(dx);
      if (target.element.matches("[data-swipe-back]"))
        target.element.style.transform = `translate3d(${String(x)}px,0,0)`;
      else setDrawerStyles(target.element, x, target.width);
    }
    function up(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return;
      const { target, started, x, speed } = drag;
      drag = null;
      if (!started || !target) return;
      releaseGesture("edge");
      const dx = event.clientX - x;
      const velocity = speed.velocity();
      const from = target.position(dx);
      if (target.finish(dx, velocity)) target.complete(from, velocity);
      else target.revert(from, velocity);
    }
    function cancel(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return;
      const { target, started } = drag;
      drag = null;
      releaseGesture("edge");
      if (started && target) target.revert(0, 0);
    }
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      releaseGesture("edge");
    };
  }, [back]);
}
