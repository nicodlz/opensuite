/**
 * Touch drags on one axis, with pointer events. The element should allow the
 * other axis to the browser (`touch-action: pan-y` for a horizontal drag) so
 * scrolling keeps working; a drag that starts along the other axis is left
 * to the browser.
 */
export type DragSample = {
  /** Distance from the start along the drag axis, in CSS pixels. */
  delta: number;
  /** Velocity along the drag axis, in pixels per millisecond. */
  velocity: number;
  /** Where the pointer went down, in viewport coordinates. */
  startX: number;
  startY: number;
};
export type DragHandlers = {
  axis: "x" | "y";
  /** Decides on pointer down whether this drag may start here. */
  accept?: (event: PointerEvent) => boolean;
  /** The drag is claimed: movement passed the slop along the axis. */
  onStart?: (sample: DragSample) => void;
  onMove: (sample: DragSample) => void;
  onEnd: (sample: DragSample) => void;
  /** The browser or another gesture took the pointer. */
  onCancel?: () => void;
  /** Mouse drags are ignored unless this is set. */
  mouse?: boolean;
};

/** Movement before a drag is claimed or given up. */
const dragSlop = 10;

/** Velocity from the last samples, ignoring those older than 100 ms. */
export function releaseVelocity(samples: { t: number; v: number }[]) {
  const last = samples.at(-1);
  if (!last) return 0;
  const first = samples.find((sample) => last.t - sample.t <= 100);
  if (!first || last.t === first.t) return 0;
  return (last.v - first.v) / (last.t - first.t);
}

function swallow(click: Event) {
  click.stopPropagation();
  click.preventDefault();
}
/** Cancels the next click, if it comes within `within` milliseconds. */
export function swallowNextClick(within: number) {
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, true), within);
}
/** Does nothing; the initial value of cancel functions. */
export function noop() {
  // Nothing to cancel yet.
}

/** Starts listening on `target`; returns a function that stops. */
export function trackDrag(
  target: HTMLElement | Document,
  handlers: DragHandlers,
) {
  let active: {
    id: number;
    x: number;
    y: number;
    claimed: boolean;
    samples: { t: number; v: number }[];
  } | null = null;
  const along = (event: PointerEvent) =>
    handlers.axis === "x" ? event.clientX : event.clientY;
  const sample = (event: PointerEvent): DragSample => {
    const start = handlers.axis === "x" ? (active?.x ?? 0) : (active?.y ?? 0);
    return {
      delta: along(event) - start,
      velocity: releaseVelocity(active?.samples ?? []),
      startX: active?.x ?? 0,
      startY: active?.y ?? 0,
    };
  };
  function down(event: Event) {
    if (!(event instanceof PointerEvent) || active || !event.isPrimary) return;
    if (event.pointerType === "mouse" && !handlers.mouse) return;
    if (event.button > 0) return;
    if (handlers.accept && !handlers.accept(event)) return;
    active = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      claimed: false,
      samples: [{ t: event.timeStamp, v: along(event) }],
    };
  }
  function move(event: Event) {
    if (!(event instanceof PointerEvent) || event.pointerId !== active?.id)
      return;
    const dx = event.clientX - active.x;
    const dy = event.clientY - active.y;
    if (!active.claimed) {
      const main = handlers.axis === "x" ? dx : dy;
      const cross = handlers.axis === "x" ? dy : dx;
      if (Math.abs(cross) > dragSlop && Math.abs(cross) > Math.abs(main)) {
        active = null;
        return;
      }
      if (Math.abs(main) < dragSlop) return;
      active.claimed = true;
      // Later moves keep coming here even outside the element.
      if (
        event.target instanceof Element &&
        "setPointerCapture" in event.target
      )
        try {
          event.target.setPointerCapture(event.pointerId);
        } catch {
          // The pointer may already be gone.
        }
      handlers.onStart?.(sample(event));
    }
    active.samples.push({ t: event.timeStamp, v: along(event) });
    if (active.samples.length > 8) active.samples.shift();
    handlers.onMove(sample(event));
  }
  function up(event: Event) {
    if (!(event instanceof PointerEvent) || event.pointerId !== active?.id)
      return;
    const claimed = active.claimed;
    const result = sample(event);
    active = null;
    if (claimed) {
      handlers.onEnd(result);
      // The click that follows a drag must not also open what was dragged.
      swallowNextClick(0);
    }
  }
  function cancel(event: Event) {
    if (!(event instanceof PointerEvent) || event.pointerId !== active?.id)
      return;
    const claimed = active.claimed;
    active = null;
    if (claimed) handlers.onCancel?.();
  }
  target.addEventListener("pointerdown", down);
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up);
  target.addEventListener("pointercancel", cancel);
  return () => {
    target.removeEventListener("pointerdown", down);
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", up);
    target.removeEventListener("pointercancel", cancel);
  };
}
