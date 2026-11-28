import * as React from "react";
import type { Calendar } from "@opensuite/contracts";
import { useState } from "react";
import { Icon } from "../ui/icons.tsx";
import { vars } from "./css-vars.ts";
import { formatLongDate, formatMonth, formatWeekday } from "./format.ts";
import {
  dayKey,
  rangeDays,
  sameDay,
  viewRange,
  type DateRange,
} from "./model.ts";

/** Month grid to pick a day; the shown period is highlighted. */
export function MiniMonth({
  anchor,
  range,
  monthOnly,
  today,
  firstDay,
  onPick,
}: {
  anchor: Date;
  range: DateRange;
  monthOnly: boolean;
  today: Date;
  firstDay: number;
  onPick: (day: Date) => void;
}) {
  const [month, setMonth] = useState(
    () => new Date(anchor.getFullYear(), anchor.getMonth(), 1),
  );
  const days = rangeDays(viewRange("month", month, firstDay));
  const step = (direction: number) =>
    setMonth(new Date(month.getFullYear(), month.getMonth() + direction, 1));
  return (
    <div className="cal-mini">
      <div className="cal-mini-head">
        <span className="cal-mini-title" aria-live="polite">
          {formatMonth(month)}
        </span>
        <button
          type="button"
          aria-label="Mois précédent"
          onClick={() => step(-1)}
        >
          <Icon name="chevronLeft" size={16} />
        </button>
        <button type="button" aria-label="Mois suivant" onClick={() => step(1)}>
          <Icon name="chevronRight" size={16} />
        </button>
      </div>
      <div className="cal-mini-grid">
        {days.slice(0, 7).map((day) => (
          <span
            key={`w${String(day.getDay())}`}
            className="cal-mini-weekday"
            aria-hidden="true"
          >
            {formatWeekday(day, "narrow")}
          </span>
        ))}
        {days.map((day) => {
          const selected =
            day >= range.start &&
            day < range.end &&
            (!monthOnly || day.getMonth() === anchor.getMonth());
          const isToday = sameDay(day, today);
          return (
            <button
              key={dayKey(day)}
              type="button"
              data-nav
              className="cal-mini-day"
              data-outside={day.getMonth() !== month.getMonth() || undefined}
              data-selected={selected || undefined}
              data-today={isToday || undefined}
              aria-current={isToday ? "date" : undefined}
              aria-pressed={sameDay(day, anchor)}
              aria-label={formatLongDate(day, true)}
              onClick={() => onPick(day)}
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CalendarToggle({
  calendar,
  shown,
  onToggle,
  onOnly,
}: {
  calendar: Calendar;
  shown: boolean;
  onToggle: () => void;
  onOnly: () => void;
}) {
  return (
    <li className="cal-list-row">
      <label className="cal-list-item">
        <input
          type="checkbox"
          className="cal-list-input"
          checked={shown}
          onChange={onToggle}
        />
        <span
          className="cal-list-box"
          aria-hidden="true"
          style={vars({ "--chip": calendar.color })}
          data-checked={shown || undefined}
        >
          {shown && <Icon name="check" size={12} strokeWidth={3} />}
        </span>
        <span className="cal-list-name">{calendar.name}</span>
      </label>
      <button
        type="button"
        className="cal-list-only"
        aria-label={`Afficher uniquement ${calendar.name}`}
        title="Afficher uniquement cet agenda"
        onClick={onOnly}
      >
        <Icon name="filter" size={14} />
      </button>
    </li>
  );
}

/** The user's calendars, each with a visibility checkbox in its color. */
export function CalendarList({
  calendars,
  loading,
  failed,
  hidden,
  onToggle,
  onOnly,
  onCreate,
  onRetry,
}: {
  calendars: Calendar[];
  loading: boolean;
  failed: boolean;
  hidden: Set<string>;
  onToggle: (id: string) => void;
  onOnly: (id: string) => void;
  onCreate: () => void;
  onRetry: () => void;
}) {
  return (
    <>
      <div className="shell-nav-heading cal-list-heading">
        <span>Mes agendas</span>
        <button
          type="button"
          aria-label="Créer un agenda"
          title="Créer un agenda"
          onClick={onCreate}
        >
          <Icon name="plus" size={16} />
        </button>
      </div>
      {loading ? (
        <div className="cal-list-skeleton" aria-hidden="true">
          <span />
          <span />
        </div>
      ) : failed ? (
        <p className="cal-list-error">
          Agendas indisponibles.{" "}
          <button type="button" className="cal-link" onClick={onRetry}>
            Réessayer
          </button>
        </p>
      ) : (
        <ul className="cal-list" aria-label="Mes agendas">
          {calendars.map((calendar) => (
            <CalendarToggle
              key={calendar.id}
              calendar={calendar}
              shown={!hidden.has(calendar.id)}
              onToggle={() => onToggle(calendar.id)}
              onOnly={() => onOnly(calendar.id)}
            />
          ))}
        </ul>
      )}
    </>
  );
}
