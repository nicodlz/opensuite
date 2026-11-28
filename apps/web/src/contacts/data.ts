import type { Contact, ContactContent } from "@opensuite/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { accountId, contactsApi } from "./client.ts";

/* oxlint-disable no-await-in-loop -- each write needs the address-book state
   left by the previous one, so they run one after another. */
export const contactsKey = ["contacts", accountId] as const;
const PAGE = 100;
const MAX = 5000;

/** Every contact of the account, read page by page. */
async function loadAll(): Promise<{ contacts: Contact[]; state: string }> {
  const contacts: Contact[] = [];
  let state = "";
  for (let position = 0; position < MAX; position += PAGE) {
    const page = await contactsApi.list({ accountId, position, limit: PAGE });
    state = page.state;
    contacts.push(...page.contacts);
    if (contacts.length >= page.total || page.contacts.length === 0) break;
  }
  return { contacts, state };
}

/** Current address-book state, needed by each write. */
async function freshState() {
  return (await contactsApi.list({ accountId, limit: 1 })).state;
}

export function useContacts() {
  return useQuery({ queryKey: [...contactsKey, "all"], queryFn: loadAll });
}

export function useBooks() {
  return useQuery({
    queryKey: [...contactsKey, "books"],
    queryFn: () => contactsApi.books({ accountId }),
  });
}

export function useContactWrites() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: contactsKey });
  const save = useMutation({
    mutationFn: async (input: {
      id?: string;
      bookId: string;
      contact: ContactContent;
    }) => {
      const state = await freshState();
      if (input.id === undefined)
        return (
          await contactsApi.create({
            accountId,
            bookId: input.bookId,
            contact: input.contact,
            state,
          })
        ).id;
      await contactsApi.update({
        accountId,
        contactId: input.id,
        contact: input.contact,
        state,
      });
      return input.id;
    },
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: async (ids: readonly string[]) => {
      for (const contactId of ids)
        await contactsApi.delete({
          accountId,
          contactId,
          state: await freshState(),
        });
    },
    onSettled: refresh,
  });
  const merge = useMutation({
    mutationFn: async (input: {
      keep: string;
      drop: readonly string[];
      contact: ContactContent;
    }) => {
      await contactsApi.update({
        accountId,
        contactId: input.keep,
        contact: input.contact,
        state: await freshState(),
      });
      for (const contactId of input.drop)
        await contactsApi.delete({
          accountId,
          contactId,
          state: await freshState(),
        });
    },
    onSettled: refresh,
  });
  const importCards = useMutation({
    mutationFn: async (input: { bookId: string; vcard: string }) =>
      contactsApi.import({ accountId, ...input, state: await freshState() }),
    onSettled: refresh,
  });
  return { save, remove, merge, importCards };
}

/** Downloads the chosen contacts as one vCard file. */
export async function exportContacts(ids: readonly string[]) {
  const parts: string[] = [];
  for (let start = 0; start < ids.length; start += 100) {
    const chunk = ids.slice(start, start + 100);
    parts.push((await contactsApi.export({ accountId, ids: chunk })).vcard);
  }
  const blob = new Blob([parts.join("")], { type: "text/vcard" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = ids.length === 1 ? "contact.vcf" : "contacts.vcf";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function previewImport(vcard: string) {
  return (await contactsApi.previewImport({ accountId, vcard })).entries;
}
