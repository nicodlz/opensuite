import { describe, expect, it, vi } from "vitest";
import { JmapClient, type Session } from "../src/index.ts";

const session: Session = {
  capabilities: {},
  accounts: {},
  primaryAccounts: {},
  username: "user",
  apiUrl: "https://mail.example.test/jmap/",
  uploadUrl: "https://mail.example.test/upload/{accountId}",
  downloadUrl:
    "https://mail.example.test/download/{accountId}/{blobId}/{name}?type={type}",
  state: "s",
};

describe("JMAP folder creation", () => {
  it("sends a root Mailbox/set and returns the server id", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(
        Response.json({
          methodResponses: [
            [
              "Mailbox/set",
              { accountId: "account", created: { item: { id: "box" } } },
              "0",
            ],
          ],
          sessionState: "s",
        }),
      ),
    );
    const client = new JmapClient("https://mail.example.test", {
      authorization: "Basic test",
      fetch,
    });
    const result = await client.createMailbox(session, "account", "Projects");
    expect(
      result.match(
        (value) => value,
        () => null,
      ),
    ).toEqual({ id: "box" });
    const init = fetch.mock.calls[0]?.[1];
    const body: unknown = JSON.parse(
      typeof init?.body === "string" ? init.body : "{}",
    );
    expect(body).toMatchObject({
      methodCalls: [
        [
          "Mailbox/set",
          {
            accountId: "account",
            create: { item: { name: "Projects", parentId: null } },
          },
          "0",
        ],
      ],
    });
  });

  it("does not treat a rejected or ambiguous creation as success", async () => {
    const client = new JmapClient("https://mail.example.test", {
      authorization: "Basic test",
      fetch: () =>
        Promise.resolve(
          Response.json({
            methodResponses: [
              [
                "Mailbox/set",
                {
                  accountId: "account",
                  notCreated: { item: { type: "invalidProperties" } },
                },
                "0",
              ],
            ],
            sessionState: "s",
          }),
        ),
    });
    const result = await client.createMailbox(session, "account", "Taken");
    expect(
      result.match(
        () => null,
        (error) => error,
      ),
    ).toMatchObject({ kind: "set", type: "invalidProperties" });
  });
});
