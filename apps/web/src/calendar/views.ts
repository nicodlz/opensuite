import { periodTitle } from "./format.ts";
import {
  shiftAnchor,
  viewRange,
  type CalendarView,
  type DateRange,
} from "./model.ts";

/** Phone layout: app bar, bottom view switcher and sheets. */
export const phoneLayoutQuery = "(max-width: 760px)";
/** Fingers: periods follow swipes and neighbors are drawn beside them. */
export const touchQuery = "(pointer: coarse)";

/**
 * The view a layout can show: phones have three days instead of a single
 * day, and wider screens a week instead of three days.
 */
export function fitView(view: CalendarView, phone: boolean): CalendarView {
  if (phone && view === "day") return "three";
  if (!phone && view === "three") return "week";
  return view;
}

/** The planning moves and is named by month, but shows only that month. */
const unitOf = (view: CalendarView) => (view === "agenda" ? "month" : view);

export function visibleRange(
  view: CalendarView,
  anchor: Date,
  firstDay: number,
): DateRange {
  if (view === "agenda") {
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    return { start, end: new Date(start.getFullYear(), start.getMonth() + 1) };
  }
  return viewRange(view, anchor, firstDay);
}

export function shiftVisible(
  view: CalendarView,
  anchor: Date,
  direction: number,
): Date {
  return shiftAnchor(unitOf(view), anchor, direction);
}

const labels: Record<CalendarView, string> = {
  day: "Jour",
  three: "3 jours",
  week: "Semaine",
  month: "Mois",
  agenda: "Planning",
};

/** Name of a view button and of the calendar surface. */
export function viewLabel(view: CalendarView) {
  return labels[view];
}

const periodNames: Record<CalendarView, string> = {
  day: "jour",
  three: "3 jours",
  week: "semaine",
  month: "mois",
  agenda: "mois",
};

/** Period after "précédent" or "suivant": `Mois suivant`. */
export function periodName(view: CalendarView) {
  return periodNames[view];
}

/** Buttons that move by one period. */
export function stepLabel(view: CalendarView, direction: number) {
  if (view === "three")
    return direction < 0 ? "3 jours précédents" : "3 jours suivants";
  const name = periodNames[view];
  const after = direction < 0 ? "précédent" : "suivant";
  // Jour and mois are masculine, semaine is feminine.
  const word = view === "week" ? `${after}e` : after;
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${word}`;
}

/** Period at the end of a sentence: "Rien de prévu cette semaine". */
export function thisPeriod(view: CalendarView) {
  if (view === "three") return "ces 3 jours";
  if (view === "day") return "ce jour-là";
  if (view === "week") return "cette semaine";
  return "ce mois-ci";
}

/** Heading of the period shown: a day, a range of days or a month. */
export function viewTitle(view: CalendarView, anchor: Date, range: DateRange) {
  return periodTitle(unitOf(view), anchor, range);
}
