import { useEffect, useMemo, useState } from "react";
import { useMediaQuery } from "../shell/media.ts";
import { maxHour, minHour } from "./gestures/pinch.ts";
import {
  firstDayOfWeek,
  isCalendarView,
  rangeDays,
  startOfDay,
  type CalendarView,
} from "./model.ts";
import { compactWeekQuery, shiftVisible, visibleRange } from "./views.ts";

const viewStorage = "opensuite-calendar-view";
const hiddenStorage = "opensuite-calendar-hidden";
const hourStorage = "opensuite-calendar-hour";
const defaultHour = 48;

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private windows may refuse storage; the choice lasts this visit.
  }
}

function readHidden(): Set<string> {
  try {
    const value: unknown = JSON.parse(read(hiddenStorage) ?? "[]");
    return new Set(
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

function readHour() {
  const value = Number(read(hourStorage));
  return Number.isFinite(value) && value >= minHour && value <= maxHour
    ? value
    : defaultHour;
}

/** The stored view, except the week on a phone, which starts on a day. */
function initialView(narrow: boolean): CalendarView {
  const stored = read(viewStorage);
  if (!isCalendarView(stored)) return narrow ? "day" : "week";
  return narrow && stored === "week" ? "day" : stored;
}

/**
 * The day a notification link points to (`?start=…&allDay=1&day=…`), else
 * today.
 */
function initialAnchor(target: URLSearchParams) {
  const start = target.get("start");
  let date = start === null ? new Date() : new Date(start);
  if (
    start !== null &&
    target.get("allDay") === "1" &&
    !Number.isNaN(date.getTime())
  ) {
    const day = target.get("day");
    date =
      day !== null && /^\d{4}-\d{2}-\d{2}$/.test(day)
        ? new Date(`${day}T00:00:00`)
        : new Date(
            date.getUTCFullYear(),
            date.getUTCMonth(),
            date.getUTCDate(),
          );
  }
  return startOfDay(Number.isNaN(date.getTime()) ? new Date() : date);
}

/** Current time, refreshed every 30 seconds for the "now" line. */
export function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function storeHidden(next: Set<string>) {
  write(hiddenStorage, JSON.stringify([...next]));
  return next;
}

/**
 * What the calendar shows: view, period, hidden calendars and hour height,
 * remembered in this browser, and the moves between periods.
 */
export function useCalendarNav(narrow: boolean) {
  // The notification link's parameters, read once.
  const [target] = useState(() => ({
    current: new URLSearchParams(window.location.search),
  }));
  const [view, setViewState] = useState<CalendarView>(() =>
    initialView(narrow),
  );
  const [anchor, setAnchor] = useState(() => initialAnchor(target.current));
  const [hidden, setHidden] = useState(readHidden);
  const [hour, setHourState] = useState(readHour);
  const compact = useMediaQuery(compactWeekQuery);
  const firstDay = useMemo(() => firstDayOfWeek(), []);
  const range = useMemo(
    () => visibleRange(view, anchor, firstDay, compact),
    [view, anchor, firstDay, compact],
  );
  const days = useMemo(() => rangeDays(range), [range]);
  return {
    target,
    view,
    anchor,
    hidden,
    hour,
    compact,
    firstDay,
    range,
    days,
    setAnchor: (day: Date) => setAnchor(startOfDay(day)),
    setView: (next: CalendarView) => {
      write(viewStorage, next);
      setViewState(next);
    },
    step: (direction: number) => {
      setAnchor((current) => shiftVisible(view, current, direction, compact));
    },
    setHour: (next: number) => {
      write(hourStorage, String(next));
      setHourState(next);
    },
    toggle: (id: string) => {
      setHidden((current) => {
        const next = new Set(current);
        if (!next.delete(id)) next.add(id);
        return storeHidden(next);
      });
    },
    /** Shows only `id`, or every calendar when it is already alone. */
    only: (id: string, all: string[]) => {
      setHidden((current) => {
        const alone = all.every((other) =>
          other === id ? !current.has(other) : current.has(other),
        );
        return storeHidden(
          new Set(alone ? [] : all.filter((other) => other !== id)),
        );
      });
    },
  };
}
export type CalendarNav = ReturnType<typeof useCalendarNav>;
