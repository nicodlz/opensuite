import type { CalendarEvent } from "@opensuite/contracts";

// Date helpers shared by the calendar model and its formatting. They run in
// the browser's local time zone.

/** The planning ("agenda") lists the events of one month, day by day. */
/** "three" shows three days from the selected one, for phones. */
export type CalendarView = "day" | "three" | "week" | "month" | "agenda";

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Calendar-day addition that keeps the wall-clock time across DST. */
export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export type DateRange = { start: Date; end: Date };

/** Local date for an all-day value stored as UTC midnight. */
export function fromAllDay(value: string): Date {
  const date = new Date(value);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function toAllDay(date: Date): string {
  return new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
  ).toISOString();
}

export type Timing = Pick<CalendarEvent, "start" | "end" | "allDay">;

export function eventStart(event: Timing): Date {
  return event.allDay ? fromAllDay(event.start) : new Date(event.start);
}

export function eventEnd(event: Timing): Date {
  return event.allDay ? fromAllDay(event.end) : new Date(event.end);
}
