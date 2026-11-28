import { createDatabase, createScheduledSendStore } from "@opensuite/db";
import { JmapClient } from "@opensuite/jmap";
import { err, ok } from "neverthrow";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createMailService } from "../src/services/mail.ts";

const actor = {
  id: "alice",
  email: "alice@example.test",
  role: "user" as const,
};
const origin = "https://mail.example.test";
const mailboxes = [
  { id: "inbox", name: "Inbox", role: "inbox", parentId: null },
  { id: "work", name: "Work", role: null, parentId: null },
  { id: "personal", name: "Personal", role: null, parentId: null },
];
const email = (
  id: string,
  mailboxIds: Record<string, boolean>,
  draft = false,
) => ({
  id,
  blobId: `blob-${id}`,
  threadId: "thread",
  mailboxIds,
  keywords: draft ? { $draft: true } : {},
  receivedAt: "2026-01-01T00:00:00Z",
  subject: "Hello",
  from: null,
  to: null,
  messageId: null,
  attachments: [],
});

function fixture(
  options: { draft?: boolean; stale?: boolean; guarded?: boolean } = {},
) {
  const requests: { method: string; args: Record<string, unknown> }[] = [];
  let createResult: "ok" | "invalid" | "network" = "ok";
  let updateConflict = false;
  let reads = 0;
  let guarded: string[] = [];
  let begun = "";
  const store = {
    getForOwner: (owner: string, accountId: string) =>
      Promise.resolve(
        owner === "alice" && accountId === "default"
          ? ok({
              accountId: "owned",
              address: actor.email,
              secret: "server-only",
            })
          : err({ kind: "not_found" }),
      ),
  };
  const fetch: typeof globalThis.fetch = (_url, init) => {
    if (init?.method !== "POST")
      return Promise.resolve(
        Response.json({
          capabilities: {},
          accounts: {},
          primaryAccounts: { "urn:ietf:params:jmap:mail": "account" },
          username: "alice",
          apiUrl: `${origin}/jmap`,
          uploadUrl: `${origin}/upload/{accountId}`,
          downloadUrl: `${origin}/download/{accountId}/{blobId}/{name}?type={type}`,
          state: "s",
        }),
      );
    const body: unknown = JSON.parse(
      typeof init.body === "string" ? init.body : "{}",
    );
    const calls = z
      .object({
        methodCalls: z.array(
          z.tuple([z.string(), z.record(z.string(), z.unknown()), z.string()]),
        ),
      })
      .parse(body).methodCalls;
    const call = calls[0];
    if (!call) throw new Error("Missing JMAP call");
    const [method, args, id] = call;
    requests.push({ method, args });
    let responseMethod = method;
    let data: object = {};
    if (method === "Mailbox/get")
      data = {
        accountId: "account",
        state: "s",
        list: mailboxes,
        notFound: [],
      };
    if (method === "Mailbox/set") {
      if (createResult === "network")
        return Promise.reject(new Error("offline"));
      data =
        createResult === "invalid"
          ? {
              accountId: "account",
              notCreated: { item: { type: "invalidProperties" } },
            }
          : { accountId: "account", created: { item: { id: "new-folder" } } };
    }
    if (method === "Thread/get")
      data = {
        accountId: "account",
        state: "s",
        list: [{ id: "thread", emailIds: options.draft ? ["a"] : ["a", "b"] }],
        notFound: [],
      };
    if (method === "Email/get") {
      reads += 1;
      const ids = z.array(z.string()).parse(args["ids"]);
      const source =
        options.stale && reads > 1
          ? { work: true }
          : { inbox: true, work: true };
      const messages = [
        email("a", source, options.draft),
        email("b", { work: true }),
      ];
      data = {
        accountId: "account",
        state: "state-1",
        list: messages.filter((item) => ids.includes(item.id)),
        notFound: [],
      };
    }
    if (method === "Email/set") {
      if (updateConflict) {
        responseMethod = "error";
        data = { type: "stateMismatch" };
      } else {
        const updates = z.record(z.string(), z.unknown()).parse(args["update"]);
        data = {
          accountId: "account",
          updated: Object.fromEntries(
            Object.keys(updates).map((key) => [key, null]),
          ),
        };
      }
    }
    return Promise.resolve(
      Response.json({
        methodResponses: [[responseMethod, data, id]],
        sessionState: "s",
      }),
    );
  };
  const client = () =>
    new JmapClient(origin, { authorization: "Basic test", fetch });
  const db = options.guarded
    ? createDatabase("postgresql://user:password@localhost:5432/test").match(
        (value) => value,
        () => {
          throw new Error("Invalid test database URL");
        },
      )
    : undefined;
  const service = createMailService({
    origin,
    store,
    client,
    ...(db
      ? {
          scheduledStore: createScheduledSendStore(db),
          guardDraft: <T>(
            _connection: unknown,
            ids: string[],
            work: (
              begin: (
                phase: "destroy" | "send" | "mutation",
                state?: string,
              ) => Promise<string | undefined>,
            ) => Promise<T>,
          ) => {
            guarded = ids;
            return work((phase, state) => {
              begun = `${phase}:${state ?? ""}`;
              return Promise.resolve(undefined);
            });
          },
        }
      : {}),
  });
  return {
    service,
    requests,
    setCreateResult: (value: typeof createResult) => {
      createResult = value;
    },
    setConflict: () => {
      updateConflict = true;
    },
    guard: () => ({ guarded, begun }),
  };
}

describe("mail folders", () => {
  it("creates a trimmed folder only in the owner's account", async () => {
    const { service, requests } = fixture();
    const result = await service.createMailbox(
      actor,
      "default",
      "  Projects  ",
    );
    expect(
      result.match(
        (value) => value,
        () => null,
      ),
    ).toEqual({ id: "new-folder" });
    expect(
      requests.find((item) => item.method === "Mailbox/set")?.args,
    ).toMatchObject({
      accountId: "account",
      create: { item: { name: "Projects", parentId: null } },
    });
    const rejected = await service.createMailbox(
      { ...actor, id: "bob" },
      "default",
      "Private",
    );
    expect(
      rejected.match(
        () => null,
        (error) => error.kind,
      ),
    ).toBe("forbidden");
    expect(
      requests.filter((item) => item.method === "Mailbox/set"),
    ).toHaveLength(1);
  });

  it("rejects invalid names and reports failed or uncertain creation", async () => {
    const { service, setCreateResult } = fixture();
    expect(
      (await service.createMailbox(actor, "default", "  ")).match(
        () => null,
        (error) => error.kind,
      ),
    ).toBe("validation");
    setCreateResult("invalid");
    expect(
      (await service.createMailbox(actor, "default", "Taken")).match(
        () => null,
        (error) => error.kind,
      ),
    ).toBe("validation");
    setCreateResult("network");
    expect(
      (await service.createMailbox(actor, "default", "Unknown")).match(
        () => null,
        (error) => error.kind,
      ),
    ).toBe("unavailable");
  });

  it("moves only messages in the source and preserves other memberships", async () => {
    const { service, requests } = fixture();
    const result = await service.action(actor, "default", "thread", {
      type: "move",
      mailboxId: "personal",
      fromMailboxId: "inbox",
    });
    expect(result.isOk()).toBe(true);
    expect(requests.find((item) => item.method === "Email/set")?.args).toEqual({
      accountId: "account",
      ifInState: "state-1",
      update: { a: { "mailboxIds/inbox": null, "mailboxIds/personal": true } },
    });
  });

  it("rejects foreign folders, unrelated messages and stale source memberships", async () => {
    const { service, requests } = fixture();
    const action = (
      mailboxId: string,
      fromMailboxId: string,
      messageIds?: string[],
    ) =>
      service.action(
        actor,
        "default",
        "thread",
        { type: "move", mailboxId, fromMailboxId },
        messageIds,
      );
    expect(
      (await action("other-account", "inbox")).match(
        () => null,
        (error) => error.kind,
      ),
    ).toBe("not_found");
    expect(
      (await action("work", "missing")).match(
        () => null,
        (error) => error.kind,
      ),
    ).toBe("not_found");
    expect(
      (await action("work", "inbox", ["elsewhere"])).match(
        () => null,
        (error) => error.kind,
      ),
    ).toBe("not_found");
    expect(
      (await action("inbox", "inbox")).match(
        () => null,
        (error) => error.kind,
      ),
    ).toBe("validation");
    const stale = fixture({ stale: true });
    expect(
      (
        await stale.service.action(actor, "default", "thread", {
          type: "move",
          mailboxId: "personal",
          fromMailboxId: "inbox",
        })
      ).match(
        () => null,
        (error) => error.kind,
      ),
    ).toBe("conflict");
    expect(requests.filter((item) => item.method === "Email/set")).toHaveLength(
      0,
    );
    expect(
      stale.requests.filter((item) => item.method === "Email/get"),
    ).toHaveLength(2);
    expect(
      stale.requests.filter((item) => item.method === "Email/set"),
    ).toHaveLength(0);
  });

  it("reports concurrent server changes without retrying", async () => {
    const { service, requests, setConflict } = fixture();
    setConflict();
    const result = await service.action(actor, "default", "thread", {
      type: "move",
      mailboxId: "personal",
      fromMailboxId: "work",
    });
    expect(
      result.match(
        () => null,
        (error) => error.kind,
      ),
    ).toBe("conflict");
    expect(requests.filter((item) => item.method === "Email/set")).toHaveLength(
      1,
    );
  });

  it("continues to guard draft writes during a move", async () => {
    const { service, guard } = fixture({ draft: true, guarded: true });
    const result = await service.action(actor, "default", "thread", {
      type: "move",
      mailboxId: "personal",
      fromMailboxId: "inbox",
    });
    expect(result.isOk()).toBe(true);
    expect(guard()).toEqual({ guarded: ["a"], begun: "mutation:state-1" });
  });
});
