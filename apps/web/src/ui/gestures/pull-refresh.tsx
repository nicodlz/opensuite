import * as React from "react";
import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import { haptic } from "../../shell/native.ts";
import { animateSpring, rubberBand } from "./spring.ts";
import { attachTouchGesture, horizontal } from "./touch.ts";

const noop = () => {};

const TRIGGER = 72;
const LIMIT = 128;
const REST = 18;

/**
 * Pull down at the top of `scroller` to refresh, as in native apps. The
 * indicator follows the finger; past the threshold it spins until
 * `onRefresh` settles, then springs away.
 */
export function usePullToRefresh(
  scroller: RefObject<HTMLElement | null>,
  onRefresh: () => Promise<unknown>,
  enabled = true,
) {
  const indicator = useRef<HTMLDivElement>(null);
  const refresh = useEffectEvent(onRefresh);
  useEffect(() => {
    const element = scroller.current;
    if (!element || !enabled) return undefined;
    let cancel: () => void = noop;
    let busy = false;
    let pulled = 0;
    const paint = (offset: number, spin = false) => {
      const node = indicator.current;
      if (!node) return;
      const progress = Math.min(1, offset / TRIGGER);
      node.style.opacity = String(Math.min(1, progress * 1.4));
      node.style.transform = `translateY(${offset - 48}px) rotate(${spin ? 0 : offset * 3}deg)`;
      node.classList.toggle("is-refreshing", spin);
    };
    const settle = (from: number, velocity = 0) => {
      cancel();
      cancel = animateSpring({
        from,
        to: 0,
        velocity,
        onUpdate: (value) => paint(value),
      });
    };
    const detach = attachTouchGesture(element, {
      start: () => !busy && element.scrollTop <= 0,
      decide: (dx, dy) => {
        if (horizontal(dx, dy) || dy < -2) return "release";
        return dy > 6 ? "claim" : "wait";
      },
      move: (_dx, dy) => {
        cancel();
        const next = rubberBand(Math.max(0, dy), LIMIT);
        if (pulled < TRIGGER && next >= TRIGGER) haptic("selection");
        pulled = next;
        paint(next);
      },
      end: (_dx, _dy, velocity) => {
        const from = pulled;
        pulled = 0;
        if (from < TRIGGER) return settle(from, velocity.y);
        busy = true;
        haptic("light");
        cancel = animateSpring({
          from,
          to: REST + 30,
          onUpdate: (value) => paint(value, true),
        });
        void refresh()
          .catch(() => null)
          .finally(() => {
            busy = false;
            settle(REST + 30);
          });
        return undefined;
      },
      cancel: () => {
        settle(pulled);
        pulled = 0;
      },
    });
    return () => {
      detach();
      cancel();
    };
  }, [scroller, enabled]);
  return indicator;
}

export function PullIndicator({
  indicator,
}: {
  indicator: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div ref={indicator} className="pull-indicator" aria-hidden="true">
      <span className="mono-spinner" />
    </div>
  );
}
