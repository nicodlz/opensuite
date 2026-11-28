import * as React from "react";
import type { CalendarEvent } from "@opensuite/contracts";
import { useId } from "react";
import { Icon } from "../ui/icons.tsx";
import { vars } from "./css-vars.ts";
import { titleOf, type Colors } from "./events.ts";
import { formatEventRange, recurrenceLabels } from "./format.ts";
import { useGuestStatus } from "./organizer.ts";
import { guestAnswers, partstatLabel } from "./organizer-model.ts";
import { Popover } from "./popover.tsx";

/** Guests of an event the user organizes, with their answers. */
function GuestList({ event }: { event: CalendarEvent }) {
  const status = useGuestStatus(event);
  const data = status.data;
  if (!data || data.cancelled) return null;
  const answers = [...guestAnswers(data)];
  if (answers.length === 0) return null;
  return (
    <div>
      <dt>
        <Icon name="contacts" label="Invités" />
      </dt>
      <dd>
        <p className="cal-details-guests-count">
          {answers.length === 1
            ? "1 invité"
            : `${String(answers.length)} invités`}
        </p>
        <ul className="cal-details-guests">
          {answers.map(([email, answer]) => (
            <li key={email}>
              <span className="cal-guest-mail">{email}</span>
              <span className="cal-guest-answer">
                {partstatLabel(answer.series ?? "NEEDS-ACTION")}
              </span>
            </li>
          ))}
        </ul>
      </dd>
    </div>
  );
}

function DetailTools({
  event,
  onEdit,
  onDuplicate,
  onDelete,
  onClose,
}: {
  event: CalendarEvent;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <div className="cal-popover-tools">
      <button
        type="button"
        className="cal-icon-button"
        aria-label="Modifier l’événement"
        title="Modifier (E)"
        data-autofocus
        onClick={onEdit}
      >
        <Icon name="edit" />
      </button>
      <button
        type="button"
        className="cal-icon-button"
        aria-label="Dupliquer l’événement"
        title="Dupliquer"
        onClick={onDuplicate}
      >
        <Icon name="draft" />
      </button>
      <button
        type="button"
        className="cal-icon-button"
        aria-label={
          event.recurrence === "none"
            ? "Supprimer l’événement"
            : "Supprimer toutes les occurrences"
        }
        title="Supprimer (Suppr)"
        onClick={onDelete}
      >
        <Icon name="trash" />
      </button>
      <button
        type="button"
        className="cal-icon-button"
        aria-label="Fermer"
        title="Fermer (Échap)"
        onClick={onClose}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

/** What an event is, when and where, with its edit and delete actions. */
export function EventDetails({
  event,
  rect,
  colors,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
}: {
  event: CalendarEvent;
  rect: DOMRect;
  colors: Colors;
  onClose: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const titleId = useId();
  const color = colors(event.calendarId);
  return (
    <Popover
      rect={rect}
      labelledBy={titleId}
      onClose={onClose}
      className="cal-details"
    >
      <DetailTools
        event={event}
        onEdit={onEdit}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
        onClose={onClose}
      />
      <div className="cal-details-title">
        <span
          className="cal-swatch"
          style={vars({ "--chip": color.background })}
          aria-hidden="true"
        />
        <div>
          <h2 id={titleId}>{titleOf(event)}</h2>
          <p>{formatEventRange(event)}</p>
        </div>
      </div>
      <dl className="cal-details-list">
        {event.recurrence !== "none" && (
          <div>
            <dt>
              <Icon name="repeat" label="Répétition" />
            </dt>
            <dd>{recurrenceLabels[event.recurrence]}</dd>
          </div>
        )}
        {event.location && (
          <div>
            <dt>
              <Icon name="pin" label="Lieu" />
            </dt>
            <dd>{event.location}</dd>
          </div>
        )}
        <GuestList event={event} />
        {event.description && (
          <div>
            <dt>
              <Icon name="text" label="Description" />
            </dt>
            <dd className="cal-details-description">{event.description}</dd>
          </div>
        )}
        <div>
          <dt>
            <Icon name="calendar" label="Agenda" />
          </dt>
          <dd>{color.name}</dd>
        </div>
      </dl>
    </Popover>
  );
}
