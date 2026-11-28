// Pure gesture math for the Drive viewer, kept apart from React so it can be
// tested and reasoned about on its own. Coordinates are in CSS pixels and
// relative to the centre of the stage; a transform is translate then scale.

export type Size = { width: number; height: number };
export type Transform = { x: number; y: number; scale: number };

export const MIN_SCALE = 1;
export const MAX_SCALE = 6;
export const DOUBLE_TAP_SCALE = 2.5;
export const identity: Transform = { x: 0, y: 0, scale: 1 };

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** How far the content may move from centre before an edge shows. */
export function panLimit(content: Size, stage: Size, scale: number): Size {
  return {
    width: Math.max(0, (content.width * scale - stage.width) / 2),
    height: Math.max(0, (content.height * scale - stage.height) / 2),
  };
}

/**
 * Past a limit, movement is damped like a rubber band: it keeps following the
 * finger but ever more slowly, so the edge is felt rather than hit.
 */
export function rubberBand(value: number, limit: number, dimension: number) {
  if (Math.abs(value) <= limit) return value;
  const over = Math.abs(value) - limit;
  const damped = (over * dimension * 0.55) / (dimension + over * 0.55);
  return Math.sign(value) * (limit + damped);
}

/** Keeps the content inside its bounds, either hard or with rubber band. */
export function boundTransform(
  next: Transform,
  content: Size,
  stage: Size,
  elastic = false,
): Transform {
  const limit = panLimit(content, stage, next.scale);
  if (elastic)
    return {
      scale: next.scale,
      x: rubberBand(next.x, limit.width, stage.width || 1),
      y: rubberBand(next.y, limit.height, stage.height || 1),
    };
  return {
    scale: next.scale,
    // `|| 0` folds -0 into 0 so a centred image reads as untouched.
    x: clamp(next.x, -limit.width, limit.width) || 0,
    y: clamp(next.y, -limit.height, limit.height) || 0,
  };
}

/**
 * Scales around a fixed point (a pinch midpoint, a tap or the cursor) so the
 * pixel under that point stays under it.
 */
export function zoomAt(
  current: Transform,
  scale: number,
  point: { x: number; y: number },
): Transform {
  const ratio = scale / current.scale;
  return {
    scale,
    x: point.x - (point.x - current.x) * ratio,
    y: point.y - (point.y - current.y) * ratio,
  };
}

/** A double tap zooms into the tapped point, or back out to fit. */
export function doubleTap(
  current: Transform,
  point: { x: number; y: number },
  content: Size,
  stage: Size,
): Transform {
  if (current.scale > 1.01) return identity;
  return boundTransform(
    zoomAt(current, DOUBLE_TAP_SCALE, point),
    content,
    stage,
  );
}

export type SwipeOutcome = "previous" | "next" | "dismiss" | "stay";

/**
 * Decides what a released drag means. A flick counts even when short; a slow
 * drag must cross a share of the screen.
 */
export function swipeOutcome(
  drag: { x: number; y: number },
  velocity: { x: number; y: number },
  stage: Size,
  options: { canPrevious: boolean; canNext: boolean; canDismiss: boolean },
): SwipeOutcome {
  const horizontal = Math.abs(drag.x) > Math.abs(drag.y);
  if (horizontal) {
    const far = Math.abs(drag.x) > stage.width * 0.28;
    const flick = Math.abs(velocity.x) > 0.45 && Math.abs(drag.x) > 24;
    if (!far && !flick) return "stay";
    // A flick against the drag direction cancels the move.
    if (flick && Math.sign(velocity.x) !== Math.sign(drag.x)) return "stay";
    if (drag.x < 0 && options.canNext) return "next";
    if (drag.x > 0 && options.canPrevious) return "previous";
    return "stay";
  }
  if (!options.canDismiss || drag.y <= 0) return "stay";
  const far = drag.y > stage.height * 0.2;
  const flick = velocity.y > 0.5 && drag.y > 32;
  return far || flick ? "dismiss" : "stay";
}

/** Background opacity while the file is pulled down to close. */
export function dismissFade(dragY: number, stageHeight: number) {
  if (dragY <= 0) return 1;
  return clamp(1 - dragY / (stageHeight * 0.6 || 1), 0.15, 1);
}

/** Damped edge drag when there is no file in that direction. */
export function edgeDrag(dx: number, allowed: boolean, width: number) {
  return allowed ? dx : rubberBand(dx, 0, width || 1) * 0.6;
}

/** The distance between two pointers, for pinch. */
export function distance(
  a: { x: number; y: number },
  b: { x: number; y: number },
) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
