import type { CalendarEvent, Recurrence } from "@opensuite/contracts";
import {
  addDays,
  dayDifference,
  dayKey,
  eventEnd,
  eventStart,
  toAllDay,
} from "./model.ts";
import { inputsIn, instantIn, isZone, localZone } from "./zones.ts";

/** Date and time input values (`YYYY-MM-DD`, `HH:MM`) in local time. */
function toDateInput(date: Date): string {
  return dayKey(date);
}

function toTimeInput(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/**
 * The instant of date and time inputs, in local time or in `zone`. Null for
 * a value that is not a real date.
 */
export function fromInputs(
  date: string,
  time = "00:00",
  zone: string = localZone,
): Date | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dateMatch || !timeMatch) return null;
  const [, year, month, day] = dateMatch.map(Number);
  const [, hours, minutes] = timeMatch.map(Number);
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hours === undefined ||
    minutes === undefined
  )
    return null;
  const check = new Date(year, month - 1, day);
  if (check.getDate() !== day) return null;
  if (zone !== localZone)
    return instantIn(zone, { year, month, day, hour: hours, minute: minutes });
  return new Date(year, month - 1, day, hours, minutes);
}

export type EventForm = {
  title: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  recurrence: Recurrence;
  calendarId: string;
  location: string;
  description: string;
  /** The zone the times are written in. */
  timeZone: string;
};

/** Editor fields for an event. All-day end dates are shown inclusive. */
export function formFromEvent(
  event: Pick<
    CalendarEvent,
    | "title"
    | "allDay"
    | "start"
    | "end"
    | "recurrence"
    | "calendarId"
    | "location"
    | "description"
  > & { timeZone?: string },
): EventForm {
  const start = eventStart(event);
  const end = eventEnd(event);
  const shownEnd = event.allDay ? addDays(end, -1) : end;
  const zone =
    !event.allDay && event.timeZone && isZone(event.timeZone)
      ? event.timeZone
      : localZone;
  const inZone = (date: Date) =>
    zone === localZone
      ? { date: toDateInput(date), time: toTimeInput(date) }
      : inputsIn(date, zone);
  return {
    title: event.title,
    allDay: event.allDay,
    startDate: inZone(start).date,
    startTime: inZone(start).time,
    endDate: event.allDay
      ? toDateInput(shownEnd < start ? start : shownEnd)
      : inZone(end).date,
    endTime: inZone(end).time,
    timeZone: zone,
    recurrence: event.recurrence,
    calendarId: event.calendarId,
    location: event.location,
    description: event.description,
  };
}

/** Keep the duration when the start moves, as calendar editors do. */
export function shiftFormStart(
  form: EventForm,
  startDate: string,
  startTime: string,
): EventForm {
  const next = { ...form, startDate, startTime };
  const oldStart = fromInputs(
    form.startDate,
    form.allDay ? "00:00" : form.startTime,
  );
  const oldEnd = fromInputs(form.endDate, form.allDay ? "00:00" : form.endTime);
  const newStart = fromInputs(startDate, form.allDay ? "00:00" : startTime);
  if (!oldStart || !oldEnd || !newStart || oldEnd < oldStart) return next;
  if (form.allDay) {
    const end = addDays(newStart, dayDifference(oldStart, oldEnd));
    return { ...next, endDate: toDateInput(end) };
  }
  const end = new Date(
    newStart.getTime() + (oldEnd.getTime() - oldStart.getTime()),
  );
  return { ...next, endDate: toDateInput(end), endTime: toTimeInput(end) };
}

/** Contract timing from editor fields, or an error message. */
export function timingFromForm(
  form: EventForm,
): { start: string; end: string } | { error: string } {
  if (form.allDay) {
    const start = fromInputs(form.startDate);
    const last = fromInputs(form.endDate);
    if (!start || !last)
      return { error: "Saisissez des dates valides, par exemple 25/11/2026." };
    if (last < start)
      return {
        error:
          "La date de fin doit être identique ou postérieure à la date de début.",
      };
    return { start: toAllDay(start), end: toAllDay(addDays(last, 1)) };
  }
  const start = fromInputs(form.startDate, form.startTime, form.timeZone);
  const end = fromInputs(form.endDate, form.endTime, form.timeZone);
  if (!start || !end)
    return {
      error:
        "Saisissez des dates et des heures valides, par exemple 25/11/2026 à 09:30.",
    };
  if (end <= start) return { error: "La fin doit être postérieure au début." };
  return { start: start.toISOString(), end: end.toISOString() };
}
