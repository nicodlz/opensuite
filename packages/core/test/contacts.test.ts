import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  contactVcardCodec,
  parseCards,
  serializeCards,
} from "../src/adapters/contacts.ts";

const testCard = (name: string) =>
  `BEGIN:VCARD\nVERSION:4.0\nFN:${name}\nEMAIL:${name}@example.test\nEND:VCARD\n`;

describe("vCard conversion", () => {
  it("handles escaped names, folded lines and multiple cards while preserving notes and email metadata", () => {
    const source =
      "BEGIN:VCARD\r\nVERSION:4.0\r\nFN:Anne\\,\r\n Example\r\nEMAIL;TYPE=work:anne@example.test\r\nNOTE:Not retained\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Other\r\nEMAIL:other@example.test\r\nEND:VCARD\r\n";
    const parsed = parseCards(source);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.contact).toMatchObject({
      name: "Anne,Example",
      emails: ["anne@example.test"],
    });
    expect(parsed[0]?.warnings).toEqual([]);
    const exported = serializeCards(
      parsed.flatMap((entry) => (entry.contact ? [entry.contact] : [])),
    );
    expect(exported).toContain("NOTE:Not retained");
    expect(exported.toLowerCase()).toContain("type=work");
    expect(parseCards(exported).map((entry) => entry.contact?.name)).toEqual([
      "Anne,Example",
      "Other",
    ]);
  });
  it("reports malformed and unsupported cards, and rejects excessive input", () => {
    expect(
      parseCards(
        "BEGIN:VCARD\nVERSION:4.0\nFN:Invalid\nEMAIL:nope\nEND:VCARD\n",
      )[0]?.contact,
    ).toBeNull();
    expect(
      parseCards("BEGIN:VCARD\nVERSION:2.1\nFN:Old\nEND:VCARD\n")[0]?.contact,
    ).toBeNull();
    expect(parseCards("not a card")[0]?.contact).toBeNull();
    expect(() => parseCards("x".repeat(250_001))).toThrow("too large");
    expect(() =>
      parseCards("BEGIN:VCARD\nVERSION:4.0\nFN:X\nEND:VCARD\n".repeat(101)),
    ).toThrow("too many cards");
  });
  it("handles large malformed framing without repeatedly scanning the input", () => {
    expect(parseCards("BEGIN:VCARD\n".repeat(20_000))[0]?.contact).toBeNull();
    expect(
      parseCards(`BEGIN:VCARD${"\n".repeat(249_000)}`)[0]?.contact,
    ).toBeNull();
  });
  it("preserves email metadata by address when emails are reordered or removed", () => {
    const card = {
      id: "one",
      addressBookIds: { book: true },
      name: { full: "Example" },
      emails: {
        work: { address: "a@example.test", contexts: { work: true } },
        private: {
          address: "b@example.test",
          contexts: { private: true },
          pref: 1,
        },
      },
    };
    expect(
      contactVcardCodec.patch(card, {
        name: "Example",
        emails: ["b@example.test", "a@example.test"],
      }),
    ).toEqual({ "name/full": "Example" });
    expect(
      contactVcardCodec.patch(card, {
        name: "Example",
        emails: ["b@example.test", "new@example.test"],
      }),
    ).toEqual({
      "name/full": "Example",
      "emails/opensuite1": { address: "new@example.test" },
      "emails/work": null,
    });
  });
  it("projects externally stored contacts without applying create limits", () => {
    const addresses = [
      "ops@localhost",
      ...Array.from({ length: 21 }, (_, i) => `p${String(i)}@example.test`),
    ];
    const card = {
      id: "external",
      addressBookIds: { book: true },
      name: null,
      emails: Object.fromEntries(
        addresses.map((address, i) => [String(i), { address }]),
      ),
    };
    expect(contactVcardCodec.project(card)).toEqual({
      id: "external",
      addressBookIds: ["book"],
      name: "",
      emails: addresses,
    });
    expect(
      contactVcardCodec.patch(card, { name: "New name", emails: addresses }),
    ).toEqual({ name: { full: "New name" } });
    expect(serializeCards([contactVcardCodec.content(card)])).toContain(
      "EMAIL:ops@localhost",
    );
  });
  it("matches exact addresses before case-insensitive fallbacks", () => {
    const card = {
      id: "case",
      addressBookIds: { book: true },
      name: { full: "Example" },
      emails: {
        lower: { address: "person@example.test", label: "lower" },
        upper: { address: "Person@example.test", label: "upper" },
      },
    };
    expect(
      contactVcardCodec.patch(card, {
        name: "Example",
        emails: ["Person@example.test", "person@example.test"],
      }),
    ).toEqual({ "name/full": "Example" });
    expect(
      contactVcardCodec.patch(
        { ...card, emails: { lower: card.emails.lower } },
        {
          name: "Example",
          emails: ["person@EXAMPLE.test"],
        },
      ),
    ).toEqual({
      "name/full": "Example",
      "emails/lower/address": "person@EXAMPLE.test",
    });
  });
});

it("limits concurrent contacts work per actor without blocking another actor", async () => {
  const { createContactsService } = await import("../src/services/contacts.ts");
  const { err } = await import("neverthrow");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const service = createContactsService({
    codec: contactVcardCodec,
    origin: "https://mail.example.test",
    store: {
      getForOwner: async () => {
        await gate;
        return err({ kind: "not_found" });
      },
    },
  });
  const alice = {
    id: "alice",
    email: "alice@example.test",
    role: "user" as const,
  };
  const bob = { id: "bob", email: "bob@example.test", role: "user" as const };
  const first = service.books(alice, "default");
  const second = service.books(alice, "default");
  const third = await service.books(alice, "default");
  expect(third.isErr() && third.error.kind).toBe("rate_limited");
  const other = service.books(bob, "default");
  release();
  const results = await Promise.all([first, second, other]);
  expect(results.map((result) => result.isErr() && result.error.kind)).toEqual([
    "forbidden",
    "forbidden",
    "forbidden",
  ]);
});

it.each([
  { operation: "import" as const, changedDuringRead: false },
  { operation: "import" as const, changedDuringRead: true },
  { operation: "previewImport" as const, changedDuringRead: true },
])(
  "guards the import snapshot and reports partial writes: $operation / changed=$changedDuringRead",
  async ({ operation, changedDuringRead }) => {
    const { createContactsService } =
      await import("../src/services/contacts.ts");
    const { JmapClient, JmapCapability } = await import("@opensuite/jmap");
    const { ok } = await import("neverthrow");
    const origin = "https://mail.example.test";
    let sets = 0;
    let submitted: unknown;
    let contactState = "s";
    const fake: typeof fetch = (_url, init) => {
      if (init?.method !== "POST")
        return Promise.resolve(
          Response.json({
            capabilities: { [JmapCapability.contacts]: {} },
            accounts: {
              a: {
                name: "Alice",
                isPersonal: true,
                isReadOnly: false,
                accountCapabilities: { [JmapCapability.contacts]: {} },
              },
            },
            primaryAccounts: { [JmapCapability.contacts]: "a" },
            username: "alice",
            apiUrl: `${origin}/jmap`,
            downloadUrl: `${origin}/download`,
            uploadUrl: `${origin}/upload`,
            state: "s",
          }),
        );
      const data = z
        .object({
          methodCalls: z.array(z.tuple([z.string(), z.unknown(), z.string()])),
        })
        .parse(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
      const method = data.methodCalls[0]?.[0];
      if (method === "ContactCard/query" && changedDuringRead)
        contactState = "changed";
      const replies: Record<string, object> = {
        "AddressBook/get": {
          accountId: "a",
          state: "books",
          list: [
            {
              id: "book",
              name: "Book",
              isDefault: true,
              myRights: { mayRead: true, mayWrite: true, mayDelete: true },
            },
          ],
          notFound: [],
        },
        "ContactCard/query": {
          accountId: "a",
          queryState: "q",
          canCalculateChanges: false,
          position: 0,
          ids: [],
        },
        "ContactCard/get": {
          accountId: "a",
          state: contactState,
          list: [],
          notFound: [],
        },
        "ContactCard/set": {
          accountId: "a",
          newState: "next",
          created: { item0: { id: "created" } },
          notCreated: { item1: { type: "invalidProperties" } },
        },
      };
      if (method === "ContactCard/set") {
        sets++;
        submitted = data.methodCalls[0]?.[1];
      }
      return Promise.resolve(
        Response.json({
          methodResponses: [[method, replies[method ?? ""], "0"]],
          sessionState: "s",
        }),
      );
    };
    const service = createContactsService({
      codec: contactVcardCodec,
      origin,
      store: {
        getForOwner: () =>
          Promise.resolve(
            ok({
              accountId: "a",
              address: "alice@example.test",
              secret: "secret",
            }),
          ),
      },
      client: () =>
        new JmapClient(origin, { authorization: "test", fetch: fake }),
    });
    const result = await service[operation](
      { id: "alice", email: "alice@example.test", role: "user" },
      "default",
      {
        bookId: "book",
        state: "s",
        vcard:
          testCard("one").replace(
            "END:VCARD",
            "TEL;TYPE=cell:+33123456789\nEND:VCARD",
          ) + testCard("two"),
      },
    );
    expect(result.isOk()).toBe(!changedDuringRead);
    expect(result.isOk() ? result.value : result.error).toEqual(
      changedDuringRead
        ? { kind: "conflict" }
        : {
            imported: 1,
            skipped: 0,
            failed: [{ index: 1, reason: "invalidProperties" }],
          },
    );
    expect(sets).toBe(changedDuringRead ? 0 : 1);
    // The typed telephone of the accepted card reaches the server.
    const phone = z
      .object({
        create: z.object({
          item0: z.object({
            phones: z.object({
              p0: z.object({
                number: z.string(),
                features: z.record(z.string(), z.boolean()),
              }),
            }),
          }),
        }),
      })
      .safeParse(submitted);
    expect(phone.success ? phone.data.create.item0.phones.p0 : null).toEqual(
      changedDuringRead
        ? null
        : { number: "+33123456789", features: { mobile: true } },
    );
  },
);

it("does not synthesize recent recipients when the sent-mail source fails", async () => {
  const { createContactsService } = await import("../src/services/contacts.ts");
  const { JmapClient, JmapCapability } = await import("@opensuite/jmap");
  const { ok } = await import("neverthrow");
  const origin = "https://mail.example.test";
  const fake: typeof fetch = (_url, init) => {
    if (init?.method !== "POST")
      return Promise.resolve(
        Response.json({
          capabilities: { [JmapCapability.contacts]: {} },
          accounts: {
            a: {
              name: "Alice",
              isPersonal: true,
              isReadOnly: false,
              accountCapabilities: { [JmapCapability.contacts]: {} },
            },
          },
          primaryAccounts: {
            [JmapCapability.contacts]: "a",
            [JmapCapability.mail]: "a",
          },
          username: "alice",
          apiUrl: `${origin}/jmap`,
          downloadUrl: `${origin}/download`,
          uploadUrl: `${origin}/upload`,
          state: "s",
        }),
      );
    const data = z
      .object({
        methodCalls: z.array(z.tuple([z.string(), z.unknown(), z.string()])),
      })
      .parse(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
    const method = data.methodCalls[0]?.[0];
    if (method === "Mailbox/get")
      return Promise.resolve(new Response("offline", { status: 503 }));
    return Promise.resolve(
      Response.json({
        methodResponses: [
          [
            method,
            {
              accountId: "a",
              queryState: "s",
              canCalculateChanges: false,
              position: 0,
              ids: [],
            },
            "0",
          ],
        ],
        sessionState: "s",
      }),
    );
  };
  const service = createContactsService({
    codec: contactVcardCodec,
    origin,
    store: {
      getForOwner: () =>
        Promise.resolve(
          ok({
            accountId: "a",
            address: "alice@example.test",
            secret: "secret",
          }),
        ),
    },
    client: () =>
      new JmapClient(origin, { authorization: "test", fetch: fake }),
  });
  const result = await service.suggest(
    { id: "alice", email: "alice@example.test", role: "user" },
    "default",
    { query: "a", limit: 10 },
  );
  expect(result.isErr() && result.error.kind).toBe("unavailable");
});

it("round trips multiple typed phone numbers and preserves existing metadata on edits", () => {
  const source =
    "BEGIN:VCARD\r\nVERSION:4.0\r\nFN:Zoë\r\nTEL;TYPE=home,cell:+33123456789\r\nTEL;TYPE=work,voice:+442012345678\r\nEND:VCARD\r\n";
  const parsed = parseCards(source)[0];
  const typed = [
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
  ];
  expect(parsed?.contact).toMatchObject({
    name: "Zoë",
    emails: [],
    phoneDetails: { p0: typed[0], p1: typed[1] },
  });
  expect(parsed?.warnings).toEqual([]);
  if (!parsed?.contact) throw new Error("Expected contact");
  // Clients that only know the simple list see the same typed numbers.
  expect(contactVcardCodec.preview([parsed], [])[0]?.contact?.phones).toEqual([
    { id: "p0", ...typed[0] },
    { id: "p1", ...typed[1] },
  ]);
  expect(parseCards(serializeCards([parsed.contact]))[0]?.contact).toEqual(
    parsed.contact,
  );
  const card = {
    id: "x",
    addressBookIds: { b: true },
    name: { full: "Zoë" },
    phones: {
      a: {
        number: "+33123456789",
        contexts: { private: true as const },
        features: { mobile: true as const },
        pref: 1,
      },
      b: { number: "+442012345678", contexts: { work: true as const } },
    },
    notes: { n: { note: "keep" } },
  };
  expect(contactVcardCodec.patch(card, { name: "Zoë", emails: [] })).toEqual({
    "name/full": "Zoë",
  });
  expect(
    contactVcardCodec.patch(card, {
      name: "Zoë",
      emails: [],
      phones: [
        {
          number: "+33123456789",
          contexts: { work: true },
          features: { mobile: true },
        },
      ],
    }),
  ).toEqual({
    "name/full": "Zoë",
    "phones/a/contexts": { work: true },
    "phones/b": null,
  });
  // Native phone metadata such as `pref` is kept, so nothing is reported lost.
  expect(contactVcardCodec.warnings(card)).toEqual([]);
});

it("retains custom telephone types and parameters", () => {
  const parsed = parseCards(
    "BEGIN:VCARD\nVERSION:4.0\nFN:X\nTEL;TYPE=custom;PREF=1:+123\nEND:VCARD\n",
  )[0];
  expect(parsed?.warnings).toEqual([]);
  expect(parsed?.contact?.phoneDetails?.["p0"]).toMatchObject({
    number: "+123",
    contexts: { custom: true },
    pref: 1,
  });
  expect(serializeCards(parsed?.contact ? [parsed.contact] : [])).toContain(
    "TEL;TYPE=custom;PREF=1:+123",
  );
});

it("exports prototype-named types as strings and keeps them as metadata", () => {
  const card = {
    id: "x",
    addressBookIds: { b: true },
    phones: {
      p: {
        number: "+123",
        contexts: { constructor: true as const },
        features: { toString: true as const },
      },
    },
  };
  const text = serializeCards([contactVcardCodec.content(card)]);
  expect(text).toContain("constructor");
  expect(text).toContain("toString");
  expect(contactVcardCodec.content(card).phones).toEqual([
    {
      id: "p",
      number: "+123",
      contexts: { constructor: true },
      features: { toString: true },
    },
  ]);
  expect(contactVcardCodec.warnings(card)).toEqual([]);
  expect(parseCards(text)[0]?.warnings.length).toBeGreaterThan(0);
});

it("preserves phone metadata across number edits and rejects ambiguous edits", () => {
  const card = {
    id: "x",
    addressBookIds: { b: true },
    phones: {
      "a/b": { number: "+1", pref: 1, label: "keep" },
      b: { number: "+2", pref: 2 },
    },
  };
  expect(
    contactVcardCodec.patch(card, {
      name: "X",
      emails: [],
      phones: [
        { id: "a/b", number: "+3" },
        { id: "b", number: "+4" },
      ],
    }),
  ).toEqual({
    name: { full: "X" },
    "phones/a~1b/number": "+3",
    "phones/b/number": "+4",
  });
  expect(() =>
    contactVcardCodec.patch(card, {
      name: "X",
      emails: [],
      phones: [{ number: "+3" }, { number: "+4" }],
    }),
  ).toThrow("Invalid or ambiguous phone update");
  expect(() =>
    contactVcardCodec.patch(
      { ...card, phones: { "a/b": card.phones["a/b"] } },
      {
        name: "X",
        emails: [],
        phones: [{ number: "+3" }],
      },
    ),
  ).toThrow("Invalid or ambiguous phone update");
  expect(() =>
    contactVcardCodec.patch(card, {
      name: "X",
      emails: [],
      phones: [{ id: "b", number: "+2" }, { number: "+3" }],
    }),
  ).toThrow("Invalid or ambiguous phone update");
});

it("preserves omitted phone types while allowing explicit changes", () => {
  const card = {
    id: "x",
    addressBookIds: { b: true },
    name: { full: "X" },
    phones: {
      a: {
        number: "+1",
        contexts: { private: true as const },
        features: { mobile: true as const },
        pref: 1,
      },
    },
  };
  expect(
    contactVcardCodec.patch(card, {
      name: "X",
      emails: [],
      phones: [{ id: "a", number: "+2" }],
    }),
  ).toEqual({ "name/full": "X", "phones/a/number": "+2" });
  expect(
    contactVcardCodec.patch(card, {
      name: "X",
      emails: [],
      phones: [{ number: "+1" }],
    }),
  ).toEqual({ "name/full": "X" });
  expect(
    contactVcardCodec.patch(card, {
      name: "X",
      emails: [],
      phones: [{ id: "a", number: "+1", contexts: {} }],
    }),
  ).toEqual({ "name/full": "X", "phones/a/contexts": {} });
});

it("rejects indistinguishable duplicate phone numbers without IDs", () => {
  const card = {
    id: "c",
    addressBookIds: { b: true },
    phones: {
      a: { number: "+1", label: "private" },
      b: { number: "+1", label: "work" },
    },
  };
  expect(() =>
    contactVcardCodec.patch(card, {
      name: "X",
      emails: [],
      phones: [{ number: "+1" }],
    }),
  ).toThrow("Invalid or ambiguous phone update");
  const single = { ...card, phones: { b: card.phones.b } };
  expect(() =>
    contactVcardCodec.patch(single, {
      name: "X",
      emails: [],
      phones: [{ number: "+1" }, { number: "+1" }],
    }),
  ).toThrow("Invalid or ambiguous phone update");
  expect(
    contactVcardCodec.patch(single, {
      name: "X",
      emails: [],
      phones: [{ id: "b", number: "+1" }, { number: "+1" }],
    }),
  ).toEqual({ name: { full: "X" }, "phones/opensuite1": { number: "+1" } });
  expect(
    contactVcardCodec.patch(card, {
      name: "X",
      emails: [],
      phones: [
        { id: "b", number: "+2" },
        { id: "a", number: "+1" },
      ],
    }),
  ).toEqual({ name: { full: "X" }, "phones/b/number": "+2" });
});
