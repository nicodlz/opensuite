/**
 * Spring physics for gestures, shared by Mail, Drive and the sheets.
 * Positions are in pixels, velocities in pixels per millisecond, as measured
 * by `drag.ts`. Trackers that report pixels per second (`touch.ts`) divide by
 * 1000 before handing a velocity to `animateSpring`.
 */
export type SpringConfig = { stiffness: number; damping: number };
export type SpringState = { position: number; velocity: number };

/** Lively but without visible oscillation, close to iOS and Material. */
export const snappy: SpringConfig = { stiffness: 520, damping: 42 };
/** Slower settle for larger surfaces such as sheets, the reader and previews. */
export const gentle: SpringConfig = { stiffness: 320, damping: 34 };
export const springs = { snappy, gentle } satisfies Record<string, SpringConfig>;

const restDistance = 0.5;
const restVelocity = 0.02;

/** Advances a unit-mass spring by `dt` milliseconds (semi-implicit Euler). */
export function stepSpring(
  state: SpringState,
  target: number,
  config: SpringConfig,
  dt: number,
): SpringState {
  // Integrate in small steps so a dropped frame cannot destabilise it.
  let { position, velocity } = state;
  let remaining = Math.min(Math.max(0, dt), 64);
  while (remaining > 0) {
    const step = Math.min(remaining, 4) / 1000;
    const perSecond = velocity * 1000;
    const force =
      -config.stiffness * (position - target) - config.damping * perSecond;
    const next = perSecond + force * step;
    position += next * step;
    velocity = next / 1000;
    remaining -= step * 1000;
  }
  return { position, velocity };
}

export const atRest = (state: SpringState, target: number) =>
  Math.abs(state.position - target) < restDistance &&
  Math.abs(state.velocity) < restVelocity;

export function reducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Animates from `from` to `to` with the gesture's release `velocity` (px/ms),
 * calling `onUpdate` every frame and `onRest` once settled. Returns a cancel
 * function. With reduced motion, it jumps to the end.
 */
export function animateSpring({
  from,
  to,
  velocity = 0,
  config = snappy,
  onUpdate,
  onRest,
}: {
  from: number;
  to: number;
  velocity?: number;
  config?: SpringConfig;
  onUpdate: (value: number) => void;
  onRest?: (() => void) | undefined;
}): () => void {
  if (reducedMotion() || (from === to && velocity === 0)) {
    onUpdate(to);
    onRest?.();
    return () => {
      // Nothing is running.
    };
  }
  let state: SpringState = { position: from, velocity };
  let last = performance.now();
  let frame = requestAnimationFrame(function tick(now) {
    state = stepSpring(state, to, config, now - last);
    last = now;
    if (atRest(state, to)) {
      onUpdate(to);
      onRest?.();
      return;
    }
    onUpdate(state.position);
    frame = requestAnimationFrame(tick);
  });
  return () => cancelAnimationFrame(frame);
}

/**
 * Rubber-band resistance past a limit, like an overscrolled list: the
 * distance is followed up to `limit`, then compressed.
 */
export function rubberBand(distance: number, limit: number) {
  const sign = Math.sign(distance);
  const size = Math.abs(distance);
  if (size <= limit) return distance;
  const over = size - limit;
  return sign * (limit + over / (1 + over / (limit * 0.55)));
}

/**
 * Resistance for a pull past an edge: returns how far the surface moves for
 * an `over` distance, never more than `max`. Zero or negative gives zero.
 */
export function edgeResistance(over: number, max: number) {
  if (over <= 0) return 0;
  return max * (1 - 1 / ((over * 0.55) / max + 1));
}
