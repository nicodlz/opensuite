import type { Contact, ContactContent } from "@opensuite/contracts";
import { ORPCError } from "@orpc/client";
import type { ContactsClient } from "../contacts/clients.tsx";

// Synthetic, in-memory address book for the development server only. Its
// changes disappear on reload; it contacts no CardDAV server.
const people: [string, string[]][] = [
  ["Camille Martin", ["camille.martin@example.test"]],
  ["Léa Bernard", ["lea.bernard@example.test", "lea@perso.example.test"]],
  ["Hugo Dubois", ["hugo.dubois@example.test"]],
  ["Chloé Thomas", ["chloe.thomas@example.test"]],
  ["Lucas Robert", ["lucas.robert@example.test"]],
  ["Manon Richard", ["manon.richard@example.test"]],
  ["Louis Petit", ["louis.petit@example.test"]],
  ["Emma Durand", ["emma.durand@example.test"]],
  ["Gabriel Leroy", ["gabriel.leroy@example.test"]],
  ["Inès Moreau", ["ines.moreau@example.test"]],
  ["Jules Simon", ["jules.simon@example.test"]],
  ["Alice Laurent", ["alice.laurent@example.test"]],
  ["Nathan Lefebvre", ["nathan.lefebvre@example.test"]],
  ["Sarah Michel", ["sarah.michel@example.test"]],
  ["Paul Garcia", ["paul.garcia@example.test"]],
  ["Zoé David", ["zoe.david@example.test"]],
  ["Arthur Bertrand", ["arthur.bertrand@example.test"]],
  ["Jade Roux", ["jade.roux@example.test"]],
  ["Raphaël Vincent", ["raphael.vincent@example.test"]],
  ["Lina Fournier", ["lina.fournier@example.test"]],
  ["Maya Chen", ["maya@example.test"]],
  ["Maya Chen", ["maya.chen@work.example.test"]],
  ["Hugo Dubois", ["hugo@perso.example.test"]],
  ["Ophélie Garnier", ["ophelie.garnier@example.test"]],
  ["Yanis Faure", ["yanis.faure@example.test"]],
  ["Éloïse Mercier", ["eloise.mercier@example.test"]],
  ["Théo Blanc", ["theo.blanc@example.test"]],
  ["Victor Guerin", ["victor.guerin@example.test"]],
  ["Agence Lumière", ["contact@lumiere.example.test"]],
  ["Support Esuno", ["support@example.test"]],
];
const books = [
  {
    id: "personal",
    name: "Personnel",
    isDefault: true,
    mayRead: true,
    mayWrite: true,
    mayDelete: true,
  },
  {
    id: "work",
    name: "Travail",
    isDefault: false,
    mayRead: true,
    mayWrite: true,
    mayDelete: true,
  },
];
let contacts: Contact[] = people.map(([name, emails], index) => {
  const contact: Contact = {
    id: `c${index + 1}`,
    name,
    emails,
    addressBookIds: [index % 3 === 0 ? "work" : "personal"],
  };
  // Synthetic numbers (French fiction range) so phone fields show up.
  if (index % 2 === 0)
    contact.phoneDetails = {
      p1: {
        number: `+33 6 39 98 ${String(10 + index).padStart(2, "0")} 00`,
        label: "mobile",
      },
    };
  return contact;
});
let version = 1;
const state = () => `s${version}`;
const bump = () => {
  version += 1;
};
const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
function find(id: string) {
  const contact = contacts.find((item) => item.id === id);
  if (!contact)
    throw new ORPCError("NOT_FOUND", {
      status: 404,
      defined: true,
      message: "Contact not found",
    });
  return contact;
}
function failIfAsked() {
  if (sessionStorage.getItem("contacts-fixture") === "unavailable")
    throw new ORPCError("UPSTREAM_UNAVAILABLE", {
      status: 503,
      defined: true,
      message: "Contacts service unavailable",
    });
}
type Parsed = { contact: ContactContent | null; warnings: string[] };
function parse(vcard: string): Parsed[] {
  return vcard
    .split(/END:VCARD/i)
    .filter((card) => /BEGIN:VCARD/i.test(card))
    .map((card) => {
      const name = /^FN[^:]*:(.*)$/im.exec(card)?.[1]?.trim() ?? "";
      const emails = [...card.matchAll(/^EMAIL[^:]*:(.*)$/gim)].map((match) =>
        (match[1] ?? "").trim(),
      );
      return name
        ? { contact: { name, emails }, warnings: [] }
        : { contact: null, warnings: ["Fiche sans nom"] };
    });
}
const serialize = (list: Pick<ContactContent, "name" | "emails">[]) =>
  list
    .map((contact) =>
      [
        "BEGIN:VCARD",
        "VERSION:4.0",
        `FN:${contact.name}`,
        ...contact.emails.map((email) => `EMAIL:${email}`),
        "END:VCARD",
      ].join("\r\n"),
    )
    .join("\r\n");
const pause = () => new Promise((resolve) => setTimeout(resolve, 120));

export const fakeContactsClient: ContactsClient = {
  async books() {
    await pause();
    failIfAsked();
    return { books };
  },
  async list(input) {
    await pause();
    failIfAsked();
    const query = fold(input.query ?? "");
    const matched = contacts.filter(
      (contact) =>
        !query ||
        fold(contact.name).includes(query) ||
        contact.emails.some((email) => fold(email).includes(query)),
    );
    const position = input.position ?? 0;
    return {
      contacts: matched.slice(position, position + (input.limit ?? 50)),
      position,
      total: matched.length,
      state: state(),
    };
  },
  async create(input) {
    await pause();
    const id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    contacts = [
      ...contacts,
      { id, ...input.contact, addressBookIds: [input.bookId] },
    ];
    bump();
    return { id };
  },
  async update(input) {
    await pause();
    const contact = find(input.contactId);
    contacts = contacts.map((item) =>
      item.id === contact.id ? { ...item, ...input.contact } : item,
    );
    bump();
    return { success: true as const };
  },
  async delete(input) {
    await pause();
    find(input.contactId);
    contacts = contacts.filter((item) => item.id !== input.contactId);
    bump();
    return { success: true as const };
  },
  async previewImport(input) {
    await pause();
    return {
      entries: parse(input.vcard).map((card, index) => ({
        index,
        contact: card.contact,
        duplicate:
          card.contact !== null &&
          contacts.some((contact) =>
            contact.emails.some((email) =>
              card.contact?.emails.includes(email),
            ),
          ),
        warnings: card.warnings,
      })),
    };
  },
  async import(input) {
    await pause();
    const cards = parse(input.vcard);
    let imported = 0;
    for (const card of cards)
      if (card.contact) {
        contacts = [
          ...contacts,
          {
            id: `i${version}-${imported}`,
            ...card.contact,
            addressBookIds: [input.bookId],
          },
        ];
        imported += 1;
      }
    bump();
    return { imported, skipped: cards.length - imported };
  },
  async export(input) {
    await pause();
    return {
      vcard: serialize(
        contacts.filter((contact) => input.ids.includes(contact.id)),
      ),
      warnings: [],
    };
  },
  async suggest(input) {
    await pause();
    const query = fold(input.query);
    return {
      suggestions: contacts
        .filter((contact) => fold(contact.name).includes(query))
        .flatMap((contact) =>
          contact.emails.map((email) => ({
            name: contact.name,
            email,
            source: "contact" as const,
          })),
        )
        .slice(0, input.limit ?? 10),
    };
  },
};
