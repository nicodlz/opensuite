import type { Contact } from "@opensuite/contracts";

const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });
export const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("fr")
    .trim();

export const displayName = (contact: Pick<Contact, "name" | "emails">) =>
  contact.name.trim() || contact.emails[0] || "Sans nom";

/** One or two initials for an avatar: "Léa Bernard" → "LB". */
export function initials(contact: Pick<Contact, "name" | "emails">) {
  const words = displayName(contact)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const [first, second] = words;
  return `${first?.[0] ?? "?"}${second?.[0] ?? ""}`.toLocaleUpperCase("fr");
}

export function sortContacts(list: readonly Contact[]) {
  return list.toSorted((a, b) => collator.compare(displayName(a), displayName(b)));
}

/** The section letter of a contact: accents folded, "#" for the rest. */
export function letterOf(contact: Contact) {
  const first = fold(displayName(contact)).charAt(0).toLocaleUpperCase("fr");
  return /[A-Z]/.test(first) ? first : "#";
}

export function matchesContact(contact: Contact, query: string) {
  const wanted = fold(query);
  return (
    !wanted ||
    fold(contact.name).includes(wanted) ||
    contact.emails.some((email) => fold(email).includes(wanted))
  );
}

/**
 * Probable duplicates, as Google Contacts' "Merge & fix" suggests them:
 * contacts sharing an address, or the same name once accents and case are
 * set aside. Each group has two or more contacts.
 */
export function duplicateGroups(list: readonly Contact[]) {
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    const up = parent.get(id) ?? id;
    if (up === id) return id;
    const top = root(up);
    parent.set(id, top);
    return top;
  };
  const join = (a: string, b: string) => parent.set(root(a), root(b));
  const owners = new Map<string, string>();
  for (const contact of list) {
    parent.set(contact.id, contact.id);
    const keys = [
      ...contact.emails.map((email) => `@${fold(email)}`),
      ...(contact.name.trim() ? [`#${fold(contact.name)}`] : []),
    ];
    for (const key of keys) {
      const owner = owners.get(key);
      if (owner) join(contact.id, owner);
      else owners.set(key, contact.id);
    }
  }
  const groups = new Map<string, Contact[]>();
  for (const contact of list)
    groups.set(root(contact.id), [...(groups.get(root(contact.id)) ?? []), contact]);
  return [...groups.values()].filter((group) => group.length > 1);
}

/** The merged card: the fullest name and every address once. */
export function merge(group: readonly Contact[]) {
  const name =
    group
      .map((contact) => contact.name.trim())
      .toSorted((a, b) => b.length - a.length)[0] ?? "";
  const seen = new Set<string>();
  const emails = group
    .flatMap((contact) => contact.emails)
    .filter((email) => {
      const key = fold(email);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return { name, emails };
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const validEmail = (value: string) => emailPattern.test(value.trim());
