import { calendarLocale } from "./format.ts";

/** This browser's time zone, the default for new timed events. */
export const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const partsFormats = new Map<string, Intl.DateTimeFormat>();

function partsIn(zone: string) {
  let format = partsFormats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsFormats.set(zone, format);
  }
  return format;
}

export function isZone(zone: string) {
  try {
    partsIn(zone);
    return true;
  } catch {
    return false;
  }
}

/** Wall clock of `date` in `zone`. */
function wall(date: Date, zone: string) {
  const values = Object.fromEntries(
    partsIn(zone)
      .formatToParts(date)
      .map((part) => [part.type, Number(part.value)]),
  );
  const get = (name: string) => values[name] ?? 0;
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Minutes `zone` is ahead of UTC at `date`. */
function offsetMinutes(date: Date, zone: string) {
  const w = wall(date, zone);
  const asUtc = Date.UTC(
    w.year,
    w.month - 1,
    w.day,
    w.hour,
    w.minute,
    w.second,
  );
  return Math.round((asUtc - date.getTime()) / 60_000);
}

/** The instant of a wall clock time in `zone`, such as 09:00 in Tokyo. */
export function instantIn(
  zone: string,
  parts: {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
  },
): Date {
  const guess = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
  );
  const first = offsetMinutes(new Date(guess), zone);
  const time = guess - first * 60_000;
  const second = offsetMinutes(new Date(time), zone);
  return new Date(second === first ? time : guess - second * 60_000);
}

/** `YYYY-MM-DD` and `HH:MM` of `date` in `zone`. */
export function inputsIn(date: Date, zone: string) {
  const w = wall(date, zone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    date: `${String(w.year)}-${pad(w.month)}-${pad(w.day)}`,
    time: `${pad(w.hour)}:${pad(w.minute)}`,
  };
}

/** `Europe/Paris (UTC+1)`: a zone and its current offset. */
export function zoneName(zone: string, at = new Date()) {
  try {
    const offset =
      new Intl.DateTimeFormat(calendarLocale, {
        timeZone: zone,
        timeZoneName: "shortOffset",
      })
        .formatToParts(at)
        .find((part) => part.type === "timeZoneName")?.value ?? "";
    return `${zone.replaceAll("_", " ")} (${offset})`;
  } catch {
    return zone;
  }
}

/** Zones the browser knows, with `current` kept even if it does not. */
export function zoneChoices(current: string): string[] {
  const known =
    typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : [localZone];
  return [...new Set([current, localZone, ...known])].toSorted();
}
