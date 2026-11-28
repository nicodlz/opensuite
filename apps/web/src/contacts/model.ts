import type { Contact } from "@opensuite/contracts";

/** Letter a contact is filed under; "#" for names that start with no letter. */
export function sectionOf(name: string): string {
  const first = name
    .trim()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .charAt(0)
    .toUpperCase();
  return /[A-Z]/.test(first) ? first : "#";
}

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words.at(-1)] : [words[0]];
  return letters
    .map((word) => Array.from(word ?? "")[0] ?? "")
    .join("")
    .toUpperCase();
}

/** Stable hue for a contact's avatar, derived from its name. */
export function hueOf(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) | 0;
  return Math.abs(hash) % 360;
}

const collator = new Intl.Collator("fr", { sensitivity: "base" });

export function displayName(contact: Contact): string {
  return contact.name.trim() || contact.emails[0] || "Sans nom";
}

export type Section = { letter: string; contacts: Contact[] };

/** Contacts sorted by name and grouped by first letter, "#" last. */
export function sections(contacts: readonly Contact[]): Section[] {
  const sorted = contacts.toSorted((a, b) =>
    collator.compare(displayName(a), displayName(b)),
  );
  const groups = new Map<string, Contact[]>();
  for (const contact of sorted) {
    const letter = sectionOf(displayName(contact));
    groups.set(letter, [...(groups.get(letter) ?? []), contact]);
  }
  return [...groups]
    .map(([letter, list]) => ({ letter, contacts: list }))
    .toSorted((a, b) =>
      a.letter === "#"
        ? 1
        : b.letter === "#"
          ? -1
          : a.letter < b.letter
            ? -1
            : 1,
    );
}

const fold = (text: string) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function matches(contact: Contact, query: string): boolean {
  const needle = fold(query.trim());
  if (!needle) return true;
  return [contact.name, ...contact.emails].some((value) =>
    fold(value).includes(needle),
  );
}

/**
 * Groups of contacts that look like the same person: they share an email
 * address or have the same name. Each contact appears in one group at most.
 */
export function duplicates(contacts: readonly Contact[]): Contact[][] {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const up = parent.get(id) ?? id;
    if (up === id) return id;
    const root = find(up);
    parent.set(id, root);
    return root;
  };
  const owners = new Map<string, string>();
  for (const contact of contacts) {
    parent.set(contact.id, contact.id);
    const keys = [
      ...contact.emails.map((email) => `e:${email.trim().toLowerCase()}`),
      ...(contact.name.trim() ? [`n:${fold(contact.name.trim())}`] : []),
    ];
    for (const key of keys) {
      const owner = owners.get(key);
      if (owner === undefined) owners.set(key, contact.id);
      else parent.set(find(contact.id), find(owner));
    }
  }
  const groups = new Map<string, Contact[]>();
  for (const contact of contacts) {
    const root = find(contact.id);
    groups.set(root, [...(groups.get(root) ?? []), contact]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

/** One contact holding the longest name and every address of the group. */
export function merged(group: readonly Contact[]): {
  name: string;
  emails: string[];
} {
  const name = group
    .map((contact) => contact.name.trim())
    .reduce((best, next) => (next.length > best.length ? next : best), "");
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const email of group.flatMap((contact) => contact.emails)) {
    const key = email.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    emails.push(email.trim());
  }
  return { name: name || emails[0] || "Sans nom", emails };
}
