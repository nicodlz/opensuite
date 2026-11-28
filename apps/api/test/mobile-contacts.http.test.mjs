import { expect, it } from "vitest";
import { bindingFixture } from "./session-binding-fixture.ts";
import { createContactsClient } from "../../mobile/src/contacts-transport.ts";
import { createTransport } from "../../mobile/src/transport.ts";

const noop = () => {};

it("isolates Contacts sessions and reports an unconfirmed mutation", async () => {
  const origin = "https://suite.example.test";
  const { app, calls } = await bindingFixture(origin);
  try {
    const server = await app.listen({ host: "127.0.0.1", port: 0 });
    let aliceCurrent = true;
    let aliceBinding = "";
    let tamperBobBinding = false;
    let bobInvalidated = false;
    let dropDeleteResponse = false;
    let pauseAliceRead = false;
    let reachedRead = noop;
    let releaseRead = noop;
    const readReached = new Promise((resolve) => {
      reachedRead = resolve;
    });
    const readReleased = new Promise((resolve) => {
      releaseRead = resolve;
    });

    /** @param {string} cookie */
    const create = (cookie) => {
      const alice = cookie === "test_session=a1";
      const lease = {
        origin,
        cookie,
        signal: new AbortController().signal,
        auth: { getCookie: () => Promise.resolve(cookie) },
        check() {
          if (alice && !aliceCurrent) throw new Error("session changed");
        },
        invalidate() {
          if (!alice) bobInvalidated = true;
          return Promise.resolve();
        },
      };
      return createContactsClient({ lease: () => lease }, (current) =>
        createTransport(current, async (url, init) => {
          const target = new URL(url);
          expect(target.origin).toBe(origin);
          expect(target.pathname.startsWith("/api/")).toBe(true);
          if (target.pathname === "/api/bound/contacts/list") {
            if (alice)
              aliceBinding = init.headers["X-OpenSuite-Session-Binding"];
            if (!alice && tamperBobBinding)
              init.headers["X-OpenSuite-Session-Binding"] = aliceBinding;
          }
          // The real proxy removes /api; the Contacts service is a fixture.
          const response = await fetch(
            new URL(target.pathname.slice(4) + target.search, server),
            init,
          );
          if (
            dropDeleteResponse &&
            target.pathname === "/api/bound/contacts/delete"
          )
            throw new Error("synthetic lost response");
          if (
            alice &&
            pauseAliceRead &&
            target.pathname === "/api/bound/contacts/list"
          ) {
            reachedRead();
            await readReleased;
          }
          return response;
        }),
      );
    };

    const alice = await create("test_session=a1");
    const bob = await create("test_session=b1");
    expect((await alice.list({ accountId: "default" })).state).toBe("alice");
    expect((await bob.list({ accountId: "default" })).state).toBe("bob");

    tamperBobBinding = true;
    await expect(bob.list({ accountId: "default" })).rejects.toMatchObject({
      code: "session",
      status: 401,
    });
    expect(bobInvalidated).toBe(true);

    dropDeleteResponse = true;
    await expect(
      alice.delete({ accountId: "default", contactId: "c", state: "alice" }),
    ).rejects.toMatchObject({ code: "contacts_mutation_outcome_unknown" });
    expect(
      calls.filter((call) => call === "contacts-delete:alice"),
    ).toHaveLength(1);

    pauseAliceRead = true;
    const lateRead = alice.list({ accountId: "default" });
    await readReached;
    aliceCurrent = false;
    releaseRead();
    await expect(lateRead).rejects.toThrow("session changed");
    expect(calls).toEqual([
      "contacts-read:alice",
      "contacts-read:bob",
      "contacts-delete:alice",
      "contacts-read:alice",
    ]);
  } finally {
    await app.close();
  }
});
