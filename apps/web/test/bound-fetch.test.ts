// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { boundFetch } from "../src/auth/bound-fetch.ts";

afterEach(() => vi.unstubAllGlobals());
it("notifies the active boundary for a direct 401 even if the caller handles it", async () => {
  const notify = vi.fn<() => void>();
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response(null, { status: 401 })),
  );
  const response = await boundFetch(notify)("/api/bound/contacts/list");
  expect(response.status).toBe(401);
  expect(notify).toHaveBeenCalledOnce();
});
it("does not treat other failures as session expiry", async () => {
  const notify = vi.fn<() => void>();
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response(null, { status: 503 })),
  );
  await boundFetch(notify)("/api/bound/mail/send");
  expect(notify).not.toHaveBeenCalled();
});
