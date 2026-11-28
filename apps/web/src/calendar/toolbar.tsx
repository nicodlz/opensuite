import * as React from "react";
import { useRef } from "react";
import { Icon } from "../ui/icons.tsx";
import { usePullDown } from "./gestures/pull-down.ts";
import { calendarViews, type CalendarView } from "./model.ts";
import { stepLabel, viewLabel } from "./views.ts";

const viewKeys: Record<CalendarView, string> = {
  day: "D",
  week: "W",
  month: "M",
  agenda: "A",
};

/** Today, previous and next period, the period's title and the views. */
export function CalendarToolbar({
  view,
  compact,
  title,
  syncing,
  onToday,
  onStep,
  onView,
}: {
  view: CalendarView;
  /** A phone, where the week shows three days. */
  compact: boolean;
  title: string;
  /** Events are refreshing in the background. */
  syncing: boolean;
  onToday: () => void;
  onStep: (direction: number) => void;
  onView: (view: CalendarView) => void;
}) {
  return (
    <div className="cal-toolbar">
      <button
        type="button"
        className="cal-today"
        onClick={onToday}
        title="Aujourd’hui (T)"
      >
        Aujourd’hui
      </button>
      <div className="cal-nav">
        {[-1, 1].map((direction) => (
          <button
            key={direction}
            type="button"
            className="cal-icon-button"
            aria-label={stepLabel(view, compact, direction)}
            title={`${stepLabel(view, compact, direction)} (${direction < 0 ? "K" : "J"})`}
            onClick={() => onStep(direction)}
          >
            <Icon name={direction < 0 ? "chevronLeft" : "chevronRight"} />
          </button>
        ))}
      </div>
      <h1 className="cal-title" aria-live="polite">
        {title}
      </h1>
      {syncing && (
        <output className="cal-sync">
          <span className="visually-hidden">Mise à jour</span>
        </output>
      )}
      <fieldset className="cal-views">
        <legend className="visually-hidden">Affichage</legend>
        {calendarViews.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={view === item}
            title={`${viewLabel(item, compact)} (${viewKeys[item]})`}
            onClick={() => onView(item)}
          >
            {viewLabel(item, compact)}
          </button>
        ))}
      </fieldset>
    </div>
  );
}

/**
 * Phone app bar title, in the shell's top bar: the period, which opens the
 * month to pick a day, as in mobile calendars.
 */
export function PhoneTitle({
  title,
  label,
  expanded,
  syncing,
  onToggle,
}: {
  /** The month shown in the bar. */
  title: string;
  /** The full period, for assistive technology. */
  label: string;
  expanded: boolean;
  syncing: boolean;
  onToggle: (open: boolean) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  // Pulling the title down opens the month, as in mobile calendars.
  usePullDown(
    button,
    () => document.getElementById("cal-phone-month"),
    expanded,
    onToggle,
  );
  return (
    <div className="cal-phone-title">
      <button
        ref={button}
        type="button"
        className="cal-phone-period"
        aria-expanded={expanded}
        aria-controls="cal-phone-month"
        onClick={() => onToggle(!expanded)}
      >
        <h1 aria-live="polite">
          <span aria-hidden="true">{title}</span>
          <span className="visually-hidden">{label}</span>
        </h1>
        <Icon name="chevronDown" size={18} />
      </button>
      {syncing && (
        <output className="cal-sync">
          <span className="visually-hidden">Mise à jour</span>
        </output>
      )}
    </div>
  );
}

/** Phone app bar actions: search, and today with its date in the icon. */
export function PhoneActions({
  today,
  onSearch,
  onToday,
}: {
  today: Date;
  onSearch: () => void;
  onToday: () => void;
}) {
  return (
    <>
      <button
        type="button"
        className="shell-icon-button cal-bar-button"
        aria-label="Rechercher des événements"
        onClick={onSearch}
      >
        <Icon name="search" />
      </button>
      <button
        type="button"
        className="shell-icon-button cal-bar-button cal-today-icon"
        aria-label="Aujourd’hui"
        onClick={onToday}
      >
        <span aria-hidden="true">{today.getDate()}</span>
      </button>
    </>
  );
}
