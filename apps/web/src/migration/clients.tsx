import {
  migrationCalendarContract,
  migrationDirectContract,
  migrationMailContract,
} from "@opensuite/contracts";
import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { createContext, useContext, useMemo } from "react";
import { boundFetch } from "../auth/bound-fetch.ts";
import {
  useBoundSessionExpiry,
  useOptionalSessionBinding,
} from "../auth/session-boundary.tsx";

export type MigrationClients = {
  mail: ContractRouterClient<typeof migrationMailContract>;
  direct: ContractRouterClient<typeof migrationDirectContract>;
  calendar: ContractRouterClient<typeof migrationCalendarContract>;
};
export type DirectReport = Awaited<
  ReturnType<MigrationClients["direct"]["report"]>
>;
export type MailReport = Awaited<
  ReturnType<MigrationClients["mail"]["report"]>
>;

/** Clients for the account-scoped migration API of this origin. */
export function liveMigrationClients(
  binding?: string,
  expire?: () => void,
): MigrationClients {
  const options = binding
    ? {
        url: `${window.location.origin}/api/bound`,
        headers: { "x-opensuite-session-binding": binding },
        fetch: boundFetch(expire ?? (() => undefined)),
      }
    : { url: `${window.location.origin}/api` };
  return {
    mail: createORPCClient(new OpenAPILink(migrationMailContract, options)),
    direct: createORPCClient(new OpenAPILink(migrationDirectContract, options)),
    calendar: createORPCClient(
      new OpenAPILink(migrationCalendarContract, options),
    ),
  };
}
const ClientsContext = createContext<MigrationClients | null>(null);
export const MigrationClientsProvider = ClientsContext.Provider;
export function useMigrationClients() {
  const clients = useContext(ClientsContext);
  const binding = useOptionalSessionBinding();
  const expire = useBoundSessionExpiry();
  const bound = useMemo(
    () =>
      binding && !import.meta.env.DEV
        ? liveMigrationClients(binding, expire)
        : null,
    [binding, expire],
  );
  if (!clients) throw new Error("Migration clients are not configured");
  return bound ?? clients;
}
/** Every migration call addresses the signed-in user's own account. */
export const accountId = "default";
