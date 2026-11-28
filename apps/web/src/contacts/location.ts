/**
 * Where the user is in Contacts, kept in the address so that Back and the
 * Android back button move from a contact or the editor to the list:
 * `?contact=id`, `?modifier=id`, `?nouveau=1`, `?vue=doublons`,
 * `?libelle=bookId`.
 */
export type ContactsSearch = {
  contact?: string;
  modifier?: string;
  nouveau?: string;
  vue?: string;
  libelle?: string;
};
export type ContactsView =
  | { kind: "list"; book: string | null }
  | { kind: "contact"; id: string }
  | { kind: "edit"; id: string }
  | { kind: "new" }
  | { kind: "duplicates" };

const id = (value: unknown) =>
  typeof value === "string" && value.length > 0 && value.length <= 200 ? value : undefined;

export function parseContactsSearch(search: Record<string, unknown>): ContactsSearch {
  const result: ContactsSearch = {};
  const contact = id(search["contact"]);
  const modifier = id(search["modifier"]);
  const libelle = id(search["libelle"]);
  if (contact) result.contact = contact;
  if (modifier) result.modifier = modifier;
  if (libelle) result.libelle = libelle;
  if (search["nouveau"] === "1" || search["nouveau"] === 1) result.nouveau = "1";
  if (search["vue"] === "doublons") result.vue = "doublons";
  return result;
}

export function viewOf(search: ContactsSearch): ContactsView {
  if (search.modifier) return { kind: "edit", id: search.modifier };
  if (search.nouveau) return { kind: "new" };
  if (search.contact) return { kind: "contact", id: search.contact };
  if (search.vue === "doublons") return { kind: "duplicates" };
  return { kind: "list", book: search.libelle ?? null };
}

export function searchOf(view: ContactsView): ContactsSearch {
  switch (view.kind) {
    case "contact":
      return { contact: view.id };
    case "edit":
      return { modifier: view.id };
    case "new":
      return { nouveau: "1" };
    case "duplicates":
      return { vue: "doublons" };
    case "list":
      return view.book ? { libelle: view.book } : {};
  }
  return {};
}
