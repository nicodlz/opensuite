import * as React from "react";
import type { CalendarEvent } from "@opensuite/contracts";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Icon } from "../ui/icons.tsx";
import { vars, type CSSVars } from "./css-vars.ts";
import { eventLabel, titleOf, type Colors } from "./events.ts";
import { formatTime } from "./format.ts";
import { eventEnd, eventStart, type TimedSegment } from "./model.ts";

export type ChipState = {
  selected?: boolean;
  dragging?: boolean;
  /** Picked up by a long press on a touch screen: shows the resize handle. */
  armed?: boolean;
  /** A neighbor period drawn beside the current one: not focusable. */
  preview?: boolean;
  /** Ended before now; drawn lighter like other calendars do. */
  past?: boolean;
};

function chipClass(base: string, state: ChipState, extra = "") {
  return [
    "cal-event",
    base,
    state.selected && "selected",
    state.dragging && "dragging",
    state.armed && "armed",
    state.past && "past",
    extra,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Identity attributes that focus requests and tests look for. */
function identity(event: CalendarEvent, preview: boolean | undefined) {
  return preview
    ? {}
    : { "data-series": event.seriesId, "data-start": event.start };
}

const noState: ChipState = {};

type Segment = TimedSegment & { column: number; columns: number; span: number };

/** An event in the time grid, placed with CSS variables (see grid.css). */
export function TimedChip({
  segment,
  colors,
  hour,
  state,
  onOpen,
  onMove,
  onResize,
}: {
  segment: Segment;
  colors: Colors;
  /** Pixels per hour: short events show their time on the title line. */
  hour: number;
  state: ChipState;
  onOpen: (event: CalendarEvent, element: HTMLElement) => void;
  onMove: (down: ReactPointerEvent<HTMLElement>) => void;
  onResize: (down: ReactPointerEvent<HTMLElement>) => void;
}) {
  const { event, startMinute, endMinute, column, columns, span } = segment;
  const height = ((endMinute - startMinute) * hour) / 60;
  const compact = height < 38;
  const start = eventStart(event);
  const end = eventEnd(event);
  const time = segment.startsBefore
    ? `jusqu’à ${formatTime(end)}`
    : compact
      ? formatTime(start)
      : `${formatTime(start)} – ${formatTime(end)}`;
  const color = colors(event.calendarId);
  const style: CSSVars = {
    "--start": startMinute,
    "--length": endMinute - startMinute,
    "--left": column / columns,
    "--width": span / columns,
    "--chip": color.background,
    "--chip-text": color.color,
  };
  return (
    <button
      type="button"
      className={chipClass("cal-event-timed", state, compact ? "compact" : "")}
      style={style}
      tabIndex={state.preview ? -1 : undefined}
      aria-label={eventLabel(event, color.name)}
      {...identity(event, state.preview)}
      onClick={(click) => onOpen(event, click.currentTarget)}
      onPointerDown={onMove}
      onContextMenu={(menu) => menu.preventDefault()}
    >
      <span className="cal-event-title">
        {event.recurrence !== "none" && <Icon name="repeat" size={11} />}
        {titleOf(event)}
        {compact && <span className="cal-event-inline-time">, {time}</span>}
      </span>
      {!compact && <span className="cal-event-time">{time}</span>}
      {!compact && event.location && height > 56 && (
        <span className="cal-event-location">{event.location}</span>
      )}
      {!segment.endsAfter && !state.preview && (
        <span
          className="cal-event-resize"
          aria-hidden="true"
          onPointerDown={(down) => {
            // Fingers resize only an event picked up by a long press; a
            // press elsewhere on the event moves it.
            if (down.pointerType === "touch" && !state.armed) return;
            onResize(down);
          }}
        />
      )}
    </button>
  );
}

/** An all-day bar, or a dot and a time for a timed event in the month. */
export function EventChip({
  event,
  colors,
  variant,
  state = noState,
  className = "",
  style,
  onOpen,
  onPointerDown,
}: {
  event: CalendarEvent;
  colors: Colors;
  variant: "bar" | "dot";
  state?: ChipState;
  className?: string;
  style?: CSSVars;
  onOpen: (event: CalendarEvent, element: HTMLElement) => void;
  onPointerDown?: ((down: ReactPointerEvent<HTMLElement>) => void) | undefined;
}) {
  const color = colors(event.calendarId);
  return (
    <button
      type="button"
      className={chipClass(`cal-event-${variant}`, state, className)}
      style={vars({
        ...style,
        "--chip": color.background,
        "--chip-text": color.color,
      })}
      tabIndex={state.preview ? -1 : undefined}
      aria-label={eventLabel(event, color.name)}
      {...identity(event, state.preview)}
      onClick={(click) => onOpen(event, click.currentTarget)}
      onPointerDown={onPointerDown}
      onContextMenu={(menu) => menu.preventDefault()}
    >
      {variant === "dot" && <span className="cal-dot" aria-hidden="true" />}
      {variant === "dot" && (
        <span className="cal-event-time">{formatTime(eventStart(event))}</span>
      )}
      <span className="cal-event-title">
        {event.recurrence !== "none" && variant === "bar" && (
          <Icon name="repeat" size={11} />
        )}
        {titleOf(event)}
      </span>
    </button>
  );
}
