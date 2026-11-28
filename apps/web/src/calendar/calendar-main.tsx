import * as React from "react";
import type { CalendarEvent } from "@opensuite/contracts";
import type { UseQueryResult } from "@tanstack/react-query";
import { useRef } from "react";
import { Button } from "../ui/button.tsx";
import { AgendaView } from "./agenda.tsx";
import { loadError, type Colors, type EventsData } from "./events.ts";
import { usePullDown } from "./gestures/pull-down.ts";
import { MobileViews } from "./mobile-nav.tsx";
import { MonthView } from "./month-view.tsx";
import { overlapsRange } from "./model.ts";
import { PeriodEmpty, SearchResults, type useSearch } from "./search.tsx";
import { MiniMonth } from "./sidebar.tsx";
import { TimeGrid } from "./time-grid.tsx";
import { CalendarToolbar } from "./toolbar.tsx";
import { UnverifiedReplies } from "./unverified-replies.tsx";
import type { CalendarNav } from "./use-calendar-nav.ts";
import { draftContent, type Workspace } from "./use-workspace.ts";
import type { Paging, Periods, ViewProps } from "./view-types.ts";
import { thisPeriod, viewLabel } from "./views.ts";

type Props = {
  nav: CalendarNav;
  work: Workspace;
  phone: boolean;
  neighbors: boolean;
  periods: Periods;
  events: UseQueryResult<EventsData>;
  colors: Colors;
  defaultCalendarId: string;
  now: Date;
  today: Date;
  title: string;
  syncing: boolean;
  search: string;
  results: Omit<ReturnType<typeof useSearch>, "query" | "setQuery">;
  shown: (event: CalendarEvent) => boolean;
  monthOpen: boolean;
  onMonthOpen: (open: boolean) => void;
  onStep: (direction: number) => void;
  onToday: () => void;
  onPickDay: (day: Date) => void;
  onCloseResults: () => void;
};

/** The month that slides down under the phone app bar to pick a day. */
function PhoneMonth({ props }: { props: Props }) {
  const panel = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLDivElement>(null);
  usePullDown(grip, () => panel.current, props.monthOpen, props.onMonthOpen);
  const { nav } = props;
  return (
    <>
      <button
        type="button"
        className="cal-month-scrim"
        aria-label="Fermer le mois"
        tabIndex={-1}
        data-open={props.monthOpen || undefined}
        onClick={() => props.onMonthOpen(false)}
      />
      <div
        id="cal-phone-month"
        ref={panel}
        className="cal-phone-month"
        data-open={props.monthOpen || undefined}
        inert={!props.monthOpen}
      >
        <MiniMonth
          key={`${String(nav.anchor.getFullYear())}-${String(nav.anchor.getMonth())}`}
          anchor={nav.anchor}
          range={nav.range}
          monthOnly={nav.view === "month"}
          today={props.today}
          firstDay={nav.firstDay}
          onPick={(day) => {
            nav.setAnchor(day);
            props.onMonthOpen(false);
          }}
        />
        <div ref={grip} className="cal-pull-grip" aria-hidden="true" />
      </div>
    </>
  );
}

function CalendarView({ props }: { props: Props }) {
  const { nav, work, periods, events, colors, now } = props;
  const popover = work.popover;
  const viewProps: ViewProps = {
    colors,
    now,
    draft:
      popover?.kind === "create"
        ? { ...popover.content, id: "draft", seriesId: "draft" }
        : null,
    selectedId: popover?.kind === "detail" ? popover.eventId : null,
    loading: events.isPending,
    blockCreate: work.blockCreate,
    onCreate: (start, end, allDay, rect) =>
      work.setPopover({
        kind: "create",
        content: draftContent(start, end, allDay, props.defaultCalendarId),
        rect,
      }),
    onOpen: (event, rect) =>
      work.setPopover({ kind: "detail", eventId: event.id, rect }),
    onChange: work.requestTiming,
    onPickDay: props.onPickDay,
    onMore: (day, rect) => work.setPopover({ kind: "day", day, rect }),
  };
  const paging: Paging = {
    neighbors: props.neighbors,
    onStep: (direction) => nav.step(direction),
    pager: work.pager,
  };
  if (nav.view === "month")
    return <MonthView {...viewProps} periods={periods} paging={paging} />;
  if (nav.view === "agenda")
    return (
      <AgendaView
        {...viewProps}
        // The list opens at today once this month's events, not the
        // previous view's, are shown.
        loading={events.isPending || events.isPlaceholderData}
        periods={periods}
        paging={paging}
      />
    );
  return (
    <TimeGrid
      key={nav.view}
      {...viewProps}
      periods={periods}
      paging={paging}
      hour={nav.hour}
      onHour={nav.setHour}
    />
  );
}

/** Toolbar, notices and the calendar surface with the chosen view. */
export function CalendarMain(props: Props) {
  const { nav, work, events, phone, results } = props;
  const { surfaceRef } = work;
  const inRange = props.periods.current.events.filter((event) =>
    overlapsRange(event, nav.range),
  );
  return (
    <div className="cal-page" data-view={nav.view}>
      {!phone && (
        <CalendarToolbar
          view={nav.view}
          compact={nav.compact}
          title={props.title}
          syncing={props.syncing}
          onToday={props.onToday}
          onStep={props.onStep}
          onView={nav.setView}
        />
      )}
      <UnverifiedReplies />
      {events.isError && (
        <div className="cal-banner" role="alert">
          <span>{loadError(events.error)}</span>
          <Button
            variant="secondary"
            size="small"
            onClick={() => void events.refetch()}
          >
            Réessayer
          </Button>
        </div>
      )}
      <div className="cal-stage">
        {phone && <PhoneMonth props={props} />}
        <section
          ref={surfaceRef}
          tabIndex={-1}
          className={`cal-surface cal-surface-${nav.view}`}
          aria-label={`${viewLabel(nav.view, nav.compact)} : ${props.title}`}
          aria-busy={events.isPending}
        >
          {results.open ? (
            <SearchResults
              query={props.search}
              anchor={nav.anchor}
              include={props.shown}
              colors={props.colors}
              onPick={(event) => work.pickResult(event)}
              onClose={props.onCloseResults}
            />
          ) : (
            <CalendarView props={props} />
          )}
          {!results.open && !events.isPending && inRange.length === 0 && (
            <PeriodEmpty
              query={props.search}
              period={thisPeriod(nav.view, nav.compact)}
              grid={nav.view !== "agenda"}
              hidden={events.isError}
              onSearch={results.show}
            />
          )}
        </section>
      </div>
      {phone && <MobileViews view={nav.view} onView={nav.setView} />}
    </div>
  );
}
