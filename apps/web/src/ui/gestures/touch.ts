/**
 * One-finger touch gestures that coexist with native scrolling. A gesture
 * watches the first moves and either claims the touch (the page stops
 * scrolling and the gesture follows the finger) or releases it to the
 * browser. Touch events are used rather than pointer events because only a
 * cancelable `touchmove` can stop a scroll that has not started yet.
 */
export type Sample = { x: number; y: number; t: number };
export type Decision = "claim" | "release" | "wait";
export type Velocity = { x: number; y: number };

export type TouchGesture = {
  /** Return false to ignore this touch. */
  start?: (point: Sample, event: TouchEvent) => boolean;
  /** Called on moves until it claims or releases the touch. */
  decide: (dx: number, dy: number, event: TouchEvent) => Decision;
  move: (dx: number, dy: number, event: TouchEvent) => void;
  /** Velocities in px/s. */
  end: (dx: number, dy: number, velocity: Velocity) => void;
  cancel?: () => void;
};

/** Finger speed over the last 100 ms. */
export class VelocityTracker {
  #samples: Sample[] = [];
  add(sample: Sample) {
    this.#samples.push(sample);
    const since = sample.t - 100;
    while (this.#samples.length > 2 && (this.#samples[0]?.t ?? 0) < since)
      this.#samples.shift();
  }
  velocity(): Velocity {
    const first = this.#samples[0];
    const last = this.#samples.at(-1);
    if (!first || !last || last.t === first.t) return { x: 0, y: 0 };
    const seconds = (last.t - first.t) / 1000;
    return { x: (last.x - first.x) / seconds, y: (last.y - first.y) / seconds };
  }
}

/** Movement in px before a gesture may decide what the finger is doing. */
export const SLOP = 8;

/** Horizontal intent: clearly more sideways than vertical. */
export const horizontal = (dx: number, dy: number) =>
  Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy) * 1.2;
/** Vertical intent. */
export const vertical = (dx: number, dy: number) =>
  Math.abs(dy) > SLOP && Math.abs(dy) > Math.abs(dx) * 1.2;

const sample = (touch: Touch, event: TouchEvent): Sample => ({
  x: touch.clientX,
  y: touch.clientY,
  t: event.timeStamp,
});
const stopClick = (event: Event) => {
  event.preventDefault();
  event.stopPropagation();
};

export function attachTouchGesture(
  target: HTMLElement | Document,
  gesture: TouchGesture,
): () => void {
  let origin: Sample | null = null;
  let state: "idle" | "deciding" | "claimed" = "idle";
  let tracker = new VelocityTracker();
  const reset = () => {
    origin = null;
    state = "idle";
  };
  function onStart(event: Event) {
    if (!(event instanceof TouchEvent)) return;
    if (event.touches.length !== 1) {
      if (state === "claimed") gesture.cancel?.();
      reset();
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;
    const point = sample(touch, event);
    if (gesture.start && !gesture.start(point, event)) return;
    origin = point;
    tracker = new VelocityTracker();
    tracker.add(point);
    state = "deciding";
  }
  function onMove(event: Event) {
    if (!(event instanceof TouchEvent) || !origin || state === "idle") return;
    const touch = event.touches[0];
    if (!touch) return;
    const point = sample(touch, event);
    tracker.add(point);
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    if (state === "deciding") {
      const decision = gesture.decide(dx, dy, event);
      if (decision === "release") return reset();
      if (decision === "wait") return undefined;
      state = "claimed";
    }
    if (event.cancelable) event.preventDefault();
    gesture.move(dx, dy, event);
    return undefined;
  }
  function onEnd(event: Event) {
    if (!(event instanceof TouchEvent) || !origin) return;
    if (state === "claimed") {
      const touch = event.changedTouches[0];
      const point = touch ? sample(touch, event) : origin;
      tracker.add(point);
      gesture.end(point.x - origin.x, point.y - origin.y, tracker.velocity());
    }
    reset();
  }
  function onCancel() {
    if (state === "claimed") gesture.cancel?.();
    reset();
  }
  const options = { passive: false } as const;
  target.addEventListener("touchstart", onStart, { passive: true });
  target.addEventListener("touchmove", onMove, options);
  target.addEventListener("touchend", onEnd);
  target.addEventListener("touchcancel", onCancel);
  return () => {
    target.removeEventListener("touchstart", onStart);
    target.removeEventListener("touchmove", onMove);
    target.removeEventListener("touchend", onEnd);
    target.removeEventListener("touchcancel", onCancel);
  };
}

/** Swallows the click a touch gesture would otherwise produce. */
export function suppressNextClick() {
  const release = () => {
    document.removeEventListener("click", stopClick, true);
    document.removeEventListener("pointerdown", release, true);
  };
  document.addEventListener("click", stopClick, { capture: true, once: true });
  // A gesture that ends off any element produces no click, so the next
  // touch is a new gesture whose click must go through (a quick tap on
  // "Désélectionner" after a long press was swallowed before).
  document.addEventListener("pointerdown", release, { capture: true, once: true });
  setTimeout(release, 800);
}
