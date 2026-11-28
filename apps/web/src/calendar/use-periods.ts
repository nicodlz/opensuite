import type { CalendarEvent } from "@opensuite/contracts";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { fetchRange, rangeKey } from "./events.ts";
import {
  matchesSearch,
  rangeDays,
  type DateRange,
  type EventTiming,
} from "./model.ts";
import type { CalendarNav } from "./use-calendar-nav.ts";
import { shiftVisible, visibleRange } from "./views.ts";
import { withTiming, type Period, type Periods } from "./view-types.ts";

const staleTime = 30_000;

type Place = Pick<CalendarNav, "view" | "anchor" | "compact" | "firstDay">;

function rangeAt(
  { view, anchor, compact, firstDay }: Place,
  direction: number,
) {
  return visibleRange(
    view,
    shiftVisible(view, anchor, direction, compact),
    firstDay,
    compact,
  );
}

function useRangeEvents(range: DateRange, enabled: boolean) {
  return useQuery({
    queryKey: rangeKey(range),
    queryFn: fetchRange(range),
    staleTime,
    enabled,
  });
}

/**
 * Events of the current period and, when `neighbors` are drawn for swipes,
 * of the previous and next ones (otherwise only prefetched). Events are
 * filtered by `shown` and the search; `override` moves one occurrence while
 * its change waits for confirmation.
 */
export function usePeriods({
  nav,
  neighbors,
  shown,
  search,
  override,
}: {
  nav: CalendarNav;
  neighbors: boolean;
  shown: (event: CalendarEvent) => boolean;
  search: string;
  override: { id: string; timing: EventTiming } | null;
}) {
  const queryClient = useQueryClient();
  const events = useQuery({
    queryKey: rangeKey(nav.range),
    queryFn: fetchRange(nav.range),
    placeholderData: keepPreviousData,
    staleTime,
    refetchInterval: false,
  });
  const { view, anchor, compact, firstDay } = nav;
  const previousRange = useMemo(
    () => rangeAt({ view, anchor, compact, firstDay }, -1),
    [view, anchor, compact, firstDay],
  );
  const nextRange = useMemo(
    () => rangeAt({ view, anchor, compact, firstDay }, 1),
    [view, anchor, compact, firstDay],
  );
  const previous = useRangeEvents(previousRange, neighbors);
  const next = useRangeEvents(nextRange, neighbors);
  const loaded = events.isSuccess && !events.isPlaceholderData;
  useEffect(() => {
    if (!loaded || neighbors) return;
    for (const range of [previousRange, nextRange])
      void queryClient.prefetchQuery({
        queryKey: rangeKey(range),
        queryFn: fetchRange(range),
        staleTime,
      });
  }, [loaded, neighbors, previousRange, nextRange, queryClient]);

  const filter = useMemo(
    () => (list: CalendarEvent[] | undefined) =>
      withTiming(
        (list ?? []).filter(
          (event) => shown(event) && matchesSearch(event, search),
        ),
        override,
      ),
    [shown, search, override],
  );
  const periods = useMemo<Periods>(() => {
    const period = (
      range: DateRange,
      list: CalendarEvent[] | undefined,
    ): Period => ({ days: rangeDays(range), events: filter(list) });
    return {
      current: { days: nav.days, events: filter(events.data?.events) },
      previous: neighbors ? period(previousRange, previous.data?.events) : null,
      next: neighbors ? period(nextRange, next.data?.events) : null,
    };
  }, [
    filter,
    nav.days,
    events.data,
    neighbors,
    previousRange,
    previous.data,
    nextRange,
    next.data,
  ]);
  return { events, loaded, periods };
}
