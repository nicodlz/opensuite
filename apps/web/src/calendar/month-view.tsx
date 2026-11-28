import * as React from "react";
import type { CalendarEvent } from "@opensuite/contracts";
import {
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { vars } from "./css-vars.ts";
import { titleOf } from "./events.ts";
import { EventChip } from "./event-chips.tsx";
import { formatDayMonth, formatLongDate, formatWeekday } from "./format.ts";
import { Pager } from "./gestures/pager.tsx";
import {
  addDays,
  dayKey,
  eventEnd,
  hiddenCounts,
  isSpanning,
  sameDay,
  shiftDays,
  spanLanes,
  type EventTiming,
} from "./model.ts";
import { cellAt, onTap, trackPointer, useClickGuard } from "./pointer.ts";
import {
  dragOverride,
  periodAt,
  withTiming,
  type GridDrag,
  type Paging,
  type Period,
  type Periods,
  type ViewProps,
} from "./view-types.ts";

type PanelProps = ViewProps & {
  period: Period;
  capacity: number;
  preview: boolean;
};

function useMonthDrag(
  bodyRef: React.RefObject<HTMLDivElement | null>,
  onChange: ViewProps["onChange"],
  onOpen: ViewProps["onOpen"],
) {
  const [drag, setDrag] = useState<GridDrag | null>(null);
  const guard = useClickGuard();
  function start(down: ReactPointerEvent<HTMLElement>, event: CalendarEvent) {
    if (down.button !== 0) return;
    const grab = cellAt(bodyRef.current, down.clientX, down.clientY, 7, 6);
    if (grab === null) return;
    let timing: EventTiming | null = null;
    trackPointer(down, {
      move: (pointer) => {
        const cell = cellAt(
          bodyRef.current,
          pointer.clientX,
          pointer.clientY,
          7,
          6,
        );
        if (cell === null) return;
        timing = shiftDays(event, cell - grab);
        setDrag({ mode: "move", event, timing });
      },
      end: (_pointer, dragged) => {
        setDrag(null);
        if (!dragged) return;
        guard.arm();
        if (timing && timing.start !== event.start) onChange(event, timing);
      },
      cancel: () => setDrag(null),
    });
  }
  function open(event: CalendarEvent, element: HTMLElement) {
    if (guard.blocked()) return;
    onOpen(event, element.getBoundingClientRect());
  }
  return { drag, start, open };
}

function MonthCell({
  props,
  day,
  index,
  month,
}: {
  props: PanelProps;
  day: Date;
  index: number;
  month: number;
}) {
  const today = sameDay(day, props.now);
  return (
    <div
      className="cal-month-cell"
      data-outside={day.getMonth() !== month || undefined}
      data-today={today || undefined}
      style={{ gridColumn: index + 1 }}
      onPointerDown={(down) => {
        if (props.preview || props.blockCreate()) return;
        onTap(down, (element) =>
          props.onCreate(
            day,
            addDays(day, 1),
            true,
            element.getBoundingClientRect(),
          ),
        );
      }}
    >
      <button
        type="button"
        className="cal-month-day"
        tabIndex={props.preview ? -1 : undefined}
        aria-label={`${formatLongDate(day)}${today ? ", aujourd’hui" : ""}. Afficher la journée`}
        aria-current={today ? "date" : undefined}
        onClick={(click) => {
          click.stopPropagation();
          props.onPickDay(day);
        }}
      >
        {day.getDate() === 1 ? formatDayMonth(day) : day.getDate()}
      </button>
      {props.loading && index % 3 === 1 && (
        <span className="cal-skeleton cal-skeleton-bar" aria-hidden="true" />
      )}
    </div>
  );
}

function MonthWeek({
  props,
  week,
  month,
  drag,
}: {
  props: PanelProps;
  week: Date[];
  month: number;
  drag: ReturnType<typeof useMonthDrag>;
}) {
  const { capacity, preview, colors, draft, selectedId, now } = props;
  const start = week[0] ?? now;
  const shown = withTiming(props.period.events, dragOverride(drag.drag));
  const { items, lanes } = spanLanes(shown, start, 7);
  const visibleLanes = lanes > capacity ? capacity - 1 : lanes;
  const hidden = hiddenCounts(items, 7, visibleLanes);
  const draftItem =
    draft && !preview ? spanLanes([draft], start, 7).items[0] : undefined;
  return (
    <div className="cal-month-week" style={vars({ "--capacity": capacity })}>
      {week.map((day, index) => (
        <MonthCell
          key={dayKey(day)}
          props={props}
          day={day}
          index={index}
          month={month}
        />
      ))}
      {items
        .filter((item) => item.lane < visibleLanes)
        .map((item) => (
          <EventChip
            key={item.event.id}
            event={item.event}
            colors={colors}
            variant={isSpanning(item.event) ? "bar" : "dot"}
            state={{
              selected: selectedId === item.event.id,
              dragging:
                drag.drag?.mode === "move" &&
                drag.drag.event.id === item.event.id,
              preview,
              past: eventEnd(item.event) <= now,
            }}
            className={`${item.startsBefore ? "cut-start" : ""} ${item.endsAfter ? "cut-end" : ""}`}
            style={{
              gridColumn: `${String(item.startColumn + 1)} / ${String(item.endColumn + 1)}`,
              gridRow: item.lane + 2,
            }}
            onOpen={drag.open}
            onPointerDown={
              preview ? undefined : (down) => drag.start(down, item.event)
            }
          />
        ))}
      {hidden.map((count, index) => {
        const day = week[index];
        return count > 0 && day ? (
          <button
            key={dayKey(day)}
            type="button"
            className="cal-more"
            tabIndex={preview ? -1 : undefined}
            style={{ gridColumn: index + 1, gridRow: visibleLanes + 2 }}
            aria-label={`${String(count)} autres événements`}
            onClick={(click) =>
              props.onMore(day, click.currentTarget.getBoundingClientRect())
            }
          >
            +{count}
            <span className="cal-more-word"> de plus</span>
          </button>
        ) : null;
      })}
      {draftItem && draft && (
        <div
          className="cal-event cal-event-bar cal-draft"
          aria-hidden="true"
          style={{
            gridColumn: `${String(draftItem.startColumn + 1)} / ${String(draftItem.endColumn + 1)}`,
            gridRow: Math.min(visibleLanes, capacity - 1) + 2,
          }}
        >
          <span className="cal-event-title">{titleOf(draft)}</span>
        </div>
      )}
    </div>
  );
}

function MonthPanel(props: PanelProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const drag = useMonthDrag(bodyRef, props.onChange, props.onOpen);
  const { days } = props.period;
  const month = (days[10] ?? props.now).getMonth();
  const weeks = Array.from({ length: 6 }, (_, index) =>
    days.slice(index * 7, index * 7 + 7),
  );
  return (
    <div className="cal-month-body" ref={bodyRef}>
      {weeks.map((week) => (
        <MonthWeek
          key={dayKey(week[0] ?? props.now)}
          props={props}
          week={week}
          month={month}
          drag={drag}
        />
      ))}
    </div>
  );
}

/** Six weeks around the month; swiping changes the month on phones. */
export function MonthView({
  periods,
  paging,
  ...props
}: ViewProps & { periods: Periods; paging: Paging }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [capacity, setCapacity] = useState(4);
  useLayoutEffect(() => {
    const element = frameRef.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(() => {
      const row = element.clientHeight / 6;
      const lane = window.matchMedia("(pointer: coarse)").matches ? 20 : 22;
      setCapacity(Math.max(1, Math.floor((row - 28) / lane)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="cal-month">
      <div className="cal-month-weekdays" aria-hidden="true">
        {periods.current.days.slice(0, 7).map((day) => (
          <span key={day.getDay()}>{formatWeekday(day, "short")}</span>
        ))}
      </div>
      <div className="cal-month-frame" ref={frameRef}>
        <Pager
          neighbors={paging.neighbors}
          onStep={paging.onStep}
          handle={paging.pager}
          render={(offset) => {
            const period = periodAt(periods, offset);
            return period ? (
              <MonthPanel
                {...props}
                period={period}
                capacity={capacity}
                preview={offset !== 0}
              />
            ) : null;
          }}
        />
      </div>
    </div>
  );
}
