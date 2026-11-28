import {
  ContactSchema,
  type Contact,
  type contactsContract,
} from "@opensuite/contracts";
import { z } from "zod";
import { ORPCError } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";

const names = [
  "Amélie Laurent",
  "Bastien Morel",
  "Camille Dubois",
  "Chloé Martin",
  "David Bernard",
  "Élodie Petit",
  "Fatou Diallo",
  "Gabriel Roux",
  "Hugo Lefèvre",
  "Inès Garcia",
  "Jules Fontaine",
  "Karim Benali",
  "Léa Moreau",
  "Lucas Girard",
  "Manon Lambert",
  "Nathan Bonnet",
  "Océane Faure",
  "Paul Mercier",
  "Quentin Blanc",
  "Rose Chevalier",
  "Sarah Cohen",
  "Thomas Robin",
  "Ulysse Perrin",
  "Victor Henry",
  "Wassim Haddad",
  "Yasmine Rahmani",
  "Zoé Marchand",
  "Camille Dubois",
];
const KEY = "contacts-fixture";
const slug = (name: string) =>
  name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, ".");
function load(): { version: number; contacts: Contact[] } {
  const saved = sessionStorage.getItem(KEY);
  if (saved)
    return z
      .object({ version: z.number(), contacts: z.array(ContactSchema) })
      .parse(JSON.parse(saved));
  return {
    version: 1,
    contacts: names.map((name, index) => ({
      id: `c${index}`,
      name,
      emails: [`${slug(name)}@example.test`],
      addressBookIds: [index % 3 === 0 ? "work" : "personal"],
    })),
  };
}
function save(data: { version: number; contacts: Contact[] }) {
  sessionStorage.setItem(KEY, JSON.stringify(data));
}
function mutate(state: string, change: (contacts: Contact[]) => Contact[]) {
  const data = load();
  if (state !== String(data.version))
    throw new ORPCError("CONFLICT", {
      status: 409,
      defined: true,
      message: "Address book changed",
    });
  save({ version: data.version + 1, contacts: change(data.contacts) });
}
const wait = <T>(value: T) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), 250));
function parse(vcard: string) {
  return vcard
    .split(/END:VCARD/i)
    .filter((card) => /BEGIN:VCARD/i.test(card))
    .map((card) => ({
      name: /^FN[^:]*:(.*)$/im.exec(card)?.[1]?.trim() ?? "",
      emails: [...card.matchAll(/^EMAIL[^:]*:(.*)$/gim)].map((m) =>
        (m[1] ?? "").trim(),
      ),
    }));
}
type Client = ContractRouterClient<typeof contactsContract>;
export const fakeContactsClient: Client = {
  books: () =>
    wait({
      books: [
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
      ],
    }),
  list(input) {
    const data = load();
    const query = (input.query ?? "").toLowerCase();
    const found = data.contacts.filter((c) =>
      [c.name, ...c.emails].some((v) => v.toLowerCase().includes(query)),
    );
    const position = input.position ?? 0;
    return wait({
      contacts: found.slice(position, position + (input.limit ?? 50)),
      state: String(data.version),
      position,
      total: found.length,
    });
  },
  create(input) {
    const id = `c${Date.now()}`;
    mutate(input.state, (list) => [
      ...list,
      { id, ...input.contact, addressBookIds: [input.bookId] },
    ]);
    return wait({ id });
  },
  update(input) {
    mutate(input.state, (list) =>
      list.map((c) =>
        c.id === input.contactId ? { ...c, ...input.contact } : c,
      ),
    );
    return wait({ success: true as const });
  },
  delete(input) {
    mutate(input.state, (list) => list.filter((c) => c.id !== input.contactId));
    return wait({ success: true as const });
  },
  previewImport(input) {
    const stored = new Set(load().contacts.flatMap((c) => c.emails));
    return wait({
      entries: parse(input.vcard).map((contact, index) => ({
        index,
        contact: contact.name ? contact : null,
        duplicate: contact.emails.some((e) => stored.has(e)),
        warnings: contact.name ? [] : ["Nom manquant"],
      })),
    });
  },
  import(input) {
    const cards = parse(input.vcard).filter((c) => c.name);
    mutate(input.state, (list) => [
      ...list,
      ...cards.map((c, i) => ({
        id: `i${Date.now()}${i}`,
        ...c,
        addressBookIds: [input.bookId],
      })),
    ]);
    return wait({ imported: cards.length, skipped: 0 });
  },
  export(input) {
    const chosen = load().contacts.filter((c) => input.ids.includes(c.id));
    const vcard = chosen
      .map((c) =>
        [
          "BEGIN:VCARD",
          "VERSION:4.0",
          `FN:${c.name}`,
          ...c.emails.map((e) => `EMAIL:${e}`),
          "END:VCARD",
        ].join("\r\n"),
      )
      .join("\r\n");
    return wait({ vcard, warnings: [] });
  },
  suggest: () => wait({ suggestions: [] }),
};
