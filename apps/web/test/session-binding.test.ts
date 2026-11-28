// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { runBindingProbe } from "./session-binding-probe.ts";

afterEach(() => vi.unstubAllGlobals());
it("keeps a stale session's failed requests out of its Mail and Contacts caches", async () => {
  const headers: string[] = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
    const request = new Request(
      typeof input === "string"
        ? new URL(input, window.location.origin)
        : input,
    );
    if (new URL(request.url).pathname === "/api/session/bound")
      return Promise.resolve(
        Response.json({
          user: { email: "alice@example.test" },
          binding: "binding-for-alice",
        }),
      );
    headers.push(
      request.headers.get("x-opensuite-session-binding") ?? "missing",
    );
    return Promise.resolve(
      Response.json(
        { code: "UNAUTHORIZED", message: "Session changed" },
        { status: 401 },
      ),
    );
  });
  const result = await runBindingProbe();
  expect(result.outcomes).toEqual([401, 401, 401, 401]);
  expect(result.mail).toBeNull();
  expect(result.contacts).toBeNull();
  expect(headers).toEqual(Array.from({ length: 4 }, () => "binding-for-alice"));
});
