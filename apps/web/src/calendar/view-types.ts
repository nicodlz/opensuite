import type { CalendarEvent } from "@opensuite/contracts";
import type { Ref } from "react";
import type { Colors } from "./events.ts";
import type { PagerHandle } from "./gestures/pager.tsx";
import type { EventTiming } from "./model.ts";

/** What every view draws and how it reports what the user does. */
export type ViewProps = {
  colors: Colors;
  now: Date;
  draft: CalendarEvent | null;
  selectedId: string | null;
  loading: boolean;
  blockCreate: () => boolean;
  onCreate: (start: Date, end: Date, allDay: boolean, rect: DOMRect) => void;
  onOpen: (event: CalendarEvent, rect: DOMRect) => void;
  onChange: (event: CalendarEvent, timing: EventTiming) => void;
  onPickDay: (day: Date) => void;
  onMore: (day: Date, rect: DOMRect) => void;
};

/** One period: its days and the events shown in it. */
export type Period = { days: Date[]; events: CalendarEvent[] };

/** The current period and, on touch screens, the ones a swipe reveals. */
export type Periods = {
  previous: Period | null;
  current: Period;
  next: Period | null;
};

export type Paging = {
  neighbors: boolean;
  onStep: (direction: number) => void;
  pager: Ref<PagerHandle>;
};

export const periodAt = (periods: Periods, offset: -1 | 0 | 1) =>
  offset === 0 ? periods.current : offset < 0 ? periods.previous : periods.next;

export type GridDrag =
  | { mode: "create"; day: number; from: number; to: number }
  | { mode: "move"; event: CalendarEvent; timing: EventTiming };

/** Events with one occurrence shown at a provisional time. */
export function withTiming(
  events: CalendarEvent[],
  override: { id: string; timing: EventTiming } | null,
) {
  if (!override) return events;
  return events.map((event) =>
    event.id === override.id ? { ...event, ...override.timing } : event,
  );
}

export function dragOverride(drag: GridDrag | null) {
  return drag?.mode === "move"
    ? { id: drag.event.id, timing: drag.timing }
    : null;
}
