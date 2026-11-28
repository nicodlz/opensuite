import type { CalendarEvent, EventContent } from "@opensuite/contracts";
import { useCallback, useRef, useState } from "react";
import { useLatest } from "./use-latest.ts";
import { useNotificationPrompt } from "../push/hook.ts";
import { isEsunoApp } from "../shell/esuno-app.ts";
import type { Confirm } from "./confirm-change.tsx";
import { useEventChanges } from "./event-changes.ts";
import { useEventFocus } from "./event-focus.ts";
import type { PagerHandle } from "./gestures/pager.tsx";
import { useInvitations } from "./invitation-dialog.tsx";
import {
  dateAtMinutes,
  eventStart,
  isPending,
  isRecurring,
  sameDay,
  startOfDay,
  toAllDay,
  wallMinutes,
  type EventTiming,
} from "./model.ts";
import { contentOf, type EditorState, type PopoverState } from "./overlays.tsx";
import { offerReminder } from "./reminder-offer.ts";
import type { CalendarNav } from "./use-calendar-nav.ts";
import { localZone } from "./zones.ts";

export function draftContent(
  start: Date,
  end: Date,
  allDay: boolean,
  calendarId: string,
): EventContent {
  return {
    calendarId,
    title: "",
    description: "",
    location: "",
    start: allDay ? toAllDay(start) : start.toISOString(),
    end: allDay ? toAllDay(end) : end.toISOString(),
    allDay,
    timeZone: localZone,
    recurrence: "none",
  };
}

/** Windows of the calendar page and the changes they lead to. */
export function useWorkspace(nav: CalendarNav, defaultCalendarId: string) {
  const { offer } = useNotificationPrompt("calendar");
  // A popover belongs to the period it opened over; another one closes it.
  const place = `${nav.view}|${String(nav.anchor.getTime())}`;
  const [opened, setOpened] = useState<{
    popover: PopoverState;
    place: string;
  } | null>(null);
  const popover = opened?.place === place ? opened.popover : null;
  const setPopover = useCallback(
    (next: PopoverState | null) => setOpened(next && { popover: next, place }),
    [place],
  );
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [help, setHelp] = useState(false);
  const [newCalendar, setNewCalendar] = useState(false);
  const surfaceRef = useRef<HTMLElement>(null);
  const pager = useRef<PagerHandle>(null);
  const focus = useEventFocus(surfaceRef);
  const changes = useEventChanges(focus);
  const invitations = useInvitations(focus, () => setEditor(null));
  const popoverOpen = useLatest(popover !== null);
  const blockCreate = useCallback(() => popoverOpen.current, [popoverOpen]);

  function openCreateEditor(now: Date) {
    const today = startOfDay(now);
    const base = nav.days.some((day) => sameDay(day, today))
      ? dateAtMinutes(today, Math.ceil((wallMinutes(now) + 1) / 30) * 30)
      : dateAtMinutes(startOfDay(nav.range.start), 9 * 60);
    const start =
      nav.view === "month" && !sameDay(nav.anchor, today)
        ? dateAtMinutes(
            new Date(nav.anchor.getFullYear(), nav.anchor.getMonth(), 1),
            9 * 60,
          )
        : base;
    setPopover(null);
    setEditor({
      content: draftContent(
        start,
        new Date(start.getTime() + 3_600_000),
        false,
        defaultCalendarId,
      ),
      trigger: document.activeElement,
    });
  }
  function saveTiming(event: CalendarEvent, timing: EventTiming) {
    void changes.move(event, contentOf(event), timing);
  }
  function requestTiming(event: CalendarEvent, timing: EventTiming) {
    if (isPending(event)) return;
    // Events with guests are confirmed and sent through the invitations.
    void invitations.move(event, timing, () => {
      if (!isRecurring(event)) saveTiming(event, timing);
      else setConfirm({ kind: "change", event, timing });
    });
  }
  /**
   * Single events go at once, with Undo in the notification; a series asks
   * first since every occurrence goes.
   */
  function requestDelete(event: CalendarEvent) {
    setPopover(null);
    void invitations.remove(event, () => {
      if (isRecurring(event)) setConfirm({ kind: "delete", event });
      else changes.remove(event);
    });
  }
  function saveEditor(content: EventContent) {
    const current = editor?.event;
    setEditor(null);
    void (
      current
        ? changes.save(current, content)
        : changes.create(content, editor?.trigger)
    ).then((saved) => {
      // The apps notify natively; browsers may be offered notifications.
      if (!isEsunoApp()) offerReminder(saved, content, offer);
      return saved;
    });
  }
  function onConfirm(choice: Confirm) {
    if (choice.kind === "delete") changes.remove(choice.event);
    else saveTiming(choice.event, choice.timing);
    setConfirm(null);
  }
  function pickResult(event: CalendarEvent) {
    nav.setAnchor(startOfDay(eventStart(event)));
    focus.request({ seriesId: event.seriesId, start: event.start });
  }
  return {
    popover,
    setPopover,
    editor,
    setEditor,
    confirm,
    setConfirm,
    help,
    setHelp,
    newCalendar,
    setNewCalendar,
    surfaceRef,
    pager,
    changes,
    invitations,
    blockCreate,
    openCreateEditor,
    requestTiming,
    requestDelete,
    saveEditor,
    onConfirm,
    pickResult,
    createQuick(content: EventContent) {
      void changes.create(content);
      setPopover(null);
    },
    modal: editor !== null || confirm !== null || help || newCalendar,
  };
}
export type Workspace = ReturnType<typeof useWorkspace>;
