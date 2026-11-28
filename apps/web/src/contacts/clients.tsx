import * as React from "react";
import { contactsContract } from "@opensuite/contracts";
import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { boundFetch } from "../auth/bound-fetch.ts";
import {
  useBoundSessionExpiry,
  useSessionBinding,
} from "../auth/session-boundary.tsx";

export type ContactsClient = ContractRouterClient<typeof contactsContract>;

/** The session-bound contacts API of this origin (see docs/session-binding.md). */
export function createBoundContactsClient(
  binding: string,
  onUnauthorized: () => void = () => undefined,
): ContactsClient {
  return createORPCClient(
    new OpenAPILink(contactsContract, {
      url: `${window.location.origin}/api/bound`,
      headers: { "x-opensuite-session-binding": binding },
      fetch: boundFetch(onUnauthorized),
    }),
  );
}
const ClientContext = createContext<ContactsClient | null>(null);
/** Provides the bound client of the current session, or a development fixture. */
export function ContactsClientProvider({
  fixture,
  children,
}: {
  fixture?: ContactsClient | undefined;
  children: ReactNode;
}) {
  const binding = useSessionBinding();
  const expire = useBoundSessionExpiry();
  const client = useMemo(
    () => fixture ?? createBoundContactsClient(binding, expire),
    [fixture, binding, expire],
  );
  return (
    <ClientContext.Provider value={client}>{children}</ClientContext.Provider>
  );
}
export function useContactsClient() {
  const client = useContext(ClientContext);
  if (!client) throw new Error("Contacts client is not configured");
  return client;
}
/** Every call addresses the signed-in user's own account. */
export const accountId = "default";
