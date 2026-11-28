import type { CalendarEvent } from "@opensuite/contracts";
import {
  useEffect,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import {
  dateAtMinutes,
  eventStart,
  floorMinutes,
  moveTo,
  resizeTo,
  shiftDays,
  snapMinutes,
  startOfDay,
  wallMinutes,
  type EventTiming,
} from "./model.ts";
import { cellAt, clamp, trackPointer, useClickGuard } from "./pointer.ts";
import type { GridDrag, ViewProps } from "./view-types.ts";

type Refs = {
  scroll: RefObject<HTMLElement | null>;
  columns: RefObject<HTMLElement | null>;
  allDay: RefObject<HTMLElement | null>;
};

/** Scrolls the grid while a drag nears its top or bottom edge. */
function autoscroll(element: HTMLElement | null, event: PointerEvent) {
  if (!element) return;
  const rect = element.getBoundingClientRect();
  if (event.clientY < rect.top + 90) element.scrollTop -= 12;
  else if (event.clientY > rect.bottom - 40) element.scrollTop += 12;
}

/**
 * Creating by dragging over free time, moving and resizing events, and
 * moving all-day events, in one period of the time grid. On touch screens
 * a long press picks an event up ("armed"), which shows its resize handle.
 */
export function useTimeDrags(
  days: Date[],
  hour: number,
  refs: Refs,
  props: Pick<ViewProps, "blockCreate" | "onCreate" | "onChange" | "onOpen">,
) {
  const [drag, setDrag] = useState<GridDrag | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const guard = useClickGuard();
  const count = days.length;
  const perMinute = hour / 60;

  useEffect(() => {
    if (armed === null) return undefined;
    function away(event: PointerEvent) {
      if (
        event.target instanceof Element &&
        event.target.closest(".cal-event.armed")
      )
        return;
      setArmed(null);
    }
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [armed]);

  function point(x: number, y: number) {
    const element = refs.columns.current;
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return {
      day: clamp(
        Math.floor(((x - rect.left) / rect.width) * count),
        0,
        count - 1,
      ),
      minute: clamp((y - rect.top) / perMinute, 0, 1440),
    };
  }
  function slotRect(day: number, from: number, to: number) {
    const rect = refs.columns.current?.getBoundingClientRect() ?? new DOMRect();
    const width = rect.width / count;
    return new DOMRect(
      rect.left + width * day,
      rect.top + from * perMinute,
      width,
      (to - from) * perMinute,
    );
  }

  function startCreate(down: ReactPointerEvent<HTMLElement>) {
    if (down.button !== 0 || props.blockCreate()) return;
    if (down.target instanceof Element && down.target.closest(".cal-event"))
      return;
    const start = point(down.clientX, down.clientY);
    if (!start) return;
    const anchor = floorMinutes(start.minute, 30);
    let slot = { from: anchor, to: Math.min(1440, anchor + 60) };
    trackPointer(down, {
      held: () => setDrag({ mode: "create", day: start.day, ...slot }),
      move: (event) => {
        const current = point(event.clientX, event.clientY);
        if (!current) return;
        const other = floorMinutes(current.minute, 30);
        slot = {
          from: Math.min(anchor, other),
          to: Math.max(anchor, other) + 30,
        };
        setDrag({ mode: "create", day: start.day, ...slot });
        autoscroll(refs.scroll.current, event);
      },
      end: () => {
        setDrag(null);
        const day = days[start.day];
        if (!day) return;
        props.onCreate(
          dateAtMinutes(day, slot.from),
          dateAtMinutes(day, slot.to),
          false,
          slotRect(start.day, slot.from, slot.to),
        );
      },
      cancel: () => setDrag(null),
    });
  }

  function timingAt(
    event: CalendarEvent,
    mode: "move" | "resize",
    pointer: PointerEvent,
    offset: number,
  ): EventTiming | null {
    const current = point(pointer.clientX, pointer.clientY);
    const day = current ? days[current.day] : undefined;
    if (!current || !day) return null;
    if (mode === "resize")
      return resizeTo(
        event,
        dateAtMinutes(day, snapMinutes(current.minute, 15)),
      );
    const raw = new Date(dateAtMinutes(day, current.minute).getTime() - offset);
    return moveTo(
      event,
      dateAtMinutes(startOfDay(raw), snapMinutes(wallMinutes(raw), 15)),
    );
  }

  function finish(event: CalendarEvent, timing: EventTiming | null) {
    if (timing && (timing.start !== event.start || timing.end !== event.end))
      props.onChange(event, timing);
  }

  function startMove(
    down: ReactPointerEvent<HTMLElement>,
    event: CalendarEvent,
    mode: "move" | "resize",
  ) {
    if (down.button !== 0) return;
    if (mode === "resize") down.stopPropagation();
    const grab = point(down.clientX, down.clientY);
    const grabDay = grab ? days[grab.day] : undefined;
    if (!grab || !grabDay) return;
    const offset =
      dateAtMinutes(grabDay, grab.minute).getTime() -
      eventStart(event).getTime();
    let timing: EventTiming | null = null;
    let held = false;
    trackPointer(down, {
      immediate: mode === "resize" && armed === event.id,
      held: () => {
        held = true;
        setArmed(event.id);
        setDrag({ mode: "move", event, timing: event });
      },
      move: (pointer) => {
        timing = timingAt(event, mode, pointer, offset) ?? timing;
        if (timing) setDrag({ mode: "move", event, timing });
        autoscroll(refs.scroll.current, pointer);
      },
      end: (_pointer, dragged) => {
        setDrag(null);
        // A long press without a move only picks the event up.
        if (held && !dragged) guard.arm();
        if (!dragged) return;
        guard.arm();
        finish(event, timing);
      },
      cancel: () => setDrag(null),
    });
  }

  function startDayMove(
    down: ReactPointerEvent<HTMLElement>,
    event: CalendarEvent,
  ) {
    if (down.button !== 0) return;
    const grab = cellAt(refs.allDay.current, down.clientX, down.clientY, count);
    if (grab === null) return;
    let timing: EventTiming | null = null;
    trackPointer(down, {
      move: (pointer) => {
        const cell = cellAt(
          refs.allDay.current,
          pointer.clientX,
          pointer.clientY,
          count,
        );
        if (cell === null) return;
        timing = shiftDays(event, cell - grab);
        setDrag({ mode: "move", event, timing });
      },
      end: (_pointer, dragged) => {
        setDrag(null);
        if (!dragged) return;
        guard.arm();
        if (timing && timing.start !== event.start)
          props.onChange(event, timing);
      },
      cancel: () => setDrag(null),
    });
  }

  function open(event: CalendarEvent, element: HTMLElement) {
    if (guard.blocked()) return;
    props.onOpen(event, element.getBoundingClientRect());
  }

  return { drag, armed, startCreate, startMove, startDayMove, open };
}
