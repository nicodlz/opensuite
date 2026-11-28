import { describe, expect, it } from "vitest";
import {
  boundTransform,
  dismissFade,
  doubleTap,
  identity,
  panLimit,
  rubberBand,
  swipeOutcome,
  zoomAt,
} from "../src/drive/viewer-gestures.ts";

const stage = { width: 400, height: 800 };
const content = { width: 400, height: 300 };
const all = { canPrevious: true, canNext: true, canDismiss: true };

describe("viewer gestures", () => {
  it("allows panning only where the zoomed content overflows", () => {
    expect(panLimit(content, stage, 1)).toEqual({ width: 0, height: 0 });
    expect(panLimit(content, stage, 2)).toEqual({ width: 200, height: 0 });
    expect(panLimit(content, stage, 4)).toEqual({ width: 600, height: 200 });
  });

  it("clamps panning to the content edges", () => {
    expect(
      boundTransform({ x: 900, y: -50, scale: 2 }, content, stage),
    ).toEqual({ x: 200, y: 0, scale: 2 });
  });

  it("damps movement past an edge without stopping it", () => {
    expect(rubberBand(50, 100, 400)).toBe(50);
    const pulled = rubberBand(300, 100, 400);
    expect(pulled).toBeGreaterThan(100);
    expect(pulled).toBeLessThan(300);
    expect(rubberBand(-300, 100, 400)).toBe(-pulled);
  });

  it("keeps the pinch point fixed while zooming", () => {
    const point = { x: 100, y: 50 };
    const zoomed = zoomAt(identity, 2, point);
    // The content pixel under the point before is still under it after.
    const before = (point.x - identity.x) / identity.scale;
    const after = (point.x - zoomed.x) / zoomed.scale;
    expect(after).toBeCloseTo(before);
    expect(zoomed).toEqual({ x: -100, y: -50, scale: 2 });
  });

  it("double tap zooms in, then back to fit", () => {
    const zoomed = doubleTap(identity, { x: 0, y: 0 }, content, stage);
    expect(zoomed.scale).toBe(2.5);
    expect(doubleTap(zoomed, { x: 0, y: 0 }, content, stage)).toEqual(
      identity,
    );
  });

  it("reads swipes as next, previous, dismiss or nothing", () => {
    const still = { x: 0, y: 0 };
    expect(swipeOutcome({ x: -200, y: 10 }, still, stage, all)).toBe("next");
    expect(swipeOutcome({ x: 200, y: 10 }, still, stage, all)).toBe(
      "previous",
    );
    expect(swipeOutcome({ x: -40, y: 0 }, still, stage, all)).toBe("stay");
    expect(swipeOutcome({ x: -40, y: 0 }, { x: -1, y: 0 }, stage, all)).toBe(
      "next",
    );
    // A flick back against the drag cancels it.
    expect(swipeOutcome({ x: -200, y: 0 }, { x: 1, y: 0 }, stage, all)).toBe(
      "stay",
    );
    expect(
      swipeOutcome({ x: -200, y: 0 }, still, stage, { ...all, canNext: false }),
    ).toBe("stay");
    expect(swipeOutcome({ x: 0, y: 200 }, still, stage, all)).toBe("dismiss");
    expect(swipeOutcome({ x: 0, y: -200 }, still, stage, all)).toBe("stay");
  });

  it("fades the background as the file is pulled down", () => {
    expect(dismissFade(0, 800)).toBe(1);
    expect(dismissFade(240, 800)).toBeCloseTo(0.5);
    expect(dismissFade(5000, 800)).toBe(0.15);
  });
});
