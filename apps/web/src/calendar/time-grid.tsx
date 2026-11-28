import * as React from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../ui/icons.tsx";
import { useLatest } from "./use-latest.ts";
import { vars } from "./css-vars.ts";
import { formatHour, timeZoneLabel } from "./format.ts";
import { Pager } from "./gestures/pager.tsx";
import { usePinchZoom } from "./gestures/pinch.ts";
import { sameDay, wallMinutes } from "./model.ts";
import { allDayRows, collapsedLanes, TimePanel } from "./time-panel.tsx";
import {
  periodAt,
  type Paging,
  type Periods,
  type ViewProps,
} from "./view-types.ts";

/**
 * The scrolling time grid. It takes keyboard focus so that arrow keys scroll
 * it even on a day without events to tab to.
 */
function useGridScroller(
  hour: number,
  loading: boolean,
  days: Date[],
  now: Date,
) {
  const ref = useRef<HTMLDivElement>(null);
  // Start at 07:00, or just above the current time when today is visible.
  const [initialMinute] = useState(() =>
    days.some((day) => sameDay(day, now))
      ? Math.max(7 * 60, wallMinutes(now) - 120)
      : 7 * 60,
  );
  const autoScrolled = useRef<number | null>(null);
  // The hour height only changes by pinching, which keeps its own place.
  const hourRef = useLatest(hour);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Repeat once the first events arrive unless the user has scrolled.
    if (
      autoScrolled.current !== null &&
      element.scrollTop !== autoScrolled.current
    )
      return;
    element.scrollTop = Math.max(
      0,
      (initialMinute * hourRef.current) / 60 - 12,
    );
    // Once events are loaded the position belongs to the user.
    autoScrolled.current = loading ? element.scrollTop : -1;
    // React leaves attributes it did not render in place: a focusable group
    // so that arrow keys scroll a day without events to tab to.
    element.tabIndex = 0;
    element.setAttribute("role", "group");
    element.setAttribute("aria-label", "Événements par heure");
  }, [initialMinute, loading, hourRef]);
  return ref;
}

function Gutter({
  first,
  rows,
  expandable,
  expanded,
  onExpand,
}: {
  first: Date;
  rows: number;
  expandable: boolean;
  expanded: boolean;
  onExpand: () => void;
}) {
  return (
    <div className="cal-gutter" style={vars({ "--rows": rows })}>
      <div className="cal-corner">
        <span className="cal-zone">{timeZoneLabel(first)}</span>
        <span className="cal-allday-label">
          {expandable && (
            <button
              type="button"
              className="cal-allday-toggle"
              aria-expanded={expanded}
              aria-label={
                expanded
                  ? "Afficher moins d’événements sur la journée"
                  : "Afficher tous les événements sur la journée"
              }
              onClick={onExpand}
            >
              <Icon name="chevronDown" size={16} />
            </button>
          )}
        </span>
      </div>
      <div className="cal-hours" aria-hidden="true">
        {Array.from({ length: 23 }, (_, index) => (
          <span key={index} style={vars({ "--hour-index": index + 1 })}>
            {formatHour(index + 1)}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Day, three-day and week views: an hour gutter, then the current period
 * between its neighbors (see Pager), all in one vertical scroll so that a
 * swipe keeps the time of day in place. Pinching changes the hour height.
 */
export function TimeGrid({
  periods,
  paging,
  hour,
  onHour,
  ...props
}: ViewProps & {
  periods: Periods;
  paging: Paging;
  hour: number;
  onHour: (hour: number) => void;
}) {
  const { days } = periods.current;
  const scrollRef = useGridScroller(hour, props.loading, days, props.now);
  usePinchZoom(scrollRef, hour, onHour);
  const [expanded, setExpanded] = useState(false);
  const rows = allDayRows(periods.current, expanded);
  const expandable =
    expanded || allDayRows(periods.current, true) > collapsedLanes + 1;
  const first = days[0] ?? props.now;
  return (
    <div
      className="cal-scroll"
      ref={scrollRef}
      style={vars({ "--cal-hour": `${String(hour)}px`, "--rows": rows })}
    >
      <div className="cal-frame">
        <Gutter
          first={first}
          rows={rows}
          expandable={expandable}
          expanded={expanded}
          onExpand={() => setExpanded((value) => !value)}
        />
        <Pager
          neighbors={paging.neighbors}
          onStep={paging.onStep}
          handle={paging.pager}
          render={(offset) => {
            const period = periodAt(periods, offset);
            return period ? (
              <TimePanel
                {...props}
                period={period}
                hour={hour}
                rows={rows}
                preview={offset !== 0}
                scroll={scrollRef}
                onExpand={() => setExpanded(true)}
              />
            ) : null;
          }}
        />
      </div>
    </div>
  );
}
