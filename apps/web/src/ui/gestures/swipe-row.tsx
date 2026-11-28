import * as React from "react";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { haptic } from "../../shell/native.ts";
import { Glyph, type GlyphName } from "../glyphs.tsx";
import { animateSpring } from "./spring.ts";
import { attachTouchGesture, horizontal, suppressNextClick } from "./touch.ts";

const noop = () => {};

export type SwipeAction = {
  label: string;
  icon: GlyphName;
  danger?: boolean;
  onCommit: () => void;
};

/**
 * A list row that reveals an action when swiped sideways on a touch screen:
 * `start` when dragged to the right, `end` to the left. Past a third of the
 * row, or with a flick, the action runs; otherwise the row springs back.
 * Every action stays available from the row's menu for other inputs.
 */
export function SwipeRow({
  start,
  end,
  disabled = false,
  className = "",
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  start?: SwipeAction | undefined;
  end?: SwipeAction | undefined;
  disabled?: boolean;
  children: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<"start" | "end" | null>(null);
  const commit = useEffectEvent((which: "start" | "end") => {
    (which === "start" ? start : end)?.onCommit();
  });
  const available = useEffectEvent((which: "start" | "end") =>
    Boolean(which === "start" ? start : end),
  );
  useEffect(() => {
    const element = row.current;
    if (!element || disabled) return undefined;
    let cancel: () => void = noop;
    let width = 1;
    let armed = false;
    const paint = (offset: number) => {
      const node = content.current;
      if (node) node.style.transform = offset ? `translateX(${offset}px)` : "";
    };
    const back = (from: number, velocity = 0) => {
      cancel();
      cancel = animateSpring({
        from,
        to: 0,
        velocity,
        onUpdate: paint,
        onRest: () => setSide(null),
      });
    };
    let offset = 0;
    const detach = attachTouchGesture(element, {
      start: () => {
        width = element.offsetWidth || 1;
        return true;
      },
      decide: (dx, dy) => {
        if (!horizontal(dx, dy)) return Math.abs(dy) > 8 ? "release" : "wait";
        return available(dx > 0 ? "start" : "end") ? "claim" : "release";
      },
      move: (dx) => {
        cancel();
        const which = dx > 0 ? "start" : "end";
        offset = available(which) ? dx : dx * 0.15;
        setSide(which);
        const past = Math.abs(offset) > width / 3;
        if (past !== armed) haptic("selection");
        armed = past;
        element.classList.toggle("is-armed", past);
        paint(offset);
      },
      end: (dx, _dy, velocity) => {
        suppressNextClick();
        const which = dx > 0 ? "start" : "end";
        const flick = Math.abs(velocity.x) > 900 && Math.sign(velocity.x) === Math.sign(dx);
        const go = available(which) && (Math.abs(offset) > width / 3 || flick);
        element.classList.remove("is-armed");
        armed = false;
        if (!go) return back(offset, velocity.x);
        haptic("medium");
        cancel = animateSpring({
          from: offset,
          to: Math.sign(dx) * width,
          velocity: velocity.x,
          onUpdate: paint,
          onRest: () => {
            commit(which);
            // The row usually leaves the list; if it stays, it comes back.
            setTimeout(() => back(Math.sign(dx) * width), 250);
          },
        });
        return undefined;
      },
      cancel: () => back(offset),
    });
    return () => {
      detach();
      cancel();
    };
  }, [disabled]);
  const action = side === "start" ? start : side === "end" ? end : undefined;
  return (
    <div ref={row} className={`swipe-row ${className}`} {...props}>
      <div
        className={`swipe-row-actions${action?.danger ? " is-danger" : ""}`}
        style={{
          visibility: action ? "visible" : "hidden",
          justifyContent: side === "end" ? "flex-end" : "flex-start",
        }}
        aria-hidden="true"
      >
        {action && (
          <span>
            <Glyph name={action.icon} />
            {action.label}
          </span>
        )}
      </div>
      <div ref={content} className="swipe-row-content">
        {children}
      </div>
    </div>
  );
}
