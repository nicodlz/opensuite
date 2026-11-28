import { expect, it } from "vitest";
import { bindingFixture } from "./session-binding-fixture.ts";
import { createMailClient } from "../../mobile/src/mail-transport.ts";
import { createTransport } from "../../mobile/src/transport.ts";

it("uses the actual bound Mail routes and reports a lost send response", async () => {
  const origin = "https://suite.example.test";
  const { app, calls } = await bindingFixture(origin);
  try {
    const server = await app.listen({ host: "127.0.0.1", port: 0 });
    let dropSendResponse = false;
    /** @param {string} cookie */
    const create = async (cookie) => {
      const lease = {
        origin,
        cookie,
        signal: new AbortController().signal,
        auth: { getCookie: () => Promise.resolve(cookie) },
        check() {},
        invalidate: () => Promise.resolve(),
      };
      return createMailClient({ lease: () => lease }, (current) =>
        createTransport(current, async (url, init) => {
          const target = new URL(url);
          expect(target.origin).toBe(origin);
          expect(target.pathname.startsWith("/api/")).toBe(true);
          // The real proxy removes /api; only the local endpoint is simulated.
          const response = await fetch(
            new URL(target.pathname.slice(4) + target.search, server),
            init,
          );
          if (dropSendResponse && target.pathname === "/api/bound/mail/send")
            throw new Error("synthetic lost response");
          return response;
        }),
      );
    };
    const alice = await create("test_session=a1");
    const bob = await create("test_session=b1");
    expect(
      (await alice.mailboxes({ accountId: "default" })).mailboxes[0]?.id,
    ).toBe("alice");
    expect(
      (await bob.mailboxes({ accountId: "default" })).mailboxes[0]?.id,
    ).toBe("bob");
    dropSendResponse = true;
    await expect(
      alice.send({ accountId: "default", draftId: "draft" }),
    ).rejects.toMatchObject({ code: "send_outcome_unknown" });
    expect(calls).toEqual([
      "mail-read:alice",
      "mail-read:bob",
      "mail-send:alice",
    ]);
  } finally {
    await app.close();
  }
});
