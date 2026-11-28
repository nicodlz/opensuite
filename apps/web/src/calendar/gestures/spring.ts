/**
 * Spring animation for gestures: a value released with a velocity settles on
 * its target like a physical spring, so a flick keeps its momentum. Runs on
 * animation frames and writes through `onUpdate` (transforms only).
 */
export type Spring = {
  stiffness: number;
  damping: number;
  mass: number;
};

/** Quick and barely bouncing, close to the platform page transitions. */
export const snappy: Spring = { stiffness: 420, damping: 40, mass: 1 };
/** Softer, for sheets and drawers. */
export const gentle: Spring = { stiffness: 300, damping: 34, mass: 1 };

export function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Animates from `from` to `to` starting at `velocity` (units per
 * millisecond). Returns a function that stops the animation where it is.
 */
export function animateSpring({
  from,
  to,
  velocity = 0,
  spring = snappy,
  onUpdate,
  onDone,
}: {
  from: number;
  to: number;
  velocity?: number;
  spring?: Spring;
  onUpdate: (value: number) => void;
  onDone: () => void;
}): () => void {
  if (prefersReducedMotion() || from === to) {
    onUpdate(to);
    onDone();
    return () => undefined;
  }
  let position = from;
  // Integrate in seconds; gestures report pixels per millisecond.
  let speed = velocity * 1000;
  let last = performance.now();
  let frame = requestAnimationFrame(step);
  function step(now: number) {
    // Long frames (a busy main thread) are split to stay stable.
    let elapsed = Math.min(0.064, (now - last) / 1000);
    last = now;
    while (elapsed > 0) {
      const dt = Math.min(elapsed, 0.008);
      const force =
        -spring.stiffness * (position - to) - spring.damping * speed;
      speed += (force / spring.mass) * dt;
      position += speed * dt;
      elapsed -= dt;
    }
    if (Math.abs(position - to) < 0.5 && Math.abs(speed) < 20) {
      onUpdate(to);
      onDone();
      return;
    }
    onUpdate(position);
    frame = requestAnimationFrame(step);
  }
  return () => cancelAnimationFrame(frame);
}

/** Velocity tracker over the last 100 ms of samples, in units per ms. */
export function velocityTracker() {
  const samples: { value: number; time: number }[] = [];
  return {
    add(value: number, time = performance.now()) {
      samples.push({ value, time });
      while (samples.length > 2 && time - (samples[0]?.time ?? time) > 100)
        samples.shift();
    },
    velocity() {
      const first = samples[0];
      const last = samples.at(-1);
      if (!first || !last || last.time - first.time < 8) return 0;
      return (last.value - first.value) / (last.time - first.time);
    },
  };
}
