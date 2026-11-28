import type { Recurrence } from "@opensuite/contracts";
import {
  addDays,
  eventEnd,
  eventStart,
  sameDay,
  startOfDay,
  type CalendarView,
  type DateRange,
  type Timing,
} from "./dates.ts";

/** Calendar is written in French; dates follow the same locale. */
export const calendarLocale = "fr-FR";

export const recurrenceLabels: Record<Recurrence, string> = {
  none: "Ne se répète pas",
  daily: "Tous les jours",
  weekly: "Toutes les semaines",
  monthly: "Tous les mois",
  yearly: "Tous les ans",
};

/** Black or white text, whichever contrasts more with `hex`. */
export function textColorFor(hex: string): "#000000" | "#ffffff" {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.039_28 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05)
    ? "#000000"
    : "#ffffff";
}

export const calendarPalette: { name: string; color: string }[] = [
  { name: "Violet", color: "#6d4bd8" },
  { name: "Bleu", color: "#2f6fde" },
  { name: "Sarcelle", color: "#0f8b8d" },
  { name: "Vert", color: "#2f9e44" },
  { name: "Citron vert", color: "#9ad15a" },
  { name: "Ambre", color: "#e8a317" },
  { name: "Corail", color: "#e8590c" },
  { name: "Rose", color: "#d6336c" },
  { name: "Graphite", color: "#5c6370" },
];

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Formatters are costly to build and the grid formats hundreds of dates. */
function formatter(
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions,
) {
  const tag = locale ?? calendarLocale;
  const key = `${tag}|${JSON.stringify(options)}`;
  let cached = formatters.get(key);
  if (!cached) {
    cached = new Intl.DateTimeFormat(tag, options);
    formatters.set(key, cached);
  }
  return cached;
}

export function formatTime(date: Date, locale?: string): string {
  return formatter(locale, { hour: "numeric", minute: "2-digit" }).format(date);
}

/** Hour label of the time gutter, such as `09:00`. */
export function formatHour(hour: number, locale?: string): string {
  return formatter(locale, { hour: "2-digit", minute: "2-digit" }).format(
    new Date(2000, 0, 1, hour),
  );
}

export function formatWeekday(
  day: Date,
  weekday: "narrow" | "short" | "long",
): string {
  return formatter(undefined, { weekday }).format(day);
}

/** `mercredi 25 novembre`, with `year` when asked. */
export function formatLongDate(day: Date, year = false): string {
  return formatter(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(year ? { year: "numeric" } : {}),
  }).format(day);
}

export function formatMonth(day: Date, year = true): string {
  return formatter(undefined, {
    month: "long",
    ...(year ? { year: "numeric" } : {}),
  }).format(day);
}

/** `1 nov.`: the first day of a month in a month grid. */
export function formatDayMonth(day: Date): string {
  return formatter(undefined, { day: "numeric", month: "short" }).format(day);
}

export function periodTitle(
  view: CalendarView,
  anchor: Date,
  range: DateRange,
  locale?: string,
): string {
  if (view === "month")
    return formatter(locale, { month: "long", year: "numeric" }).format(anchor);
  if (view === "day")
    return formatter(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(anchor);
  return formatter(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatRange(range.start, addDays(range.end, -1));
}

/** Human summary of an event's timing. */
export function formatEventRange(event: Timing, locale?: string): string {
  const start = eventStart(event);
  const end = eventEnd(event);
  const dateOptions: Intl.DateTimeFormatOptions = {
    weekday: "long",
    day: "numeric",
    month: "long",
  };
  if (event.allDay) {
    const last = addDays(end, -1);
    if (last <= start) return formatter(locale, dateOptions).format(start);
    return formatter(locale, dateOptions).formatRange(start, last);
  }
  if (
    sameDay(start, end) ||
    end.getTime() === addDays(startOfDay(start), 1).getTime()
  )
    return `${formatter(locale, dateOptions).format(start)} · ${formatter(
      locale,
      { hour: "numeric", minute: "2-digit" },
    ).formatRange(start, end)}`;
  return formatter(locale, {
    ...dateOptions,
    hour: "numeric",
    minute: "2-digit",
  }).formatRange(start, end);
}

/** Short offset label for the time gutter, such as `UTC+1`. */
export function timeZoneLabel(date: Date, locale?: string): string {
  return (
    formatter(locale, { timeZoneName: "shortOffset" })
      .formatToParts(date)
      .find((part) => part.type === "timeZoneName")?.value ?? ""
  );
}

/** `3 événements`, `1 événement`, `Aucun événement`. */
export function countEvents(count: number): string {
  if (count === 0) return "Aucun événement";
  return count === 1 ? "1 événement" : `${String(count)} événements`;
}
