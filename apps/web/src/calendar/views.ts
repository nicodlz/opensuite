import { periodTitle } from "./format.ts";
import {
  addDays,
  shiftAnchor,
  startOfDay,
  viewRange,
  type CalendarView,
  type DateRange,
} from "./model.ts";

/**
 * On phones the week view shows three days from the selected one: seven
 * columns of 40 pixels cannot show a title.
 */
export const compactWeekQuery = "(max-width: 599px)";
/** Phone layout: app bar, bottom view switcher and sheets. */
export const phoneLayoutQuery = "(max-width: 760px)";
/** Fingers: periods follow swipes and neighbors are drawn beside them. */
export const touchQuery = "(pointer: coarse)";
const compactDays = 3;

const isCompactWeek = (view: CalendarView, compact: boolean) =>
  compact && view === "week";
/** The planning moves and is named by month, but shows only that month. */
const unitOf = (view: CalendarView) => (view === "agenda" ? "month" : view);

export function visibleRange(
  view: CalendarView,
  anchor: Date,
  firstDay: number,
  compact: boolean,
): DateRange {
  if (view === "agenda") {
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    return { start, end: new Date(start.getFullYear(), start.getMonth() + 1) };
  }
  if (!isCompactWeek(view, compact)) return viewRange(view, anchor, firstDay);
  const start = startOfDay(anchor);
  return { start, end: addDays(start, compactDays) };
}

export function shiftVisible(
  view: CalendarView,
  anchor: Date,
  direction: number,
  compact: boolean,
): Date {
  if (!isCompactWeek(view, compact))
    return shiftAnchor(unitOf(view), anchor, direction);
  return addDays(startOfDay(anchor), direction * compactDays);
}

const labels: Record<CalendarView, string> = {
  day: "Jour",
  week: "Semaine",
  month: "Mois",
  agenda: "Planning",
};

/** Name of a view button and of the calendar surface. */
export function viewLabel(view: CalendarView, compact: boolean) {
  return isCompactWeek(view, compact) ? "3 jours" : labels[view];
}

const periodNames: Record<CalendarView, string> = {
  day: "jour",
  week: "semaine",
  month: "mois",
  agenda: "mois",
};

/** Period after "précédent" or "suivant": `Mois suivant`. */
export function periodName(view: CalendarView, compact: boolean) {
  return isCompactWeek(view, compact) ? "3 jours" : periodNames[view];
}

/** Buttons that move by one period. */
export function stepLabel(
  view: CalendarView,
  compact: boolean,
  direction: number,
) {
  if (isCompactWeek(view, compact))
    return direction < 0 ? "3 jours précédents" : "3 jours suivants";
  const name = periodNames[view];
  const after = direction < 0 ? "précédent" : "suivant";
  // Jour and mois are masculine, semaine is feminine.
  const word = view === "week" ? `${after}e` : after;
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${word}`;
}

/** Period at the end of a sentence: "Rien de prévu cette semaine". */
export function thisPeriod(view: CalendarView, compact: boolean) {
  if (isCompactWeek(view, compact)) return "ces 3 jours";
  if (view === "day") return "ce jour-là";
  if (view === "week") return "cette semaine";
  return "ce mois-ci";
}

/** Heading of the period shown: a day, a range of days or a month. */
export function viewTitle(view: CalendarView, anchor: Date, range: DateRange) {
  return periodTitle(unitOf(view), anchor, range);
}
