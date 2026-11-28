import { haptic } from "../shell/native.ts";
import {
  animateSpring,
  reducedMotion,
  edgeResistance,
  springs,
} from "../ui/gestures/spring.ts";
import { SLOP, VelocityTracker } from "../ui/gestures/touch.ts";

export const MAX_SCALE = 6;
const DOUBLE_TAP_MS = 280;
const DOUBLE_TAP_SCALE = 2.5;

type Callbacks = {
  /** -1 or 1; returns false at either end of the list. */
  canStep: (delta: -1 | 1) => boolean;
  step: (delta: -1 | 1) => void;
  close: () => void;
  /** Zoom applies to images only. */
  zoomable: () => boolean;
  /** Whether a scrollable document (PDF, text) is scrolled to the top. */
  atTop: () => boolean;
  onScale: (scale: number) => void;
};
type View = { scale: number; x: number; y: number };

const distance = (a: Touch, b: Touch) =>
  Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
const middle = (a: Touch, b: Touch) => ({
  x: (a.clientX + b.clientX) / 2,
  y: (a.clientY + b.clientY) / 2,
});

/**
 * Touch gestures of the preview, as in Google Photos: pinch and double-tap
 * to zoom, drag to pan a zoomed image, swipe sideways between files, swipe
 * down to close. Transforms are written straight to the elements, so the
 * finger is followed at the display's frame rate without React renders.
 */
export function attachViewerGestures(
  stage: HTMLElement,
  layer: () => HTMLElement | null,
  track: HTMLElement,
  backdrop: () => HTMLElement | null,
  on: Callbacks,
) {
  let view: View = { scale: 1, x: 0, y: 0 };
  let slide = { x: 0, y: 0 };
  const cancels: (() => void)[] = [];
  const stop = () => {
    for (const cancel of cancels.splice(0)) cancel();
  };
  const paintView = () => {
    const element = layer();
    if (element)
      element.style.transform =
        view.scale === 1 && view.x === 0 && view.y === 0
          ? ""
          : `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`;
    on.onScale(view.scale);
  };
  const paintSlide = () => {
    track.style.transform =
      slide.x || slide.y ? `translate3d(${slide.x}px, ${slide.y}px, 0)` : "";
    const fade = Math.min(1, Math.abs(slide.y) / (stage.clientHeight * 0.6));
    const shade = backdrop();
    if (shade) shade.style.opacity = slide.y ? String(1 - fade * 0.8) : "";
  };
  /** Keeps a zoomed image covering the stage, with resistance past it. */
  const clamp = (next: View, elastic: boolean): View => {
    const element = layer();
    const width = (element?.offsetWidth ?? 0) * next.scale;
    const height = (element?.offsetHeight ?? 0) * next.scale;
    const limitX = Math.max(0, (width - stage.clientWidth) / 2);
    const limitY = Math.max(0, (height - stage.clientHeight) / 2);
    const fit = (value: number, limit: number) => {
      if (Math.abs(value) <= limit) return value;
      const over = Math.abs(value) - limit;
      return Math.sign(value) * (limit + (elastic ? edgeResistance(over, 80) : 0));
    };
    return { scale: next.scale, x: fit(next.x, limitX), y: fit(next.y, limitY) };
  };
  const animateView = (target: View) => {
    stop();
    const from = view;
    if (reducedMotion()) {
      view = target;
      paintView();
      return;
    }
    cancels.push(
      animateSpring({
        from: 0,
        to: 1,
        config: springs.gentle,
        onUpdate: (t) => {
          view = {
            scale: from.scale + (target.scale - from.scale) * t,
            x: from.x + (target.x - from.x) * t,
            y: from.y + (target.y - from.y) * t,
          };
          paintView();
        },
      }),
    );
  };
  /** Zooms to `scale` keeping the stage point (`px`, `py`) still. */
  const zoomAt = (scale: number, px: number, py: number, from = view): View => {
    const box = stage.getBoundingClientRect();
    const cx = px - (box.left + box.width / 2);
    const cy = py - (box.top + box.height / 2);
    const ratio = scale / from.scale;
    return {
      scale,
      x: cx - (cx - from.x) * ratio,
      y: cy - (cy - from.y) * ratio,
    };
  };
  const settleSlide = (velocity: { x: number; y: number }) => {
    const width = stage.clientWidth;
    const delta: -1 | 1 = slide.x < 0 ? 1 : -1;
    const flick = Math.abs(velocity.x) > 600 && Math.sign(velocity.x) === Math.sign(slide.x);
    if (slide.y > 0) {
      const dismiss = slide.y > 120 || velocity.y > 800;
      if (dismiss) {
        haptic("light");
        on.close();
        return;
      }
    } else if (slide.x && (Math.abs(slide.x) > width * 0.25 || flick) && on.canStep(delta)) {
      stop();
      cancels.push(
        animateSpring({
          from: slide.x,
          to: -delta * width,
          velocity: velocity.x / 1000, // px/s to px/ms
          onUpdate: (value) => {
            slide = { x: value, y: 0 };
            paintSlide();
          },
          onRest: () => {
            haptic("selection");
            on.step(delta);
            view = { scale: 1, x: 0, y: 0 };
            paintView();
            // The next file arrives from the side it was pulled from.
            slide = { x: delta * width * 0.25, y: 0 };
            paintSlide();
            cancels.push(
              animateSpring({
                from: slide.x,
                to: 0,
                onUpdate: (value) => {
                  slide = { x: value, y: 0 };
                  paintSlide();
                },
              }),
            );
          },
        }),
      );
      return;
    }
    const start = { ...slide };
    stop();
    cancels.push(
      animateSpring({
        from: 1,
        to: 0,
        velocity: 0,
        onUpdate: (t) => {
          slide = { x: start.x * t, y: start.y * t };
          paintSlide();
        },
      }),
    );
  };

  let mode: "none" | "deciding" | "pan" | "pinch" | "slide-x" | "slide-y" = "none";
  let origin = { x: 0, y: 0 };
  let startView = view;
  let pinch = { distance: 1, x: 0, y: 0 };
  let tracker = new VelocityTracker();
  let lastTap = { t: 0, x: 0, y: 0 };
  let moved = false;

  function onStart(event: TouchEvent) {
    stop();
    const [a, b] = [event.touches[0], event.touches[1]];
    if (!a) return;
    tracker = new VelocityTracker();
    if (b && on.zoomable()) {
      mode = "pinch";
      startView = view;
      const mid = middle(a, b);
      pinch = { distance: distance(a, b), x: mid.x, y: mid.y };
      return;
    }
    if (event.touches.length > 1) return;
    origin = { x: a.clientX, y: a.clientY };
    startView = view;
    moved = false;
    mode = view.scale > 1.01 ? "pan" : "deciding";
    tracker.add({ x: a.clientX, y: a.clientY, t: event.timeStamp });
  }
  function onMove(event: TouchEvent) {
    const [a, b] = [event.touches[0], event.touches[1]];
    if (!a || mode === "none") return;
    if (mode === "pinch" && b) {
      event.preventDefault();
      const mid = middle(a, b);
      const raw = startView.scale * (distance(a, b) / pinch.distance);
      const scale =
        raw > MAX_SCALE ? MAX_SCALE + edgeResistance(raw - MAX_SCALE, 1) : raw < 1 ? 1 - edgeResistance(1 - raw, 0.4) : raw;
      const zoomed = zoomAt(scale, pinch.x, pinch.y, startView);
      view = { scale, x: zoomed.x + (mid.x - pinch.x), y: zoomed.y + (mid.y - pinch.y) };
      paintView();
      return;
    }
    const dx = a.clientX - origin.x;
    const dy = a.clientY - origin.y;
    tracker.add({ x: a.clientX, y: a.clientY, t: event.timeStamp });
    if (Math.hypot(dx, dy) > SLOP) moved = true;
    if (mode === "deciding") {
      if (!moved) return;
      if (Math.abs(dx) > Math.abs(dy)) mode = "slide-x";
      else if (dy > 0 && on.atTop()) mode = "slide-y";
      else {
        mode = "none";
        return;
      }
    }
    if (event.cancelable) event.preventDefault();
    if (mode === "pan") {
      view = clamp({ scale: view.scale, x: startView.x + dx, y: startView.y + dy }, true);
      paintView();
    } else if (mode === "slide-x") {
      const delta: -1 | 1 = dx < 0 ? 1 : -1;
      slide = { x: on.canStep(delta) ? dx : dx * 0.25, y: 0 };
      paintSlide();
    } else if (mode === "slide-y") {
      slide = { x: 0, y: Math.max(0, dy) };
      paintSlide();
    }
  }
  function onEnd(event: TouchEvent) {
    const velocity = tracker.velocity();
    const finished = mode;
    if (event.touches.length > 0) {
      // One finger of a pinch lifted: carry on as a pan.
      const [a] = [event.touches[0]];
      if (a && finished === "pinch") {
        origin = { x: a.clientX, y: a.clientY };
        startView = view;
        mode = view.scale > 1.01 ? "pan" : "none";
      }
      return;
    }
    mode = "none";
    if (finished === "pinch" || finished === "pan") {
      const scale = Math.min(MAX_SCALE, Math.max(1, view.scale));
      animateView(scale <= 1.01 ? { scale: 1, x: 0, y: 0 } : clamp({ ...view, scale }, false));
      return;
    }
    if (finished === "slide-x" || finished === "slide-y") {
      settleSlide(velocity);
      return;
    }
    // A tap: two in quick succession zoom in or out where they land.
    const touch = event.changedTouches[0];
    if (moved || !touch || !on.zoomable()) return;
    const now = event.timeStamp;
    if (now - lastTap.t < DOUBLE_TAP_MS && Math.hypot(touch.clientX - lastTap.x, touch.clientY - lastTap.y) < 30) {
      event.preventDefault();
      lastTap = { t: 0, x: 0, y: 0 };
      haptic("selection");
      animateView(
        view.scale > 1.01
          ? { scale: 1, x: 0, y: 0 }
          : clamp(zoomAt(DOUBLE_TAP_SCALE, touch.clientX, touch.clientY), false),
      );
    } else lastTap = { t: now, x: touch.clientX, y: touch.clientY };
  }
  stage.addEventListener("touchstart", onStart, { passive: true });
  stage.addEventListener("touchmove", onMove, { passive: false });
  stage.addEventListener("touchend", onEnd, { passive: false });
  function onCancel() {
    mode = "none";
    settleSlide({ x: 0, y: 0 });
  }
  stage.addEventListener("touchcancel", onCancel);
  return {
    /** Buttons, keys and the wheel zoom around the centre of the stage. */
    zoomTo(scale: number, point?: { x: number; y: number }) {
      const box = stage.getBoundingClientRect();
      const next = Math.min(MAX_SCALE, Math.max(1, scale));
      animateView(
        next === 1
          ? { scale: 1, x: 0, y: 0 }
          : clamp(zoomAt(next, point?.x ?? box.left + box.width / 2, point?.y ?? box.top + box.height / 2), false),
      );
    },
    pan(dx: number, dy: number) {
      view = clamp({ ...view, x: view.x + dx, y: view.y + dy }, false);
      paintView();
    },
    scale: () => view.scale,
    reset() {
      stop();
      view = { scale: 1, x: 0, y: 0 };
      paintView();
    },
    detach() {
      stop();
      stage.removeEventListener("touchstart", onStart);
      stage.removeEventListener("touchmove", onMove);
      stage.removeEventListener("touchend", onEnd);
      stage.removeEventListener("touchcancel", onCancel);
    },
  };
}
export type ViewerGestures = ReturnType<typeof attachViewerGestures>;
