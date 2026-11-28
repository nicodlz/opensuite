import { contactsContract } from "@opensuite/contracts";
import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { createContext, useContext } from "react";
import { accountId } from "./client.ts";

export type Recipient = { name: string; email: string };
/** Address book and recent correspondents matching what was typed. */
export type SuggestRecipients = (query: string) => Promise<Recipient[]>;

/** Suggestions from the account's contacts API (`/api/contacts/suggest`). */
export function liveRecipientSuggest(): SuggestRecipients {
  const client: ContractRouterClient<typeof contactsContract> =
    createORPCClient(
      new OpenAPILink(contactsContract, {
        url: `${window.location.origin}/api`,
      }),
    );
  return async (query) => {
    const { suggestions } = await client.suggest({
      accountId,
      query,
      limit: 8,
    });
    return suggestions.map(({ name, email }) => ({ name, email }));
  };
}

const SuggestContext = createContext<SuggestRecipients | null>(null);
/** `main.tsx` provides the live or synthetic implementation. */
export const RecipientSuggestProvider = SuggestContext.Provider;
export function useRecipientSuggest(): SuggestRecipients | null {
  return useContext(SuggestContext);
}

/**
 * Merges suggestions in order, keeping the first of each address and only
 * those that match `query` by name or address.
 */
export function mergeRecipients(
  query: string,
  lists: Recipient[][],
  exclude: string[] = [],
  limit = 8,
): Recipient[] {
  const needle = query.trim().toLowerCase();
  const seen = new Set(exclude.map((email) => email.toLowerCase()));
  const result: Recipient[] = [];
  for (const list of lists)
    for (const item of list) {
      const key = item.email.toLowerCase();
      if (seen.has(key)) continue;
      if (
        needle &&
        !key.includes(needle) &&
        !item.name.toLowerCase().includes(needle)
      )
        continue;
      seen.add(key);
      result.push(item);
      if (result.length >= limit) return result;
    }
  return result;
}
