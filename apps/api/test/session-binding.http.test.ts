import { describe, expect, it } from "vitest";
import { z } from "zod";
import { bindingFixture } from "./session-binding-fixture.ts";
import { boundGetPaths, boundPaths } from "../src/auth/session-binding.ts";

const origin = "http://suite.example.test";
const cookie = (value: string) => `test_session=${value}`;
describe("bound Mail and Contacts HTTP API", () => {
  it("ties every protected route and attachment to the actual actor and individual session", async () => {
    const { app, calls } = await bindingFixture(origin);
    try {
      const session = async (name: string) =>
        z
          .object({ binding: z.string(), user: z.object({ email: z.email() }) })
          .parse(
            (
              await app.inject({
                method: "GET",
                url: "/session/bound",
                headers: { cookie: cookie(name) },
              })
            ).json(),
          );
      const a1 = await session("a1");
      const a2 = await session("a2");
      const b = await session("b1");
      expect(a1.user.email).toBe("alice@example.test");
      expect(JSON.stringify(a1)).not.toContain("synthetic-secret-token");
      expect(JSON.stringify(a1)).not.toContain("sessionId");
      expect(new Set([a1.binding, a2.binding, b.binding]).size).toBe(3);
      const post = (
        path: string,
        who: string,
        binding?: string,
        payload: Record<string, unknown> = {},
      ) =>
        app.inject({
          method: "POST",
          url: path,
          headers: {
            origin,
            cookie: cookie(who),
            ...(binding === undefined
              ? {}
              : { "x-opensuite-session-binding": binding }),
          },
          payload,
        });
      const rejected = await Promise.all(
        [...boundPaths].flatMap((path) => [
          post(`/bound${path}`, "b1", a1.binding),
          post(`/bound${path}`, "a2", a1.binding),
          post(`/bound${path}`, "a1"),
          post(`/bound${path}`, "a1", "invalid"),
        ]),
      );
      expect(rejected.map((response) => response.statusCode)).toEqual(
        rejected.map(() => 401),
      );
      expect(calls).toEqual([]);
      const getRejected = await Promise.all(
        [...boundGetPaths].flatMap((path) =>
          [
            ["b1", a1.binding],
            ["a2", a1.binding],
            ["a1", "invalid"],
          ].map(([who, binding]) =>
            app.inject({
              method: "GET",
              url: `/bound${path}`,
              headers: {
                cookie: cookie(who ?? ""),
                "x-opensuite-session-binding": binding ?? "",
              },
            }),
          ),
        ),
      );
      expect(getRejected.map((response) => response.statusCode)).toEqual(
        getRejected.map(() => 401),
      );
      expect(
        z.object({ mailboxes: z.array(z.object({ name: z.string() })) }).parse(
          (
            await post("/bound/mail/mailboxes", "a1", a1.binding, {
              accountId: "default",
            })
          ).json(),
        ).mailboxes[0]?.name,
      ).toBe("alice");
      const created = await post(
        "/bound/mail/mailboxes/create",
        "a1",
        a1.binding,
        {
          accountId: "default",
          name: "Receipts",
        },
      );
      expect(created.statusCode).toBe(200);
      expect(created.json()).toEqual({ id: "new-folder" });
      expect(
        z.object({ state: z.string() }).parse(
          (
            await post("/bound/contacts/list", "b1", b.binding, {
              accountId: "default",
            })
          ).json(),
        ).state,
      ).toBe("bob");
      expect(
        (
          await post("/bound/mail/send", "a1", a1.binding, {
            accountId: "default",
            draftId: "draft",
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await post("/bound/contacts/delete", "a1", a1.binding, {
            accountId: "default",
            contactId: "x",
            state: "s",
          })
        ).statusCode,
      ).toBe(200);
      const ticket = z.object({ url: z.url() }).parse(
        (
          await post("/bound/mail/attachments/download", "a1", a1.binding, {
            accountId: "default",
            blobId: "blob",
          })
        ).json(),
      );
      const path = new URL(ticket.url).pathname.replace(/^\/api/, "");
      const get = (who: string, binding: string) =>
        app.inject({
          method: "GET",
          url: path,
          headers: {
            cookie: cookie(who),
            "x-opensuite-session-binding": binding,
          },
        });
      expect((await get("b1", a1.binding)).statusCode).toBe(401);
      expect((await get("a2", a1.binding)).statusCode).toBe(401);
      expect((await get("a2", a2.binding)).statusCode).toBe(401);
      expect((await get("a1", a1.binding)).body).toBe("attachment:alice");
      expect(
        (
          await post("/bound/mail/mailboxes", "expired", a1.binding, {
            accountId: "default",
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await post("/mail/mailboxes", "b1", undefined, {
            accountId: "default",
          })
        ).statusCode,
      ).toBe(200);
      expect(calls).toEqual([
        "mail-read:alice",
        "mail-create:alice:Receipts",
        "contacts-read:bob",
        "mail-send:alice",
        "contacts-delete:alice",
        "mail-download:alice",
        "mail-download:alice",
        "mail-read:bob",
      ]);
    } finally {
      await app.close();
    }
  });
});
