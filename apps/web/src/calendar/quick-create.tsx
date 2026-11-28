import * as React from "react";
import type {
  Calendar,
  CalendarEvent,
  EventContent,
} from "@opensuite/contracts";
import { useId, useState } from "react";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icons.tsx";
import { eventsOn } from "./agenda.tsx";
import { CalendarSelect } from "./editor-fields.tsx";
import { EventChip } from "./event-chips.tsx";
import type { Colors } from "./events.ts";
import { formatEventRange, formatLongDate } from "./format.ts";
import { eventEnd, isSpanning } from "./model.ts";
import { Popover } from "./popover.tsx";

/** Title and calendar for a new event at the selected time. */
export function QuickCreate({
  content,
  rect,
  calendars,
  fallbackCalendarId,
  onClose,
  onSave,
  onMore,
}: {
  content: EventContent;
  rect: DOMRect;
  calendars: Calendar[];
  /** Used while no calendar was chosen, e.g. when calendars load late. */
  fallbackCalendarId: string;
  onClose: () => void;
  onSave: (content: EventContent) => void;
  onMore: (content: EventContent) => void;
}) {
  const titleId = useId();
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState(content.calendarId);
  const calendarId = picked || fallbackCalendarId;
  const current = { ...content, title: title.trim(), calendarId };
  return (
    <Popover
      rect={rect}
      labelledBy={titleId}
      onClose={onClose}
      className="cal-quick"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave(current);
        }}
      >
        <div className="cal-popover-tools" data-sheet-grip>
          <h2 id={titleId} className="cal-quick-heading">
            Nouvel événement
          </h2>
          <button
            type="button"
            className="cal-icon-button"
            aria-label="Fermer"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        <input
          data-autofocus
          className="cal-quick-title"
          aria-label="Titre"
          placeholder="Ajouter un titre"
          enterKeyHint="done"
          value={title}
          maxLength={500}
          onChange={(event) => setTitle(event.target.value)}
        />
        <p className="cal-quick-when">
          <Icon name="clock" />
          <span>{formatEventRange(content)}</span>
        </p>
        <CalendarSelect
          className="cal-quick-calendar"
          calendars={calendars}
          value={calendarId}
          onChange={setPicked}
        >
          <Icon name="calendar" />
          <span className="visually-hidden">Agenda</span>
        </CalendarSelect>
        <div className="cal-quick-actions">
          <Button
            type="button"
            variant="ghost"
            size="small"
            onClick={() => onMore(current)}
          >
            Plus d’options
          </Button>
          <Button type="submit" size="small" disabled={!calendarId}>
            Enregistrer
          </Button>
        </div>
      </form>
    </Popover>
  );
}

/** Every event of a day, from the "+N" of a month cell. */
export function DayPopover({
  day,
  rect,
  events,
  colors,
  now,
  onClose,
  onPickDay,
  onOpen,
}: {
  day: Date;
  rect: DOMRect;
  events: CalendarEvent[];
  colors: Colors;
  now: Date;
  onClose: () => void;
  onPickDay: (day: Date) => void;
  onOpen: (event: CalendarEvent, rect: DOMRect) => void;
}) {
  const titleId = useId();
  const list = eventsOn(events, day);
  return (
    <Popover
      rect={rect}
      labelledBy={titleId}
      onClose={onClose}
      className="cal-daylist"
    >
      <div className="cal-popover-tools" data-sheet-grip>
        <h2 id={titleId}>
          <button
            type="button"
            className="cal-link"
            onClick={() => onPickDay(day)}
          >
            {formatLongDate(day)}
          </button>
        </h2>
        <button
          type="button"
          className="cal-icon-button"
          aria-label="Fermer"
          data-autofocus
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      <ul>
        {list.map((event) => (
          <li key={event.id}>
            <EventChip
              event={event}
              colors={colors}
              variant={isSpanning(event) ? "bar" : "dot"}
              state={{ past: eventEnd(event) <= now }}
              onOpen={(item, element) =>
                onOpen(item, element.getBoundingClientRect())
              }
            />
          </li>
        ))}
      </ul>
    </Popover>
  );
}
