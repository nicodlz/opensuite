import { useMemo } from "react";
import { boundFetch } from "../auth/bound-fetch.ts";
import {
  useBoundSessionExpiry,
  useSessionBinding,
} from "../auth/session-boundary.tsx";
import { calendarContract } from "@opensuite/contracts";
import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi-client/fetch";

const link = new OpenAPILink(calendarContract, {
  url: `${window.location.origin}/api`,
  // A deletion waiting for its Undo period is sent when the page closes;
  // keepalive lets it finish. Its small body fits the keepalive limit.
  fetch: (request, init, _options, path) =>
    fetch(request, { ...init, keepalive: path.at(-1) === "deleteEvent" }),
});
const productionClient: ContractRouterClient<typeof calendarContract> =
  createORPCClient(link);
export const calendarClient: ContractRouterClient<typeof calendarContract> =
  import.meta.env.DEV
    ? (await import("../dev-data/calendar.ts")).fakeCalendarClient
    : productionClient;
export const accountId = "default";

/** Calendar choices made from Mail are bound to Mail's initiating session. */
export function useBoundCalendarsClient() {
  const binding = useSessionBinding();
  const expire = useBoundSessionExpiry();
  return useMemo<ContractRouterClient<typeof calendarContract>>(
    () =>
      import.meta.env.DEV
        ? calendarClient
        : createORPCClient(
            new OpenAPILink(calendarContract, {
              url: `${window.location.origin}/api/bound`,
              headers: { "x-opensuite-session-binding": binding },
              fetch: boundFetch(expire),
            }),
          ),
    [binding, expire],
  );
}
