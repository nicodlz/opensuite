import type {
  CalendarEvent,
  EventContent,
  Recurrence,
} from "@opensuite/contracts";

import {
  addDays,
  eventEnd,
  eventStart,
  startOfDay,
  toAllDay,
  type CalendarView,
  type DateRange,
  type Timing,
} from "./dates.ts";
import {
  formatEventRange as formatRange,
  timeZoneLabel as zoneLabel,
} from "./format.ts";

export {
  addDays,
  eventEnd,
  eventStart,
  fromAllDay,
  sameDay,
  startOfDay,
  toAllDay,
  type CalendarView,
  type DateRange,
  type Timing,
} from "./dates.ts";
export { formatTime } from "./format.ts";
// Date math runs in the browser's local time zone. Grid positions use wall
// clock minutes so 23- and 25-hour days still map to a 24-hour column.

/** Views of the desktop toolbar. */
export const calendarViews = ["day", "week", "month", "agenda"] as const;
/** Views of the phone bottom bar: no single day, three days instead. */
export const phoneViews: CalendarView[] = ["agenda", "three", "week", "month"];
const MINUTES_PER_DAY = 1440;
const DAY_MS = 86_400_000;

export function isCalendarView(value: unknown): value is CalendarView {
  return [...calendarViews, ...phoneViews].some((view) => view === value);
}

/** Whole local days from `from` to `to`, ignoring the time of day. */
export function dayDifference(from: Date, to: Date): number {
  return Math.round(
    (startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY_MS,
  );
}

export function dayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** First day of the week as a JavaScript weekday (0 Sunday … 6 Saturday). */
export function firstDayOfWeek(locale?: string): number {
  try {
    const tag = locale ?? new Intl.DateTimeFormat().resolvedOptions().locale;
    const value = new Intl.Locale(tag);
    let info: unknown;
    if ("getWeekInfo" in value && typeof value.getWeekInfo === "function")
      info = Reflect.apply(value.getWeekInfo, value, []);
    else if ("weekInfo" in value) info = value.weekInfo;
    if (
      typeof info === "object" &&
      info !== null &&
      "firstDay" in info &&
      typeof info.firstDay === "number" &&
      info.firstDay >= 1 &&
      info.firstDay <= 7
    )
      return info.firstDay % 7;
  } catch {
    // Older engines without Intl.Locale week data use the European default.
  }
  return 1;
}

export function startOfWeek(date: Date, firstDay: number): Date {
  const day = startOfDay(date);
  return addDays(day, -((day.getDay() - firstDay + 7) % 7));
}

/** Visible range of a view; `end` is exclusive. Month always shows 6 weeks. */
export function viewRange(
  view: CalendarView,
  anchor: Date,
  firstDay: number,
): DateRange {
  if (view === "day") {
    const start = startOfDay(anchor);
    return { start, end: addDays(start, 1) };
  }
  if (view === "three") {
    const start = startOfDay(anchor);
    return { start, end: addDays(start, 3) };
  }
  if (view === "week") {
    const start = startOfWeek(anchor, firstDay);
    return { start, end: addDays(start, 7) };
  }
  const start = startOfWeek(
    new Date(anchor.getFullYear(), anchor.getMonth(), 1),
    firstDay,
  );
  return { start, end: addDays(start, 42) };
}

export function rangeDays(range: DateRange): Date[] {
  const days: Date[] = [];
  for (let day = range.start; day < range.end; day = addDays(day, 1))
    days.push(day);
  return days;
}

export function shiftAnchor(
  view: CalendarView,
  anchor: Date,
  direction: number,
): Date {
  if (view === "day") return addDays(startOfDay(anchor), direction);
  if (view === "three") return addDays(startOfDay(anchor), direction * 3);
  if (view === "week") return addDays(startOfDay(anchor), direction * 7);
  return new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1);
}

/** All-day events and timed events of a day or longer use the all-day row. */
export function isSpanning(event: Timing): boolean {
  return (
    event.allDay ||
    eventEnd(event).getTime() - eventStart(event).getTime() >= DAY_MS
  );
}

export function overlapsRange(event: Timing, range: DateRange): boolean {
  const start = eventStart(event);
  const end = eventEnd(event);
  if (end <= start) return start >= range.start && start < range.end;
  return start < range.end && end > range.start;
}

export function wallMinutes(date: Date): number {
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
}

/** Local time `minutes` after the wall-clock midnight of `day`. */
export function dateAtMinutes(day: Date, minutes: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes);
}

export function snapMinutes(minutes: number, step: number): number {
  return Math.min(
    MINUTES_PER_DAY,
    Math.max(0, Math.round(minutes / step) * step),
  );
}

export function floorMinutes(minutes: number, step: number): number {
  return Math.min(
    MINUTES_PER_DAY - step,
    Math.max(0, Math.floor(minutes / step) * step),
  );
}

export type TimedSegment = {
  event: CalendarEvent;
  day: number;
  startMinute: number;
  endMinute: number;
  startsBefore: boolean;
  endsAfter: boolean;
};

/** Timed events split into one segment per visible day they touch. */
export function timedSegments(
  events: CalendarEvent[],
  days: Date[],
): TimedSegment[] {
  const segments: TimedSegment[] = [];
  for (const event of events) {
    if (isSpanning(event)) continue;
    const start = eventStart(event);
    const end = eventEnd(event);
    days.forEach((dayStart, day) => {
      const dayEnd = addDays(dayStart, 1);
      const touches =
        end > start
          ? start < dayEnd && end > dayStart
          : start >= dayStart && start < dayEnd;
      if (!touches) return;
      const startsBefore = start < dayStart;
      const endsAfter = end > dayEnd;
      const startMinute = startsBefore ? 0 : wallMinutes(start);
      const endMinute = end >= dayEnd ? MINUTES_PER_DAY : wallMinutes(end);
      segments.push({
        event,
        day,
        startMinute,
        endMinute: Math.max(startMinute, endMinute),
        startsBefore,
        endsAfter,
      });
    });
  }
  return segments;
}

export type Placement = { column: number; columns: number; span: number };

/**
 * Side-by-side layout for overlapping intervals. Each cluster of transitively
 * overlapping items gets as many columns as it needs; items then widen into
 * free columns on their right. `minLength` is the shortest drawn length.
 */
export function layoutColumns<
  T extends { startMinute: number; endMinute: number },
>(items: T[], minLength = 0): (T & Placement)[] {
  const visualEnd = (item: T) =>
    Math.max(item.endMinute, item.startMinute + minLength);
  const sorted = items.toSorted(
    (a, b) => a.startMinute - b.startMinute || visualEnd(b) - visualEnd(a),
  );
  const result: (T & Placement)[] = [];
  let cluster: { item: T; column: number }[] = [];
  let columnEnds: number[] = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    const columns = columnEnds.length;
    for (const { item, column } of cluster) {
      let span = 1;
      for (let next = column + 1; next < columns; next += 1) {
        const blocked = cluster.some(
          (other) =>
            other.column === next &&
            other.item.startMinute < visualEnd(item) &&
            visualEnd(other.item) > item.startMinute,
        );
        if (blocked) break;
        span += 1;
      }
      result.push({ ...item, column, columns, span });
    }
    cluster = [];
    columnEnds = [];
    clusterEnd = -Infinity;
  };
  for (const item of sorted) {
    if (cluster.length > 0 && item.startMinute >= clusterEnd) flush();
    let column = columnEnds.findIndex((end) => end <= item.startMinute);
    if (column === -1) column = columnEnds.length;
    columnEnds[column] = visualEnd(item);
    cluster.push({ item, column });
    clusterEnd = Math.max(clusterEnd, visualEnd(item));
  }
  flush();
  return result;
}

export type SpanItem = {
  event: CalendarEvent;
  /** First visible column, inclusive. */
  startColumn: number;
  /** Last visible column, exclusive. */
  endColumn: number;
  lane: number;
  startsBefore: boolean;
  endsAfter: boolean;
};

/** Columns covered by an event within `days` columns starting at `start`. */
function spanColumns(
  event: Timing,
  start: Date,
  days: number,
): Omit<SpanItem, "event" | "lane"> | null {
  const from = eventStart(event);
  const to = eventEnd(event);
  const first = dayDifference(start, from);
  let last: number;
  if (event.allDay) last = dayDifference(start, to);
  else if (to > from)
    last = dayDifference(start, new Date(to.getTime() - 1)) + 1;
  else last = first + 1;
  if (last <= first) last = first + 1;
  if (last <= 0 || first >= days) return null;
  return {
    startColumn: Math.max(0, first),
    endColumn: Math.min(days, last),
    startsBefore: first < 0,
    endsAfter: last > days,
  };
}

/** Pack events into lanes so that no two items in a lane share a day. */
export function spanLanes(
  events: CalendarEvent[],
  start: Date,
  days: number,
): { items: SpanItem[]; lanes: number } {
  const placed = events
    .flatMap((event) => {
      const columns = spanColumns(event, start, days);
      return columns ? [{ ...columns, event, lane: 0 }] : [];
    })
    .toSorted(
      (a, b) =>
        a.startColumn - b.startColumn ||
        b.endColumn - b.startColumn - (a.endColumn - a.startColumn) ||
        Number(b.event.allDay) - Number(a.event.allDay) ||
        eventStart(a.event).getTime() - eventStart(b.event).getTime() ||
        a.event.title.localeCompare(b.event.title),
    );
  const laneEnds: number[] = [];
  for (const item of placed) {
    let lane = laneEnds.findIndex((end) => end <= item.startColumn);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = item.endColumn;
    item.lane = lane;
  }
  return { items: placed, lanes: laneEnds.length };
}

/** Per column, the number of items hidden beyond `visibleLanes`. */
export function hiddenCounts(
  items: SpanItem[],
  days: number,
  visibleLanes: number,
): number[] {
  const counts = Array.from({ length: days }, () => 0);
  for (const item of items) {
    if (item.lane < visibleLanes) continue;
    for (let column = item.startColumn; column < item.endColumn; column += 1)
      counts[column] = (counts[column] ?? 0) + 1;
  }
  return counts;
}

export type EventTiming = { start: string; end: string };

/** New timing after moving an event to start at `start`, keeping duration. */
export function moveTo(event: Timing, start: Date): EventTiming {
  const duration = eventEnd(event).getTime() - eventStart(event).getTime();
  if (event.allDay) {
    const days = Math.max(1, Math.round(duration / DAY_MS));
    return { start: toAllDay(start), end: toAllDay(addDays(start, days)) };
  }
  return {
    start: start.toISOString(),
    end: new Date(start.getTime() + duration).toISOString(),
  };
}

/** Shift an event by whole days, preserving its wall-clock times. */
export function shiftDays(event: Timing, days: number): EventTiming {
  if (event.allDay)
    return {
      start: toAllDay(addDays(eventStart(event), days)),
      end: toAllDay(addDays(eventEnd(event), days)),
    };
  return moveTo(event, addDays(eventStart(event), days));
}

/** Timed end change with a minimum duration of `minMinutes`. */
export function resizeTo(
  event: Timing,
  end: Date,
  minMinutes = 15,
): EventTiming {
  const start = eventStart(event);
  const earliest = start.getTime() + minMinutes * 60_000;
  return {
    start: start.toISOString(),
    end: new Date(Math.max(earliest, end.getTime())).toISOString(),
  };
}

export function matchesSearch(event: CalendarEvent, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  return [event.title, event.location, event.description].some((value) =>
    value.toLocaleLowerCase().includes(needle),
  );
}

/** Part of a series, even when its rule has no simple recurrence value. */
export const isRecurring = (event: CalendarEvent) =>
  event.recurrence !== "none" || event.id !== event.seriesId;
/** Shown optimistically while the server has not created it yet. */
export const isPending = (event: CalendarEvent) =>
  event.id.startsWith("draft-");

export type EventChange =
  | { type: "create"; id: string; content: EventContent }
  | { type: "update"; event: CalendarEvent; content: EventContent }
  | { type: "delete"; event: CalendarEvent };

/**
 * Optimistic cache update. Recurring changes apply to every loaded
 * occurrence of the series; the next fetch replaces the approximation.
 */
export function applyEventChange(
  events: CalendarEvent[],
  change: EventChange,
): CalendarEvent[] {
  if (change.type === "create")
    return [
      ...events,
      { ...change.content, id: change.id, seriesId: change.id },
    ];
  if (change.type === "delete") {
    const { event } = change;
    return events.filter((item) =>
      isRecurring(event)
        ? item.seriesId !== event.seriesId
        : item.id !== event.id,
    );
  }
  const { event, content } = change;
  const delta = Date.parse(content.start) - Date.parse(event.start);
  const duration = Date.parse(content.end) - Date.parse(content.start);
  return events.flatMap((item) => {
    if (item.id === event.id) return [{ ...item, ...content }];
    if (!isRecurring(event) || item.seriesId !== event.seriesId) return [item];
    if (content.recurrence === "none") return [];
    const start = Date.parse(item.start) + delta;
    return [
      {
        ...item,
        ...content,
        start: new Date(start).toISOString(),
        end: new Date(start + duration).toISOString(),
      },
    ];
  });
}

// Mail's invitation card shows events in the browser's language; Calendar
// itself uses format.ts, in French.
const browserLocale = new Intl.DateTimeFormat().resolvedOptions().locale;
export const formatEventRange = (event: Timing, locale = browserLocale) =>
  formatRange(event, locale);
export const timeZoneLabel = (date: Date, locale = browserLocale) =>
  zoneLabel(date, locale);
export const recurrenceLabels: Record<Recurrence, string> = {
  none: "Does not repeat",
  daily: "Every day",
  weekly: "Every week",
  monthly: "Every month",
  yearly: "Every year",
};
