import * as React from "react";
import type { CalendarEvent } from "@opensuite/contracts";
import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLatest } from "./use-latest.ts";
import { AppShell } from "../shell/app-shell.tsx";
import { isEsunoApp } from "../shell/esuno-app.ts";
import { useHistoryLayers } from "../shell/history-layers.ts";
import { useMediaQuery } from "../shell/media.ts";
import { refreshCalendarTimeZone } from "../push/client.ts";
import { Icon } from "../ui/icons.tsx";
import { ToastProvider } from "../ui/toast.tsx";
import { CalendarMain } from "./calendar-main.tsx";
import { formatMonth } from "./format.ts";
import { useEdgeSwipe } from "./gestures/edge-swipe.ts";
import { prefersReducedMotion } from "./gestures/spring.ts";
import { startOfDay, type CalendarView } from "./model.ts";
import { contentOf, CalendarOverlays } from "./overlays.tsx";
import { SearchBox } from "./search-box.tsx";
import { useSearch } from "./search.tsx";
import { CalendarList, MiniMonth } from "./sidebar.tsx";
import { PhoneActions, PhoneTitle } from "./toolbar.tsx";
import { useCalendarKeys } from "./use-calendar-keys.ts";
import { useCalendarNav, useNow } from "./use-calendar-nav.ts";
import { useCalendars } from "./use-calendars.ts";
import { usePeriods } from "./use-periods.ts";
import { useWorkspace } from "./use-workspace.ts";
import { phoneLayoutQuery, touchQuery, viewTitle } from "./views.ts";
// Vite injects the stylesheets; there is nothing to bind.
// oxlint-disable-next-line import/no-unassigned-import
import "./calendar.css";

export function CalendarPage() {
  return (
    <ToastProvider>
      <CalendarWorkspace />
    </ToastProvider>
  );
}

const viewKeys: Record<"d" | "w" | "m" | "a", CalendarView> = {
  d: "day",
  w: "week",
  m: "month",
  a: "agenda",
};

/** Marks the page as running inside an Esuno app (see calendar.css). */
function useAppMarker() {
  useEffect(() => {
    // The shell bridge already marks the page with its flavor; keep it.
    if (
      !isEsunoApp() ||
      document.documentElement.dataset["esunoApp"] !== undefined
    )
      return undefined;
    document.documentElement.dataset["esunoApp"] = "";
    return () => {
      delete document.documentElement.dataset["esunoApp"];
    };
  }, []);
}

/**
 * Phone panels that Back closes, in the order they stack: the search, a
 * popover or sheet, then a full-screen window.
 */
function useBackLayers(
  phone: boolean,
  layers: { open: boolean; close: () => void }[],
) {
  const open = layers.filter((layer) => layer.open);
  const latest = useLatest(open);
  useHistoryLayers("calendar", phone ? open.length : 0, (reached) => {
    for (const layer of latest.current.slice(reached)) layer.close();
  });
  const { history } = useRouter();
  useEdgeSwipe(() => history.back());
}

function CalendarWorkspace() {
  useAppMarker();
  useEffect(() => {
    void refreshCalendarTimeZone().catch(() => {});
  }, []);
  const phone = useMediaQuery(phoneLayoutQuery);
  const touch = useMediaQuery(touchQuery);
  const nav = useCalendarNav(phone);
  const calendars = useCalendars(nav.hidden);
  const work = useWorkspace(nav, calendars.defaultCalendarId);
  const {
    query: search,
    setQuery: setSearch,
    ...results
  } = useSearch(nav.anchor, nav.view);
  const [searchOpen, setSearchOpen] = useState(false);
  const [monthOpen, setMonthOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const now = useNow();
  const today = startOfDay(now);
  const { hidden } = nav;
  const { deleting } = work.changes;
  const shown = useCallback(
    (event: CalendarEvent) =>
      !hidden.has(event.calendarId) && !deleting.has(event.seriesId),
    [hidden, deleting],
  );
  const pending = work.confirm?.kind === "change" ? work.confirm : null;
  const neighbors = touch && !prefersReducedMotion();
  const { events, loaded, periods } = usePeriods({
    nav,
    neighbors,
    shown,
    search,
    override: pending && { id: pending.event.id, timing: pending.timing },
  });

  // A notification link (?event=…) opens its event once it is loaded.
  const { setEditor } = work;
  useEffect(() => {
    if (!loaded) return;
    const id = nav.target.current.get("event");
    if (id === null) return;
    nav.target.current.delete("event");
    const event = events.data?.events.find((item) => item.id === id);
    if (event) setEditor({ event, content: contentOf(event) });
  }, [loaded, events.data, nav.target, setEditor]);

  const step = (direction: number) => {
    if (work.pager.current) work.pager.current.step(direction);
    else nav.step(direction);
  };
  const goToday = () => nav.setAnchor(new Date());
  const openDay = (day: Date) => {
    nav.setAnchor(day);
    // On phones the day opens first of three (see fitView).
    nav.setView("day");
  };
  const detail =
    work.popover?.kind === "detail"
      ? (events.data?.events.find(
          (event) =>
            work.popover?.kind === "detail" &&
            event.id === work.popover.eventId &&
            !event.id.startsWith("draft-"),
        ) ?? null)
      : null;
  const closeSearch = () => {
    setSearchOpen(false);
    setSearch("");
  };

  useBackLayers(phone, [
    { open: phone && (searchOpen || results.open), close: closeSearch },
    { open: monthOpen, close: () => setMonthOpen(false) },
    { open: work.popover !== null, close: () => work.setPopover(null) },
    {
      open: work.editor !== null || work.confirm !== null,
      close: () => {
        work.setEditor(null);
        work.setConfirm(null);
      },
    },
  ]);

  useCalendarKeys({
    modal: work.modal,
    popover: work.popover !== null,
    closePopover: () => work.setPopover(null),
    today: goToday,
    view: (key) => nav.setView(viewKeys[key]),
    step,
    create: () => work.openCreateEditor(new Date()),
    edit: () => {
      if (!detail) return;
      work.setPopover(null);
      work.setEditor({ content: contentOf(detail), event: detail });
    },
    remove: () => {
      if (detail) work.requestDelete(detail);
    },
    search: () => {
      setSearchOpen(true);
      requestAnimationFrame(() => searchRef.current?.focus());
    },
    help: () => work.setHelp(true),
  });

  const title = viewTitle(nav.view, nav.anchor, nav.range);
  const syncing = events.isFetching && !events.isPending;
  const sidebarContent = (
    <>
      <MiniMonth
        key={`${String(nav.anchor.getFullYear())}-${String(nav.anchor.getMonth())}`}
        anchor={nav.anchor}
        range={nav.range}
        monthOnly={nav.view === "month"}
        today={today}
        firstDay={nav.firstDay}
        onPick={nav.setAnchor}
      />
      <CalendarList
        calendars={calendars.list}
        loading={calendars.query.isPending}
        failed={calendars.query.isError}
        hidden={nav.hidden}
        onToggle={(id) => nav.toggle(id)}
        onOnly={(id) =>
          nav.only(
            id,
            calendars.list.map((calendar) => calendar.id),
          )
        }
        onCreate={() => work.setNewCalendar(true)}
        onRetry={() => void calendars.query.refetch()}
      />
    </>
  );

  return (
    <AppShell
      product="calendar"
      productLabel="Agenda"
      mainId="calendar-main"
      mainClassName="cal-main"
      primaryAction={{
        label: "Créer",
        icon: "plus",
        shortcut: "C",
        onClick: () => work.openCreateEditor(new Date()),
      }}
      sidebar={sidebarContent}
      search={
        phone && !searchOpen && !results.open ? (
          <PhoneTitle
            title={formatMonth(
              nav.days[0] ?? nav.anchor,
              (nav.days[0] ?? nav.anchor).getFullYear() !== today.getFullYear(),
            )}
            label={title}
            expanded={monthOpen}
            syncing={syncing}
            onToggle={setMonthOpen}
          />
        ) : (
          <SearchBox
            inputRef={searchRef}
            value={search}
            phone={phone}
            onChange={setSearch}
            onSubmit={results.show}
            onClose={closeSearch}
          />
        )
      }
      actions={
        phone ? (
          !searchOpen && (
            <PhoneActions
              today={today}
              onSearch={() => {
                setSearchOpen(true);
                requestAnimationFrame(() => searchRef.current?.focus());
              }}
              onToday={goToday}
            />
          )
        ) : (
          <button
            type="button"
            className="shell-icon-button shell-keyboard-help"
            aria-label="Raccourcis clavier"
            title="Raccourcis clavier (?)"
            onClick={() => work.setHelp(true)}
          >
            <Icon name="help" />
          </button>
        )
      }
    >
      <CalendarMain
        nav={nav}
        work={work}
        phone={phone}
        neighbors={neighbors}
        periods={periods}
        events={events}
        colors={calendars.colors}
        defaultCalendarId={calendars.defaultCalendarId}
        now={now}
        today={today}
        title={title}
        syncing={syncing}
        search={search}
        results={results}
        shown={shown}
        monthOpen={monthOpen}
        onMonthOpen={setMonthOpen}
        onStep={step}
        onToday={goToday}
        onPickDay={openDay}
        onCloseResults={() => {
          results.hide();
          searchRef.current?.focus();
        }}
      />
      <CalendarOverlays
        popover={work.popover}
        editor={work.editor}
        confirm={work.confirm}
        help={work.help}
        newCalendar={work.newCalendar}
        detail={detail}
        events={periods.current.events}
        calendars={calendars.list}
        defaultCalendarId={calendars.defaultCalendarId}
        colors={calendars.colors}
        now={now}
        creating={{
          busy: calendars.create.isPending,
          failed: calendars.create.isError,
        }}
        setPopover={work.setPopover}
        setEditor={work.setEditor}
        setConfirm={work.setConfirm}
        setHelp={work.setHelp}
        setNewCalendar={(open) => {
          work.setNewCalendar(open);
          calendars.create.reset();
        }}
        onPickDay={openDay}
        onQuickSave={(content) => work.createQuick(content)}
        onEditorSave={work.saveEditor}
        onInvite={work.invitations.review}
        onDelete={work.requestDelete}
        onConfirm={work.onConfirm}
        onCreateCalendar={(input) =>
          calendars.create.mutate(input, {
            onSuccess: () => work.setNewCalendar(false),
          })
        }
        invitationDialog={work.invitations.dialog}
      />
    </AppShell>
  );
}
