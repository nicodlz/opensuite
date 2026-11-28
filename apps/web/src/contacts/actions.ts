import type { Contact, ContactContent } from "@opensuite/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { haptic } from "../shell/native.ts";
import { useToast } from "../ui/toast.tsx";
import { accountId, useContactsClient } from "./clients.tsx";
import { displayName, hasExtras, mergedContent } from "./model.ts";
import {
  contactsError,
  contactsKey,
  contactsQuery,
  isConflict,
  type ContactList,
} from "./queries.ts";

const count = (value: number, one: string, many: string) =>
  `${value.toLocaleString("fr-FR")} ${value === 1 ? one : many}`;

/** Runs `run` for each value, one after another (each needs the last state). */
function inSequence<T>(
  values: readonly T[],
  run: (value: T) => Promise<unknown>,
) {
  return values.reduce<Promise<void>>(async (previous, value) => {
    await previous;
    await run(value);
  }, Promise.resolve());
}

function save(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/vcard" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Contact changes with an up-to-date address-book state: a change made
 * elsewhere in the meantime (409) refreshes the state and tries once more.
 */
export function useContactActions() {
  const client = useContactsClient();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const current = () =>
    queryClient.fetchQuery({ ...contactsQuery(client), staleTime: 5_000 });
  async function withState<T>(run: (state: string) => Promise<T>): Promise<T> {
    try {
      return await run((await current()).state);
    } catch (error) {
      if (!isConflict(error)) throw error;
      await queryClient.invalidateQueries({ queryKey: contactsKey });
      return run((await current()).state);
    }
  }
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: contactsKey });
  function hide(ids: readonly string[]) {
    queryClient.setQueryData<ContactList>(
      [...contactsKey, "all"],
      (list) =>
        list && {
          ...list,
          contacts: list.contacts.filter(
            (contact) => !ids.includes(contact.id),
          ),
        },
    );
  }

  async function create(contact: ContactContent, bookId: string) {
    const { id } = await withState((state) =>
      client.create({ accountId, bookId, contact, state }),
    );
    await refresh();
    notify({
      message: `« ${displayName(contact)} » a été ajouté à vos contacts.`,
    });
    return id;
  }
  async function update(id: string, contact: ContactContent) {
    await withState((state) =>
      client.update({ accountId, contactId: id, contact, state }),
    );
    await refresh();
    notify({ message: "Modifications enregistrées." });
  }
  /** Deletes contacts; Undo creates them again with the same details. */
  async function remove(contacts: readonly Contact[]) {
    hide(contacts.map((contact) => contact.id));
    const failed: Contact[] = [];
    await inSequence(contacts, (contact) =>
      withState((state) =>
        client.delete({ accountId, contactId: contact.id, state }),
      ).catch(() => failed.push(contact)),
    );
    await refresh();
    const done = contacts.filter((contact) => !failed.includes(contact));
    if (failed.length > 0) haptic("warning");
    const [first] = done;
    notify({
      message:
        failed.length > 0
          ? `${count(failed.length, "contact n’a", "contacts n’ont")} pas pu être supprimé(s).`
          : done.length === 1 && first
            ? `« ${displayName(first)} » a été supprimé.`
            : `${count(done.length, "contact supprimé", "contacts supprimés")}.`,
      ...(done.length > 0
        ? { action: { label: "Annuler", onAction: () => void restore(done) } }
        : {}),
    });
  }
  async function restore(contacts: readonly Contact[]) {
    let failed = 0;
    await inSequence(contacts, (contact) =>
      withState((state) =>
        client.create({
          accountId,
          bookId: contact.addressBookIds[0] ?? "",
          contact: mergedContent([contact]),
          state,
        }),
      ).catch(() => {
        failed += 1;
      }),
    );
    await refresh();
    notify({
      message:
        failed > 0
          ? `${count(failed, "contact n’a", "contacts n’ont")} pas pu être restauré(s).`
          : "Suppression annulée.",
    });
  }
  /**
   * Keeps the first contact with every detail of the group, then deletes the
   * others. A contact with data the merge cannot carry (vCard extras) is kept.
   * Never throws: failures are reported in a toast.
   */
  async function mergeGroup(group: readonly Contact[]) {
    const [kept, ...others] = group;
    if (!kept) return;
    const content = mergedContent(group);
    const removable = others.filter((other) => !hasExtras(other));
    try {
      await withState((state) =>
        client.update({
          accountId,
          contactId: kept.id,
          contact: content,
          state,
        }),
      );
      await inSequence(removable, (other) =>
        withState((state) =>
          client.delete({ accountId, contactId: other.id, state }),
        ),
      );
    } catch {
      await refresh();
      notify({
        message:
          "La fusion n’a pas pu se terminer. Aucune donnée n’a été perdue.",
      });
      return;
    }
    await refresh();
    haptic("success");
    const skipped = others.length - removable.length;
    notify({
      message:
        `${count(removable.length + 1, "contact fusionné", "contacts fusionnés")} en « ${content.name} ».` +
        (skipped > 0
          ? ` ${count(skipped, "contact conservé", "contacts conservés")} (données non fusionnables).`
          : ""),
    });
  }
  /** vCard export, 100 contacts per request. */
  async function exportContacts(contacts: readonly Contact[]) {
    const ids = contacts.map((contact) => contact.id);
    const chunks = Array.from(
      { length: Math.ceil(ids.length / 100) },
      (_, index) => ids.slice(index * 100, index * 100 + 100),
    );
    const parts = await Promise.all(
      chunks.map((chunk) => client.export({ accountId, ids: chunk })),
    );
    const [first] = contacts;
    save(
      parts.map((part) => part.vcard.trim()).join("\r\n") + "\r\n",
      contacts.length === 1 && first
        ? `${displayName(first)}.vcf`
        : "contacts.vcf",
    );
    const warnings = parts.flatMap((part) => part.warnings);
    notify({
      message: `${count(contacts.length, "contact exporté", "contacts exportés")}.${warnings.length ? ` ${warnings.slice(0, 2).join(" ")}` : ""}`,
    });
  }
  return {
    create,
    update,
    remove,
    mergeGroup,
    exportContacts,
    refresh,
    describe: contactsError,
  };
}
export type ContactActions = ReturnType<typeof useContactActions>;
