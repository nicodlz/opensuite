/** Damped spring used for every release animation of a gesture. */
export type SpringConfig = {
  stiffness: number;
  damping: number;
  mass: number;
  /** Distance and speed (px, px/s) under which the spring is at rest. */
  precision: number;
};
export type SpringState = { position: number; velocity: number };

export const springs = {
  /** Snaps back quickly, barely overshooting: rows, sheets, drawers. */
  snappy: { stiffness: 520, damping: 44, mass: 1, precision: 0.4 },
  /** Softer, for larger surfaces such as the preview. */
  gentle: { stiffness: 300, damping: 32, mass: 1, precision: 0.4 },
} satisfies Record<string, SpringConfig>;

const substep = 1 / 240;

/** Advances a spring towards `target` by `seconds` (semi-implicit Euler). */
export function stepSpring(
  state: SpringState,
  target: number,
  config: SpringConfig,
  seconds: number,
): SpringState {
  let { position, velocity } = state;
  let left = Math.max(0, seconds);
  while (left > 0) {
    const dt = Math.min(substep, left);
    const force =
      -config.stiffness * (position - target) - config.damping * velocity;
    velocity += (force / config.mass) * dt;
    position += velocity * dt;
    left -= dt;
  }
  return { position, velocity };
}

export function atRest(
  state: SpringState,
  target: number,
  config: SpringConfig,
) {
  return (
    Math.abs(state.position - target) < config.precision &&
    Math.abs(state.velocity) < config.precision * 10
  );
}

export function reducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Animates a value from `from` to `to` on animation frames, starting with
 * `velocity` (px/s) so a flick carries on naturally. Returns a cancel
 * function. With reduced motion, the value jumps to the end.
 */
export function animateSpring({
  from,
  to,
  velocity = 0,
  config = springs.snappy,
  onUpdate,
  onRest,
}: {
  from: number;
  to: number;
  velocity?: number;
  config?: SpringConfig;
  onUpdate: (value: number) => void;
  onRest?: () => void;
}): () => void {
  if (reducedMotion() || from === to) {
    onUpdate(to);
    onRest?.();
    return () => {};
  }
  let state: SpringState = { position: from, velocity };
  let last = performance.now();
  let frame = requestAnimationFrame(function tick(now) {
    // A frame skipped by a busy page does not turn into a jump.
    const seconds = Math.min(0.064, (now - last) / 1000);
    last = now;
    state = stepSpring(state, to, config, seconds);
    if (atRest(state, to, config)) {
      onUpdate(to);
      onRest?.();
      return;
    }
    onUpdate(state.position);
    frame = requestAnimationFrame(tick);
  });
  return () => cancelAnimationFrame(frame);
}

/** Resistance past an edge: the further, the harder to pull. */
export function rubberBand(distance: number, limit: number) {
  if (distance <= 0) return 0;
  return limit * (1 - 1 / ((distance * 0.55) / limit + 1));
}
