import * as React from "react";
import type { CalendarEvent } from "@opensuite/contracts";
import { useMemo, useRef } from "react";
import { vars } from "./css-vars.ts";
import { titleOf } from "./events.ts";
import { EventChip, TimedChip } from "./event-chips.tsx";
import { formatLongDate, formatTime, formatWeekday } from "./format.ts";
import {
  addDays,
  dateAtMinutes,
  dayKey,
  eventEnd,
  eventStart,
  hiddenCounts,
  isSpanning,
  layoutColumns,
  sameDay,
  spanLanes,
  timedSegments,
  wallMinutes,
  type TimedSegment,
} from "./model.ts";
import { onTap } from "./pointer.ts";
import { useTimeDrags } from "./time-drags.ts";
import {
  dragOverride,
  withTiming,
  type Period,
  type ViewProps,
} from "./view-types.ts";

/** Lanes of all-day events shown before "+N" when the row is collapsed. */
export const collapsedLanes = 2;

/** Rows the all-day area needs for `period`, collapsed unless `expanded`. */
export function allDayRows(period: Period, expanded: boolean) {
  const first = period.days[0];
  if (!first) return 1;
  const { items, lanes } = spanLanes(
    period.events.filter(isSpanning),
    first,
    period.days.length,
  );
  if (expanded || lanes <= collapsedLanes + 1) return Math.max(1, lanes);
  const hidden = hiddenCounts(items, period.days.length, collapsedLanes);
  return collapsedLanes + (hidden.some(Boolean) ? 1 : 0);
}

type Drags = ReturnType<typeof useTimeDrags>;
type PanelProps = ViewProps & {
  period: Period;
  hour: number;
  /** Rows of the all-day area shared by every period on screen. */
  rows: number;
  /** A neighbor shown during a swipe: drawn only. */
  preview: boolean;
  onExpand: () => void;
  scroll: React.RefObject<HTMLElement | null>;
};

function DayHeads({
  days,
  now,
  preview,
  onPickDay,
}: {
  days: Date[];
  now: Date;
  preview: boolean;
  onPickDay: (day: Date) => void;
}) {
  return (
    <div className="cal-dayheads">
      {days.map((day) => {
        const today = sameDay(day, now);
        const content = (
          <>
            <span className="cal-dayhead-weekday">
              {formatWeekday(day, "short")}
            </span>
            <span className="cal-dayhead-number">{day.getDate()}</span>
          </>
        );
        return days.length > 1 && !preview ? (
          <button
            key={dayKey(day)}
            type="button"
            className="cal-dayhead"
            data-today={today || undefined}
            aria-label={`${formatLongDate(day)}${today ? ", aujourd’hui" : ""}. Afficher la journée`}
            aria-current={today ? "date" : undefined}
            onClick={() => onPickDay(day)}
          >
            {content}
          </button>
        ) : (
          <div
            key={dayKey(day)}
            className="cal-dayhead"
            data-today={today || undefined}
            aria-current={today ? "date" : undefined}
          >
            {content}
          </div>
        );
      })}
    </div>
  );
}

function AllDayRow({
  props,
  events,
  drags,
  allDayRef,
}: {
  props: PanelProps;
  events: CalendarEvent[];
  drags: Drags;
  allDayRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { period, rows, preview, now, colors, draft, selectedId } = props;
  const { days } = period;
  const count = days.length;
  const first = days[0] ?? now;
  const spanning = spanLanes(events.filter(isSpanning), first, count);
  const lanes = spanning.lanes > rows ? rows - 1 : rows;
  const hidden = hiddenCounts(spanning.items, count, lanes);
  const draftSpan =
    draft && isSpanning(draft) && !preview
      ? spanLanes([draft], first, count).items[0]
      : undefined;
  const { drag } = drags;
  return (
    <div className="cal-allday" ref={allDayRef}>
      {days.map((day, index) => (
        <div
          key={dayKey(day)}
          className="cal-allday-cell"
          data-today={(count > 1 && sameDay(day, now)) || undefined}
          style={{ gridColumn: index + 1 }}
          onPointerDown={(down) => {
            if (preview || props.blockCreate()) return;
            onTap(down, (element) =>
              props.onCreate(
                day,
                addDays(day, 1),
                true,
                element.getBoundingClientRect(),
              ),
            );
          }}
        />
      ))}
      {spanning.items
        .filter((item) => item.lane < lanes)
        .map((item) => (
          <EventChip
            key={item.event.id}
            event={item.event}
            colors={colors}
            variant="bar"
            state={{
              selected: selectedId === item.event.id,
              dragging:
                drag?.mode === "move" && drag.event.id === item.event.id,
              preview,
              past: eventEnd(item.event) <= now,
            }}
            className={`${item.startsBefore ? "cut-start" : ""} ${item.endsAfter ? "cut-end" : ""}`}
            style={{
              gridColumn: `${String(item.startColumn + 1)} / ${String(item.endColumn + 1)}`,
              gridRow: item.lane + 1,
            }}
            onOpen={drags.open}
            onPointerDown={
              preview
                ? undefined
                : (down) => drags.startDayMove(down, item.event)
            }
          />
        ))}
      {hidden.map((hiddenCount, index) =>
        hiddenCount > 0 ? (
          <button
            key={dayKey(days[index] ?? first)}
            type="button"
            className="cal-more"
            tabIndex={preview ? -1 : undefined}
            style={{ gridColumn: index + 1, gridRow: lanes + 1 }}
            aria-label={`${String(hiddenCount)} autres événements sur la journée`}
            onClick={props.onExpand}
          >
            +{hiddenCount}
          </button>
        ) : null,
      )}
      {draftSpan && draft && (
        <div
          className="cal-event cal-event-bar cal-draft"
          aria-hidden="true"
          style={{
            gridColumn: `${String(draftSpan.startColumn + 1)} / ${String(draftSpan.endColumn + 1)}`,
            gridRow: 1,
          }}
        >
          <span className="cal-event-title">{titleOf(draft)}</span>
        </div>
      )}
    </div>
  );
}

type Placed = TimedSegment & { column: number; columns: number; span: number };

function DayColumn({
  props,
  day,
  index,
  segments,
  drafts,
  drags,
}: {
  props: PanelProps;
  day: Date;
  index: number;
  segments: Placed[];
  drafts: TimedSegment[];
  drags: Drags;
}) {
  const { now, colors, hour, preview, selectedId, draft, period } = props;
  const { drag } = drags;
  const today = sameDay(day, now);
  return (
    <div
      className="cal-column"
      data-today={(period.days.length > 1 && today) || undefined}
      data-weekend={day.getDay() === 0 || day.getDay() === 6 || undefined}
    >
      {props.loading && index % 2 === 0 && (
        <div
          className="cal-skeleton"
          aria-hidden="true"
          style={vars({
            "--start": (9 + (index % 3)) * 60,
            "--length": 60 * (1 + (index % 2)),
          })}
        />
      )}
      {segments.map((segment) => (
        <TimedChip
          key={`${segment.event.id}-${String(segment.day)}`}
          segment={segment}
          colors={colors}
          hour={hour}
          state={{
            selected: selectedId === segment.event.id,
            dragging:
              drag?.mode === "move" && drag.event.id === segment.event.id,
            armed: drags.armed === segment.event.id,
            preview,
            past: eventEnd(segment.event) <= now,
          }}
          onOpen={drags.open}
          onMove={(down) => {
            if (!preview) drags.startMove(down, segment.event, "move");
          }}
          onResize={(down) => drags.startMove(down, segment.event, "resize")}
        />
      ))}
      {drag?.mode === "create" && drag.day === index && (
        <div
          className="cal-event cal-draft"
          aria-hidden="true"
          style={vars({
            "--start": drag.from,
            "--length": drag.to - drag.from,
          })}
        >
          <span className="cal-event-time">
            {formatTime(dateAtMinutes(day, drag.from))} –{" "}
            {formatTime(dateAtMinutes(day, drag.to))}
          </span>
        </div>
      )}
      {drafts.map((segment) => (
        <div
          key="draft"
          className="cal-event cal-draft"
          aria-hidden="true"
          style={vars({
            "--start": segment.startMinute,
            "--length": segment.endMinute - segment.startMinute,
          })}
        >
          <span className="cal-event-title">{draft ? titleOf(draft) : ""}</span>
          <span className="cal-event-time">
            {formatTime(eventStart(segment.event))} –{" "}
            {formatTime(eventEnd(segment.event))}
          </span>
        </div>
      ))}
      {today && (
        <div
          className="cal-now"
          aria-hidden="true"
          style={vars({ "--start": wallMinutes(now) })}
        />
      )}
    </div>
  );
}

/** Day headings, all-day events and the hours of one period. */
export function TimePanel(props: PanelProps) {
  const { period, hour, rows, preview, draft } = props;
  const { days } = period;
  const columnsRef = useRef<HTMLDivElement>(null);
  const allDayRef = useRef<HTMLDivElement>(null);
  const drags = useTimeDrags(
    days,
    hour,
    { scroll: props.scroll, columns: columnsRef, allDay: allDayRef },
    props,
  );
  const shown = withTiming(period.events, dragOverride(drags.drag));
  const segments = useMemo(() => timedSegments(shown, days), [shown, days]);
  const byDay = useMemo(
    () =>
      days.map((_, index) =>
        layoutColumns(
          segments.filter((segment) => segment.day === index),
          (22 * 60) / hour,
        ),
      ),
    [segments, days, hour],
  );
  const drafts =
    draft && !isSpanning(draft) && !preview ? timedSegments([draft], days) : [];
  return (
    <div
      className="cal-time-panel"
      style={vars({ "--days": days.length, "--rows": rows })}
    >
      <div className="cal-head">
        <DayHeads
          days={days}
          now={props.now}
          preview={preview}
          onPickDay={props.onPickDay}
        />
        <AllDayRow
          props={props}
          events={shown}
          drags={drags}
          allDayRef={allDayRef}
        />
      </div>
      <div
        className="cal-columns"
        ref={columnsRef}
        onPointerDown={preview ? undefined : drags.startCreate}
      >
        {days.map((day, index) => (
          <DayColumn
            key={dayKey(day)}
            props={props}
            day={day}
            index={index}
            segments={byDay[index] ?? []}
            drafts={drafts.filter((segment) => segment.day === index)}
            drags={drags}
          />
        ))}
      </div>
    </div>
  );
}
