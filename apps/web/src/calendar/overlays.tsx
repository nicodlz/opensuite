import * as React from "react";
import type {
  Calendar,
  CalendarEvent,
  EventContent,
} from "@opensuite/contracts";
import type { ReactNode } from "react";
import { ConfirmChange, type Confirm } from "./confirm-change.tsx";
import { EventDetails } from "./event-details.tsx";
import { EventEditor } from "./event-editor.tsx";
import type { Colors } from "./events.ts";
import { isRecurring } from "./model.ts";
import { NewCalendarForm } from "./new-calendar.tsx";
import type { InvitationRequest } from "./organizer-model.ts";
import { DayPopover, QuickCreate } from "./quick-create.tsx";
import { Sheet } from "./sheet.tsx";
import { ShortcutsDialog } from "./shortcuts.tsx";
import { zoneName } from "./zones.ts";

export type PopoverState =
  | { kind: "detail"; eventId: string; rect: DOMRect }
  | { kind: "create"; content: EventContent; rect: DOMRect }
  | { kind: "day"; day: Date; rect: DOMRect };
/** `trigger` is the control that opened the editor for a new event. */
export type EditorState = {
  content: EventContent;
  event?: CalendarEvent;
  trigger?: Element | null;
};

export function contentOf(event: CalendarEvent): EventContent {
  const { id: _id, seriesId: _seriesId, ...content } = event;
  return content;
}

type Props = {
  popover: PopoverState | null;
  editor: EditorState | null;
  confirm: Confirm | null;
  help: boolean;
  newCalendar: boolean;
  detail: CalendarEvent | null;
  events: CalendarEvent[];
  calendars: Calendar[];
  defaultCalendarId: string;
  colors: Colors;
  now: Date;
  creating: { busy: boolean; failed: boolean };
  setPopover: (popover: PopoverState | null) => void;
  setEditor: (editor: EditorState | null) => void;
  setConfirm: (confirm: Confirm | null) => void;
  setHelp: (open: boolean) => void;
  setNewCalendar: (open: boolean) => void;
  onPickDay: (day: Date) => void;
  onQuickSave: (content: EventContent) => void;
  onEditorSave: (content: EventContent) => void;
  onInvite: (request: InvitationRequest) => void;
  onDelete: (event: CalendarEvent) => void;
  onConfirm: (confirm: Confirm) => void;
  onCreateCalendar: (input: { name: string; color: string }) => void;
  invitationDialog: ReactNode;
};

function Popovers(props: Props) {
  const { popover, detail, setPopover, setEditor } = props;
  const close = () => setPopover(null);
  if (popover?.kind === "detail" && detail)
    return (
      <EventDetails
        event={detail}
        rect={popover.rect}
        colors={props.colors}
        onClose={close}
        onEdit={() => {
          setPopover(null);
          setEditor({ content: contentOf(detail), event: detail });
        }}
        onDuplicate={() => {
          setPopover(null);
          setEditor({ content: { ...contentOf(detail), title: detail.title } });
        }}
        onDelete={() => props.onDelete(detail)}
      />
    );
  if (popover?.kind === "create")
    return (
      <QuickCreate
        key={popover.content.start}
        content={popover.content}
        rect={popover.rect}
        calendars={props.calendars}
        fallbackCalendarId={props.defaultCalendarId}
        onClose={close}
        onSave={props.onQuickSave}
        onMore={(content) => {
          setPopover(null);
          setEditor({ content });
        }}
      />
    );
  if (popover?.kind === "day")
    return (
      <DayPopover
        day={popover.day}
        rect={popover.rect}
        events={props.events}
        colors={props.colors}
        now={props.now}
        onClose={close}
        onPickDay={props.onPickDay}
        onOpen={(event, rect) =>
          setPopover({ kind: "detail", eventId: event.id, rect })
        }
      />
    );
  return null;
}

/** Popovers, the event editor and the calendar's other windows. */
export function CalendarOverlays(props: Props) {
  const { editor } = props;
  return (
    <>
      <Popovers {...props} />
      <Sheet
        open={editor !== null}
        onOpenChange={(open) => !open && props.setEditor(null)}
        full
        title={editor?.event ? "Modifier l’événement" : "Nouvel événement"}
        description={
          editor?.event && isRecurring(editor.event)
            ? "Les modifications s’appliquent à toutes les occurrences."
            : `Heures dans le fuseau ${zoneName(editor?.content.timeZone ?? "UTC")}.`
        }
      >
        {editor && (
          <EventEditor
            content={editor.content}
            event={editor.event}
            calendars={props.calendars}
            fallbackCalendarId={props.defaultCalendarId}
            onCancel={() => props.setEditor(null)}
            onSave={props.onEditorSave}
            onInvite={props.onInvite}
          />
        )}
      </Sheet>
      {props.invitationDialog}
      <ConfirmChange
        confirm={props.confirm}
        onCancel={() => props.setConfirm(null)}
        onConfirm={props.onConfirm}
      />
      <Sheet
        open={props.newCalendar}
        onOpenChange={props.setNewCalendar}
        title="Nouvel agenda"
        description="Choisissez un nom et une couleur pour ses événements."
      >
        <NewCalendarForm
          busy={props.creating.busy}
          error={
            props.creating.failed
              ? "L’agenda n’a pas pu être créé. Vérifiez votre connexion et réessayez."
              : ""
          }
          onCreate={props.onCreateCalendar}
        />
      </Sheet>
      <ShortcutsDialog open={props.help} onOpenChange={props.setHelp} />
    </>
  );
}
