import * as React from "react";
import { driveTransport } from "./client.ts";
import type { DriveEntry } from "./model.ts";
import { Spinner } from "./viewer-views.tsx";
import {
  boundTransform,
  clamp,
  dismissFade,
  distance,
  doubleTap,
  edgeDrag,
  identity,
  MAX_SCALE,
  MIN_SCALE,
  swipeOutcome,
  zoomAt,
  type Size,
  type Transform,
} from "./viewer-gestures.ts";

const SETTLE_MS = 320;
const TAP_MS = 280;
type Point = { x: number; y: number };
type Gesture =
  | { mode: "idle" }
  | { mode: "pending"; start: Point; at: number }
  | { mode: "swipe"; start: Point; axis: "x" | "y" }
  | { mode: "pan"; start: Point; from: Transform }
  | { mode: "pinch"; distance: number; mid: Point; from: Transform };

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * All pointer handling of the viewer stage: pinch and wheel zoom, panning
 * inside bounds, double tap, sideways swipes between files and the pull
 * down to close. Released gestures settle with a spring-like transition.
 */
export function useStageGestures(options: {
  entryId: string;
  zoomable: boolean;
  dismissable: boolean;
  canPrevious: boolean;
  canNext: boolean;
  onStep: (delta: number) => void;
  onDismiss: () => void;
  onTap: () => void;
}) {
  const stageRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLImageElement>(null);
  const [zoom, setZoom] = React.useState<{ id: string; t: Transform }>();
  const [drag, setDrag] = React.useState<Point>({ x: 0, y: 0 });
  const [settling, setSettling] = React.useState(false);
  const pointers = React.useRef(new Map<number, Point>());
  const gesture = React.useRef<Gesture>({ mode: "idle" });
  const samples = React.useRef<{ p: Point; t: number }[]>([]);
  const lastTap = React.useRef<{ p: Point; t: number } | null>(null);
  const tapTimer = React.useRef<number | undefined>(undefined);
  const latest = React.useRef(options);
  const transform = zoom?.id === options.entryId ? zoom.t : identity;
  const transformRef = React.useRef(transform);
  React.useLayoutEffect(() => {
    latest.current = options;
    transformRef.current = transform;
  });
  const [stageHeight, setStageHeight] = React.useState(
    () => window.innerHeight,
  );
  React.useEffect(() => {
    const element = stageRef.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([seen]) => {
      if (seen) setStageHeight(seen.contentRect.height);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  React.useEffect(() => () => window.clearTimeout(tapTimer.current), []);

  const sizes = (): { stage: Size; content: Size } => {
    const stage = stageRef.current;
    const image = contentRef.current;
    return {
      stage: {
        width: stage?.clientWidth ?? 0,
        height: stage?.clientHeight ?? 0,
      },
      content: {
        width: image?.offsetWidth ?? 0,
        height: image?.offsetHeight ?? 0,
      },
    };
  };
  // Pointer positions relative to the centre of the stage.
  const local = (event: { clientX: number; clientY: number }): Point => {
    const box = stageRef.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return {
      x: event.clientX - box.left - box.width / 2,
      y: event.clientY - box.top - box.height / 2,
    };
  };
  const setTransform = (t: Transform, settle: boolean) => {
    setSettling(settle && !reducedMotion());
    setZoom({ id: latest.current.entryId, t });
  };
  const settleTransform = (t: Transform) => {
    const { stage, content } = sizes();
    const scale = clamp(t.scale, MIN_SCALE, MAX_SCALE);
    const scaled = scale === t.scale ? t : zoomAt(t, scale, { x: 0, y: 0 });
    setTransform(boundTransform(scaled, content, stage), true);
  };
  const velocity = (): Point => {
    const list = samples.current;
    const first = list[0];
    const last = list.at(-1);
    if (!first || !last || last.t === first.t) return { x: 0, y: 0 };
    const dt = last.t - first.t;
    return { x: (last.p.x - first.p.x) / dt, y: (last.p.y - first.p.y) / dt };
  };
  const finishSwipe = () => {
    const { stage } = sizes();
    const o = latest.current;
    const outcome = swipeOutcome(drag, velocity(), stage, {
      canPrevious: o.canPrevious,
      canNext: o.canNext,
      canDismiss: o.dismissable,
    });
    const motion = !reducedMotion();
    setSettling(motion);
    const delay = motion ? SETTLE_MS : 0;
    if (outcome === "next" || outcome === "previous") {
      const delta = outcome === "next" ? 1 : -1;
      setDrag({ x: -delta * (stage.width + 24), y: 0 });
      window.setTimeout(() => {
        setSettling(false);
        setDrag({ x: 0, y: 0 });
        latest.current.onStep(delta);
      }, delay);
    } else if (outcome === "dismiss") {
      setDrag({ x: 0, y: stage.height });
      window.setTimeout(() => latest.current.onDismiss(), motion ? 200 : 0);
    } else setDrag({ x: 0, y: 0 });
  };
  const tap = (point: Point, now: number) => {
    const previous = lastTap.current;
    if (
      previous &&
      now - previous.t < TAP_MS &&
      distance(previous.p, point) < 32 &&
      latest.current.zoomable
    ) {
      window.clearTimeout(tapTimer.current);
      lastTap.current = null;
      const { stage, content } = sizes();
      setTransform(
        doubleTap(transformRef.current, point, content, stage),
        true,
      );
      return;
    }
    lastTap.current = { p: point, t: now };
    window.clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(() => latest.current.onTap(), TAP_MS);
  };

  const handlers = {
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      if (
        event.target instanceof Element &&
        event.target.closest("button, a, video, audio, input")
      )
        return;
      const point = local(event);
      pointers.current.set(event.pointerId, point);
      event.currentTarget.setPointerCapture(event.pointerId);
      setSettling(false);
      samples.current = [{ p: point, t: event.timeStamp }];
      if (pointers.current.size === 2 && latest.current.zoomable) {
        const [a = point, b = point] = [...pointers.current.values()];
        gesture.current = {
          mode: "pinch",
          distance: distance(a, b) || 1,
          mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          from: transformRef.current,
        };
        setDrag({ x: 0, y: 0 });
      } else if (pointers.current.size === 1)
        gesture.current = {
          mode: "pending",
          start: point,
          at: event.timeStamp,
        };
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!pointers.current.has(event.pointerId)) return;
      const point = local(event);
      pointers.current.set(event.pointerId, point);
      samples.current = [
        ...samples.current,
        { p: point, t: event.timeStamp },
      ].filter((s) => event.timeStamp - s.t < 100);
      const g = gesture.current;
      const { stage, content } = sizes();
      if (g.mode === "pinch") {
        const [a, b] = [...pointers.current.values()];
        if (!a || !b) return;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const scale = clamp(
          (g.from.scale * distance(a, b)) / g.distance,
          MIN_SCALE * 0.7,
          MAX_SCALE * 1.3,
        );
        const zoomed = zoomAt(g.from, scale, g.mid);
        setTransform(
          {
            scale,
            x: zoomed.x + mid.x - g.mid.x,
            y: zoomed.y + mid.y - g.mid.y,
          },
          false,
        );
        return;
      }
      if (g.mode === "pending") {
        const dx = point.x - g.start.x;
        const dy = point.y - g.start.y;
        if (Math.hypot(dx, dy) < 8) return;
        if (transformRef.current.scale > 1.01)
          gesture.current = {
            mode: "pan",
            start: g.start,
            from: transformRef.current,
          };
        else
          gesture.current = {
            mode: "swipe",
            start: g.start,
            axis: Math.abs(dx) > Math.abs(dy) ? "x" : "y",
          };
        return;
      }
      if (g.mode === "pan") {
        setTransform(
          boundTransform(
            {
              scale: g.from.scale,
              x: g.from.x + point.x - g.start.x,
              y: g.from.y + point.y - g.start.y,
            },
            content,
            stage,
            true,
          ),
          false,
        );
      } else if (g.mode === "swipe") {
        const o = latest.current;
        const dx = point.x - g.start.x;
        const dy = point.y - g.start.y;
        if (g.axis === "x")
          setDrag({
            x: edgeDrag(dx, dx < 0 ? o.canNext : o.canPrevious, stage.width),
            y: 0,
          });
        else if (o.dismissable) setDrag({ x: 0, y: Math.max(dy, dy * 0.2) });
      }
    },
    onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!pointers.current.delete(event.pointerId)) return;
      const g = gesture.current;
      if (g.mode === "pinch") {
        if (pointers.current.size === 0) {
          gesture.current = { mode: "idle" };
          settleTransform(transformRef.current);
        } else {
          // One finger stays: continue as a pan from where it is.
          const [rest = { x: 0, y: 0 }] = [...pointers.current.values()];
          gesture.current = {
            mode: "pan",
            start: rest,
            from: transformRef.current,
          };
        }
        return;
      }
      if (pointers.current.size > 0) return;
      gesture.current = { mode: "idle" };
      if (g.mode === "pending") tap(local(event), event.timeStamp);
      else if (g.mode === "pan") settleTransform(transformRef.current);
      else if (g.mode === "swipe") finishSwipe();
    },
    onPointerCancel: (event: React.PointerEvent<HTMLDivElement>) => {
      pointers.current.delete(event.pointerId);
      if (pointers.current.size > 0) return;
      gesture.current = { mode: "idle" };
      setSettling(!reducedMotion());
      setDrag({ x: 0, y: 0 });
      settleTransform(transformRef.current);
    },
    onWheel: (event: React.WheelEvent<HTMLDivElement>) => {
      if (!latest.current.zoomable) return;
      const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002));
      const { stage, content } = sizes();
      const t = transformRef.current;
      const scale = clamp(t.scale * factor, MIN_SCALE, MAX_SCALE);
      setTransform(
        boundTransform(zoomAt(t, scale, local(event)), content, stage),
        false,
      );
    },
  };

  const stage = { height: stageHeight };
  const trackStyle: React.CSSProperties = {
    transform: `translate3d(${drag.x}px, ${drag.y}px, 0) scale(${
      drag.y > 0 ? 1 - Math.min(0.25, drag.y / (stage.height * 3 || 1)) : 1
    })`,
    transition: settling ? `transform ${SETTLE_MS}ms var(--dv-spring)` : "none",
  };
  return {
    stageRef,
    contentRef,
    handlers,
    trackStyle,
    transform,
    settling,
    fade: dismissFade(drag.y, stage.height),
    zoomBy: (factor: number) =>
      settleTransform(
        zoomAt(
          transformRef.current,
          clamp(transformRef.current.scale * factor, MIN_SCALE, MAX_SCALE),
          { x: 0, y: 0 },
        ),
      ),
    reset: () => setTransform(identity, true),
  };
}

export function ImageView({
  entry,
  transform,
  imageRef,
  settling,
}: {
  entry: DriveEntry;
  transform: Transform | undefined;
  imageRef: React.Ref<HTMLImageElement> | undefined;
  settling: boolean;
}) {
  const [state, setState] = React.useState<"loading" | "ready" | "failed">(
    "loading",
  );
  if (state === "failed")
    return <p className="dv-message">Impossible de charger cette image.</p>;
  const t = transform ?? identity;
  return (
    <>
      {state === "loading" && <Spinner />}
      <img
        ref={imageRef}
        className="dv-image"
        src={driveTransport.preview(entry.id)}
        alt={entry.name}
        draggable={false}
        decoding="async"
        data-zoomed={t.scale > 1.01 ? "" : undefined}
        style={{
          transform: `translate3d(${t.x}px, ${t.y}px, 0) scale(${t.scale})`,
          transition: settling ? "transform 320ms var(--dv-spring)" : "none",
          opacity: state === "loading" ? 0 : 1,
        }}
        onLoad={() => setState("ready")}
        onError={() => setState("failed")}
      />
    </>
  );
}
