import { contactsContract } from "@opensuite/contracts";
import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { createContext, useContext } from "react";

export type ContactsClient = ContractRouterClient<typeof contactsContract>;

/** The account-scoped contacts API of this origin. */
export function liveContactsClient(): ContactsClient {
  return createORPCClient(
    new OpenAPILink(contactsContract, { url: `${window.location.origin}/api` }),
  );
}
const ClientContext = createContext<ContactsClient | null>(null);
export const ContactsClientProvider = ClientContext.Provider;
export function useContactsClient() {
  const client = useContext(ClientContext);
  if (!client) throw new Error("Contacts client is not configured");
  return client;
}
/** Every call addresses the signed-in user's own account. */
export const accountId = "default";
