import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { accountId, calendarClient } from "./client.ts";
import { calendarsKey, type Colors } from "./events.ts";
import { textColorFor } from "./format.ts";

/**
 * The user's calendars, their colors, the calendar new events go to (the
 * default one unless hidden), and creating a calendar.
 */
export function useCalendars(hidden: Set<string>, onCreated: () => void) {
  const queryClient = useQueryClient();
  const calendars = useQuery({
    queryKey: calendarsKey,
    queryFn: () => calendarClient.calendars({ accountId }),
    staleTime: 30_000,
    refetchInterval: false,
  });
  const list = useMemo(() => calendars.data?.calendars ?? [], [calendars.data]);
  const colors: Colors = useCallback(
    (calendarId) => {
      const calendar = list.find((item) => item.id === calendarId);
      const background = calendar?.color ?? "#5c6370";
      return {
        background,
        color: textColorFor(background),
        name: calendar?.name ?? "Agenda",
      };
    },
    [list],
  );
  const defaultCalendarId =
    list.find((item) => item.isDefault && !hidden.has(item.id))?.id ??
    list.find((item) => !hidden.has(item.id))?.id ??
    list[0]?.id ??
    "";
  const create = useMutation({
    mutationFn: (input: { name: string; color: string }) =>
      calendarClient.createCalendar({ accountId, ...input }),
    onSuccess: () => {
      onCreated();
      return queryClient.invalidateQueries({ queryKey: calendarsKey });
    },
  });
  return { query: calendars, list, colors, defaultCalendarId, create };
}
