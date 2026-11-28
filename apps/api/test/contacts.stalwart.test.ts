import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { createReadinessService } from "@opensuite/core";
import { contactVcardCodec } from "@opensuite/core/adapters/contacts";
import { createContactsService } from "@opensuite/core/services/contacts";
import { JmapCapability, JmapClient, type JmapResult } from "@opensuite/jmap";
import { StalwartAdmin } from "@opensuite/jmap/admin";
import { err, ok } from "neverthrow";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { ContactContentSchema, ContactSchema } from "@opensuite/contracts";
import { buildServer } from "../src/server.ts";

const run = promisify(execFile);
const project = `contacts-${(process.env["OPENSUITE_RUN_ID"] ?? randomBytes(6).toString("hex")).toLowerCase().replace(/[^a-z0-9-]/g, "-")}-${randomBytes(3).toString("hex")}`;
const compose = async (...args: string[]) =>
  (
    await run(
      "docker",
      [
        "compose",
        "-p",
        project,
        "-f",
        "deploy/stalwart/compose.stalwart-test.yaml",
        ...args,
      ],
      { cwd: new URL("../../../", import.meta.url), maxBuffer: 4_000_000 },
    )
  ).stdout;
const value = <T>(result: JmapResult<T>): T => {
  if (result.isErr()) throw new Error(JSON.stringify(result.error));
  return result.value;
};
let base: string;
let alice: JmapClient;
let aliceId: string;
let aliceAccount: string;
let bobAccount: string;
let aliceSecret: string;
let bobSecret: string;
let app: Awaited<ReturnType<typeof buildServer>>;
let closeApp = async () => {};
const origin = "https://suite.example.test";
const now = () => performance.now();
const read = <T>(response: { body: string }, schema: z.ZodType<T>): T =>
  schema.parse(JSON.parse(response.body));
const booksSchema = z.object({
  books: z
    .array(
      z.object({
        id: z.string(),
        mayRead: z.boolean(),
        mayWrite: z.boolean(),
        mayDelete: z.boolean(),
      }),
    )
    .min(1),
});
const listSchema = z.object({
  state: z.string(),
  contacts: z.array(ContactSchema),
});
const previewSchema = z.object({
  entries: z.array(
    z.object({
      contact: ContactContentSchema.nullable(),
      duplicate: z.boolean(),
      warnings: z.array(z.string()),
    }),
  ),
});
const exportSchema = z.object({ vcard: z.string() });
const suggestionSchema = z.object({
  suggestions: z.array(
    z.object({ name: z.string(), email: z.string(), source: z.string() }),
  ),
});
const headers = (user: string) => ({ origin, cookie: user });
const post = (user: string, path: string, payload: object) =>
  app.inject({
    method: "POST",
    url: `/contacts/${path}`,
    headers: headers(user),
    payload: { accountId: "default", ...payload },
  });

beforeAll(async () => {
  try {
    await compose("up", "-d");
    const port = (await compose("port", "stalwart", "8080"))
      .trim()
      .split(":")
      .at(-1);
    base = `http://127.0.0.1:${port}`;
    const ready = async (remaining: number): Promise<void> => {
      try {
        if ((await fetch(`${base}/healthz/ready`)).ok) return;
      } catch {
        /* starting */
      }
      if (!remaining) throw new Error("Stalwart unavailable");
      await new Promise((resolve) => setTimeout(resolve, 500));
      await ready(remaining - 1);
    };
    await ready(120);
    const admin = new StalwartAdmin(base, {
      username: "admin",
      password: "integration-password",
    });
    const domain = value(await admin.createDomain("example.test"));
    aliceAccount = value(
      await admin.createAccount("alice", domain.id, "unused-primary-password"),
    ).id;
    bobAccount = value(
      await admin.createAccount("bob", domain.id, "unused-primary-password"),
    ).id;
    aliceSecret = value(await admin.createAppPassword(aliceAccount)).secret;
    bobSecret = value(await admin.createAppPassword(bobAccount)).secret;
    const client = (user: string, secret: string) =>
      new JmapClient(base, {
        authorization: `Basic ${Buffer.from(`${user}@example.test:${secret}`).toString("base64")}`,
        rewriteSessionUrlsToOrigin: base,
      });
    alice = client("alice", aliceSecret);
    const session = value(await alice.discover());
    aliceId = session.primaryAccounts[JmapCapability.contacts] ?? "";
    const contacts = createContactsService({
      codec: contactVcardCodec,
      origin: base,
      store: {
        getForOwner: (userId, accountId) =>
          Promise.resolve(
            (accountId === "default" ||
              accountId === (userId === "alice" ? aliceAccount : bobAccount)) &&
              ["alice", "bob"].includes(userId)
              ? ok({
                  accountId: userId === "alice" ? aliceAccount : bobAccount,
                  address: `${userId}@example.test`,
                  secret: userId === "alice" ? aliceSecret : bobSecret,
                })
              : err({ kind: "not_found" }),
          ),
      },
    });
    app = await buildServer({
      config: { logLevel: "silent" },
      monotonicMs: now,
      readiness: createReadinessService({
        probes: [],
        timeoutMs: 500,
        now: () => new Date(),
        monotonicMs: now,
      }),
      contacts,
      identity: {
        publicOrigin: origin,
        handler: () => Promise.resolve(new Response()),
        actor: (h) => {
          const id = h.get("cookie");
          return Promise.resolve(
            id === "alice" || id === "bob"
              ? { id, email: `${id}@example.test`, role: "user" }
              : null,
          );
        },
      },
    });
    closeApp = () => app.close();
  } catch (error) {
    await compose("down", "-v", "--remove-orphans");
    throw error;
  }
}, 180_000);
afterAll(async () => {
  await closeApp();
  await compose("down", "-v", "--remove-orphans");
}, 180_000);

describe("pinned Stalwart Contacts with an inherited-permission app password", () => {
  it("discovers JMAP Contacts and supports CRUD, search, conflicts and account isolation through HTTP", async () => {
    // v1.0.1 advertises Contacts and accepts AddressBook/get and ContactCard query/get/set for a provisioned user.
    const session = value(await alice.discover());
    expect(session.capabilities).toHaveProperty(JmapCapability.contacts);
    expect(session.accounts[aliceId]?.accountCapabilities).toHaveProperty(
      JmapCapability.contacts,
    );
    expect((await post("", "books", {})).statusCode).toBe(401);
    const books = read(await post("alice", "books", {}), booksSchema).books;
    expect(books[0]).toMatchObject({
      mayRead: true,
      mayWrite: true,
      mayDelete: true,
    });
    const bookId = books[0]?.id ?? "";
    const initial = read(await post("alice", "list", {}), listSchema);
    const created = await post("alice", "create", {
      bookId,
      state: initial.state,
      contact: {
        name: "Ada",
        emails: ["ada@example.test", "second@example.test"],
      },
    });
    expect(created.statusCode).toBe(200);
    const id = read(created, z.object({ id: z.string() })).id;
    expect(
      (
        await post("alice", "create", {
          bookId,
          state: initial.state,
          contact: { name: "Stale", emails: [] },
        })
      ).statusCode,
    ).toBe(409);
    const list = read(
      await post("alice", "list", { query: "ada", limit: 1 }),
      listSchema,
    );
    expect(list.contacts).toMatchObject([
      { id, name: "Ada", emails: ["ada@example.test", "second@example.test"] },
    ]);
    expect(
      read(await post("bob", "list", { query: "ada" }), listSchema).contacts,
    ).toEqual([]);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/contacts/list",
          headers: headers("bob"),
          payload: { accountId: aliceAccount },
        })
      ).statusCode,
    ).toBe(403);
    const extra = value(
      await alice.contacts.setContact(session, aliceId, {
        update: { [id]: { notes: { n: { note: "Keep this" } } } },
      }),
    );
    expect(extra.updated).toHaveProperty(id);
    const latest = read(await post("alice", "list", {}), listSchema);
    expect(
      (
        await post("alice", "update", {
          contactId: id,
          state: latest.state,
          contact: { name: "Ada Lovelace", emails: ["updated@example.test"] },
        })
      ).statusCode,
    ).toBe(200);
    const raw = value(await alice.contacts.contactCards(session, aliceId, [id]))
      .list[0];
    expect(raw?.["notes"]).toEqual({ n: { note: "Keep this" } });
    expect((await post("alice", "export", { ids: [id] })).json()).toMatchObject(
      { warnings: [expect.stringContaining("notes")] },
    );
    const updated = read(await post("alice", "list", {}), listSchema);
    expect(
      (await post("alice", "delete", { contactId: id, state: updated.state }))
        .statusCode,
    ).toBe(200);
    expect(
      (await post("alice", "delete", { contactId: id, state: updated.state }))
        .statusCode,
    ).toBe(404);
  });
  it("round trips typed phones through HTTP and preserves metadata when editing a number", async () => {
    const bookId =
      read(await post("alice", "books", {}), booksSchema).books[0]?.id ?? "";
    const state = read(await post("alice", "list", {}), listSchema).state;
    const created = await post("alice", "create", {
      bookId,
      state,
      contact: {
        name: "Phone only",
        emails: [],
        phones: [
          {
            number: "+33123456789",
            contexts: { private: true },
            features: { mobile: true },
          },
          {
            number: "+442012345678",
            contexts: { work: true },
            features: { voice: true },
          },
        ],
      },
    });
    expect(created.statusCode).toBe(200);
    const id = read(created, z.object({ id: z.string() })).id;
    const listed = read(await post("alice", "list", {}), listSchema);
    const phone = listed.contacts
      .find((item) => item.id === id)
      ?.phones?.find((item) => item.number === "+33123456789");
    expect(phone).toMatchObject({
      contexts: { private: true },
      features: { mobile: true },
    });
    expect(phone?.id).toBeTruthy();
    const exported = read(
      await post("alice", "export", { ids: [id] }),
      exportSchema,
    );
    const preview = read(
      await post("bob", "import/preview", { vcard: exported.vcard }),
      previewSchema,
    );
    expect(preview.entries[0]?.contact?.phones).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          number: "+33123456789",
          contexts: { private: true },
          features: { mobile: true },
        }),
      ]),
    );
    const listedContact = listed.contacts.find((item) => item.id === id);
    expect(listedContact?.phones).toHaveLength(2);
    if (!phone?.id || !listedContact?.phones)
      throw new Error("Phone IDs missing");
    const otherPhone = listedContact.phones.find(
      (item) => item.id !== phone.id,
    );
    if (!otherPhone?.id) throw new Error("Second phone ID missing");
    const session = value(await alice.discover());
    value(
      await alice.contacts.setContact(session, aliceId, {
        update: { [id]: { [`phones/${phone.id}/pref`]: 1 } },
      }),
    );
    const before = read(await post("alice", "list", {}), listSchema);
    const initialRaw = value(
      await alice.contacts.contactCards(session, aliceId, [id]),
    ).list[0];
    const invalid = [
      [{ id: "unknown", number: "+331" }],
      [
        { id: phone.id, number: "+331" },
        { id: phone.id, number: "+332" },
      ],
      [{ number: "+331" }, { number: "+332" }],
      [{ number: "+33123456789" }, { number: "+33123456789" }],
      [{ id: otherPhone.id, number: otherPhone.number }, { number: "+333" }],
    ];
    const checkInvalid = async (phones: (typeof invalid)[number]) => {
      const response = await post("alice", "update", {
        contactId: id,
        state: before.state,
        contact: { name: "Phone only", emails: [], phones },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: "VALIDATION" });
    };
    await checkInvalid(invalid[0] ?? []);
    await checkInvalid(invalid[1] ?? []);
    await checkInvalid(invalid[2] ?? []);
    await checkInvalid(invalid[3] ?? []);
    await checkInvalid(invalid[4] ?? []);
    expect(
      (
        await post("bob", "update", {
          contactId: id,
          state: before.state,
          contact: { name: "Intruder", emails: [], phones: invalid[0] },
        })
      ).statusCode,
    ).toBe(404);
    const afterInvalid = read(await post("alice", "list", {}), listSchema);
    expect(afterInvalid.state).toBe(before.state);
    expect(
      value(await alice.contacts.contactCards(session, aliceId, [id])).list[0],
    ).toEqual(initialRaw);
    const update = await post("alice", "update", {
      contactId: id,
      state: before.state,
      contact: {
        name: "Phone only",
        emails: [],
        phones: listedContact.phones.map((item) =>
          item.id === phone.id
            ? { id: phone.id, number: "+33111111111" }
            : item,
        ),
      },
    });
    expect(update.statusCode).toBe(200);
    const updated = read(await post("alice", "list", {}), listSchema);
    const savedRaw = value(
      await alice.contacts.contactCards(session, aliceId, [id]),
    ).list[0];
    const phoneMap = z
      .record(
        z.string(),
        z.object({ number: z.string(), pref: z.number().optional() }),
      )
      .parse(savedRaw?.["phones"]);
    expect(phoneMap[phone.id]).toMatchObject({
      number: "+33111111111",
      pref: 1,
    });
    expect(updated.contacts.find((item) => item.id === id)?.phones).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: phone.id,
          number: "+33111111111",
          contexts: { private: true },
          features: { mobile: true },
        }),
      ]),
    );
    expect(
      (await post("alice", "delete", { contactId: id, state: updated.state }))
        .statusCode,
    ).toBe(200);
  });
  it("adds email to a contact that had none", async () => {
    const bookId =
      read(await post("alice", "books", {}), booksSchema).books[0]?.id ?? "";
    const initial = read(await post("alice", "list", {}), listSchema);
    const created = await post("alice", "create", {
      bookId,
      state: initial.state,
      contact: { name: "No email", emails: [] },
    });
    expect(created.statusCode).toBe(200);
    const id = read(created, z.object({ id: z.string() })).id;
    const state = read(await post("alice", "list", {}), listSchema).state;
    const updated = await post("alice", "update", {
      contactId: id,
      state,
      contact: { name: "No email", emails: ["added@example.test"] },
    });
    expect(updated.statusCode).toBe(200);
    const current = read(await post("alice", "list", {}), listSchema);
    expect(current.contacts.find((card) => card.id === id)?.emails).toEqual([
      "added@example.test",
    ]);
    expect(
      (await post("alice", "delete", { contactId: id, state: current.state }))
        .statusCode,
    ).toBe(200);
  });
  it("keeps per-email metadata with its address through reorder and removal", async () => {
    const session = value(await alice.discover());
    const bookId =
      read(await post("alice", "books", {}), booksSchema).books[0]?.id ?? "";
    const created = value(
      await alice.contacts.setContact(session, aliceId, {
        create: {
          item: {
            "@type": "Card",
            name: { full: "Metadata" },
            addressBookIds: { [bookId]: true },
            emails: {
              work: { address: "work@example.test", contexts: { work: true } },
              home: {
                address: "home@example.test",
                contexts: { private: true },
                pref: 1,
              },
            },
          },
        },
      }),
    );
    const id = created.created?.["item"]?.id ?? "";
    expect(id).not.toBe("");
    const state = read(await post("alice", "list", {}), listSchema).state;
    expect(
      (
        await post("alice", "update", {
          contactId: id,
          state,
          contact: {
            name: "Metadata",
            emails: ["home@example.test", "work@example.test"],
          },
        })
      ).statusCode,
    ).toBe(200);
    const reordered = value(
      await alice.contacts.contactCards(session, aliceId, [id]),
    ).list[0];
    expect(Object.values(reordered?.emails ?? {})).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          address: "work@example.test",
          contexts: { work: true },
        }),
        expect.objectContaining({
          address: "home@example.test",
          contexts: { private: true },
          pref: 1,
        }),
      ]),
    );
    const nextState = read(await post("alice", "list", {}), listSchema).state;
    expect(
      (
        await post("alice", "update", {
          contactId: id,
          state: nextState,
          contact: { name: "Metadata", emails: ["home@example.test"] },
        })
      ).statusCode,
    ).toBe(200);
    const remaining = value(
      await alice.contacts.contactCards(session, aliceId, [id]),
    ).list[0];
    expect(Object.values(remaining?.emails ?? {})).toEqual([
      expect.objectContaining({
        address: "home@example.test",
        contexts: { private: true },
        pref: 1,
      }),
    ]);
    const finalState = read(await post("alice", "list", {}), listSchema).state;
    expect(
      (await post("alice", "delete", { contactId: id, state: finalState }))
        .statusCode,
    ).toBe(200);
  });
  it("lists, suggests and exports contacts written by other clients with non-TLD and many email addresses", async () => {
    const session = value(await alice.discover());
    const bookId =
      read(await post("alice", "books", {}), booksSchema).books[0]?.id ?? "";
    const addresses = [
      "ops@localhost",
      ...Array.from(
        { length: 21 },
        (_, i) => `external${String(i)}@example.test`,
      ),
    ];
    const created = value(
      await alice.contacts.setContact(session, aliceId, {
        create: {
          item: {
            "@type": "Card",
            name: { full: "External Ops" },
            addressBookIds: { [bookId]: true },
            emails: Object.fromEntries(
              addresses.map((address, i) => [`e${String(i)}`, { address }]),
            ),
          },
        },
      }),
    );
    const id = created.created?.["item"]?.id ?? "";
    expect(id).not.toBe("");
    const listed = await post("alice", "list", {});
    expect(listed.statusCode).toBe(200);
    const card = read(listed, listSchema).contacts.find(
      (item) => item.id === id,
    );
    expect(card?.emails).toHaveLength(addresses.length);
    expect(card?.emails).toContain("ops@localhost");
    const suggestions = read(
      await post("alice", "suggest", { query: "External Ops", limit: 30 }),
      suggestionSchema,
    );
    expect(suggestions.suggestions).toContainEqual({
      name: "External Ops",
      email: "ops@localhost",
      source: "contact",
    });
    const exported = await post("alice", "export", { ids: [id, id] });
    expect(exported.statusCode).toBe(200);
    const vcard = read(exported, exportSchema).vcard;
    expect(vcard).toContain("EMAIL:ops@localhost");
    const preview = read(
      await post("bob", "import/preview", { vcard }),
      previewSchema,
    );
    expect(preview.entries[0]?.contact?.emails).toHaveLength(addresses.length);
    const state = read(await post("alice", "list", {}), listSchema).state;
    expect(
      (await post("alice", "delete", { contactId: id, state })).statusCode,
    ).toBe(200);
  });
  it("previews and imports multiple vCards, reports loss and duplicates, and exports a round trip", async () => {
    const bookId =
      read(await post("alice", "books", {}), booksSchema).books[0]?.id ?? "";
    const state = read(await post("alice", "list", {}), listSchema).state;
    const vcard =
      "BEGIN:VCARD\r\nVERSION:4.0\r\nFN:One\\, Person\r\nEMAIL:one@example.test\r\nNOTE:private note\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:4.0\r\nFN:Duplicate\r\nEMAIL:one@example.test\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:4.0\r\nFN:Broken\r\nEMAIL:not-an-email\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Two\r\nEMAIL:two@example.test\r\nEND:VCARD\r\n";
    const preview = read(
      await post("alice", "import/preview", { vcard }),
      previewSchema,
    ).entries;
    expect(preview).toHaveLength(4);
    expect(preview[0]).toMatchObject({
      contact: { name: "One, Person" },
      warnings: [expect.stringContaining("NOTE")],
    });
    expect(preview[1]?.duplicate).toBe(true);
    expect(preview[2]?.contact).toBeNull();
    const imported = await post("alice", "import", { bookId, state, vcard });
    expect(imported.statusCode).toBe(200);
    expect(imported.json()).toEqual({ imported: 2, skipped: 2 });
    const list = read(await post("alice", "list", {}), listSchema);
    const exported = read(
      await post("alice", "export", { ids: list.contacts.map((c) => c.id) }),
      exportSchema,
    );
    const again = read(
      await post("bob", "import/preview", { vcard: exported.vcard }),
      previewSchema,
    ).entries;
    expect(
      again
        .map((e) => e.contact?.name)
        .toSorted((a, b) => (a ?? "").localeCompare(b ?? "")),
    ).toEqual(["One, Person", "Two"]);
  });
  it("reports large malformed vCard framing without blocking the HTTP service", async () => {
    const responses = await Promise.all(
      [
        "BEGIN:VCARD\n".repeat(20_000),
        `BEGIN:VCARD${"\n".repeat(249_000)}`,
      ].map((vcard) => post("alice", "import/preview", { vcard })),
    );
    for (const response of responses) {
      expect(response.statusCode).toBe(200);
      expect(read(response, previewSchema).entries[0]?.contact).toBeNull();
    }
  });
  it("uses only the owner's sent recipients, including Bcc, and deduplicates contacts", async () => {
    const session = value(await alice.discover());
    const sent = value(await alice.mailboxes(session, aliceId)).list.find(
      (b) => b.role === "sent",
    );
    expect(sent).toBeDefined();
    const raw = Buffer.from(
      "From: alice@example.test\r\nTo: one@example.test\r\nCc: Recent <recent@example.test>\r\nBcc: Secret <secret@example.test>\r\nSubject: Sent\r\nDate: Wed, 01 Jan 2025 00:00:00 +0000\r\n\r\nHello\r\n",
    );
    const blob = value(await alice.upload(session, aliceId, raw));
    value(
      await alice.importEmail(session, aliceId, {
        blobId: blob.blobId,
        mailboxIds: { [sent?.id ?? ""]: true },
      }),
    );
    expect(
      read(
        await post("alice", "suggest", { query: "example.test", limit: 20 }),
        suggestionSchema,
      ).suggestions,
    ).toEqual(
      expect.arrayContaining([
        { name: "One, Person", email: "one@example.test", source: "contact" },
        { name: "Secret", email: "secret@example.test", source: "recent" },
      ]),
    );
    expect(
      read(
        await post("bob", "suggest", { query: "secret", limit: 10 }),
        suggestionSchema,
      ).suggestions,
    ).toEqual([]);
  });
});
