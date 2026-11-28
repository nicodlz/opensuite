import type { Contact } from "@opensuite/contracts";
import { ORPCError } from "@orpc/client";
import { queryOptions } from "@tanstack/react-query";
import { accountId, type ContactsClient } from "./clients.tsx";
import { sortContacts } from "./model.ts";

const PAGE = 100;
const MAX = 10_000;
export const contactsKey = ["contacts", accountId] as const;

export type AddressBook = Awaited<ReturnType<ContactsClient["books"]>>["books"][number];
export type ContactList = { contacts: Contact[]; state: string; total: number };

/** Every contact, page by page, sorted by name. */
export function contactsQuery(client: ContactsClient) {
  return queryOptions({
    queryKey: [...contactsKey, "all"],
    staleTime: 30_000,
    queryFn: async (): Promise<ContactList> => {
      const pages = async (position: number, found: Contact[]): Promise<ContactList> => {
        const page = await client.list({ accountId, query: "", position, limit: PAGE });
        const next = [...found, ...page.contacts];
        if (page.contacts.length === 0 || next.length >= page.total || next.length >= MAX)
          return { contacts: sortContacts(next), state: page.state, total: page.total };
        return pages(position + page.contacts.length, next);
      };
      return pages(0, []);
    },
  });
}
export function booksQuery(client: ContactsClient) {
  return queryOptions({
    queryKey: [...contactsKey, "books"],
    staleTime: 5 * 60_000,
    queryFn: async () => (await client.books({ accountId })).books,
  });
}

export const isConflict = (error: unknown) =>
  error instanceof ORPCError && error.code === "CONFLICT";

/** A message for a failed contacts request, in the user's terms. */
export function contactsError(error: unknown) {
  if (!(error instanceof ORPCError)) return "Une erreur est survenue. Réessayez.";
  switch (error.code) {
    case "NOT_FOUND":
      return "Ce contact n’existe plus.";
    case "FORBIDDEN":
      return "Vous n’avez pas l’autorisation de modifier ce carnet d’adresses.";
    case "VALIDATION":
      return "Certaines informations ne sont pas valides.";
    case "TOO_MANY_REQUESTS":
      return "Trop de requêtes. Patientez un instant, puis réessayez.";
    case "UPSTREAM_UNAVAILABLE":
      return "Le service Contacts est momentanément indisponible.";
    default:
      return "Une erreur est survenue. Réessayez.";
  }
}
