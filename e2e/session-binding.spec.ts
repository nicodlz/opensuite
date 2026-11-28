import { expect, test } from "@playwright/test";
import { z } from "zod";
import { bindingFixture } from "../apps/api/test/session-binding-fixture.ts";

test("delayed session A cannot read or write B or a new A session", async ({
  page,
  context,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Missing browser origin");
  const origin = new URL(baseURL).origin;
  const { app, calls } = await bindingFixture(origin);
  const target = await app.listen({ host: "127.0.0.1", port: 0 });
  const waiting = Promise.withResolvers<void>();
  const received = Promise.withResolvers<void>();
  const resultSchema = z.object({
    session: z.string(),
    binding: z.string(),
    outcomes: z.array(z.number()),
    mail: z
      .object({ mailboxes: z.array(z.object({ name: z.string() })) })
      .nullable(),
    contacts: z.object({ state: z.string() }).nullable(),
  });
  let delay = true;
  try {
    await page.route("**/api/{session/bound,bound/**}", async (route) => {
      const url = new URL(route.request().url());
      const response = await route.fetch({
        url: `${target}${url.pathname.slice(4)}${url.search}`,
      });
      if (url.pathname === "/api/session/bound" && delay) {
        delay = false;
        received.resolve();
        await waiting.promise;
      }
      await route.fulfill({ response });
    });
    const setSession = (value: string) =>
      context.addCookies([{ name: "test_session", value, url: origin }]);
    await setSession("a1");
    await page.goto("/login");
    await page.evaluate(() => {
      const modulePath = "/test/session-binding-probe.ts";
      const pending = import(/* @vite-ignore */ modulePath).then(
        async (value: unknown) => {
          if (typeof value !== "object" || value === null)
            throw new Error("Invalid test module");
          const run: unknown = Reflect.get(value, "runBindingProbe");
          if (typeof run !== "function") throw new Error("Invalid test probe");
          const result: unknown = await Reflect.apply(run, undefined, []);
          return result;
        },
      );
      Reflect.set(window, "bindingProbe", pending);
    });
    await received.promise;
    await setSession("b1");
    waiting.resolve();
    const a = resultSchema.parse(
      await page.evaluate(() => {
        const result: unknown = Reflect.get(window, "bindingProbe");
        return result;
      }),
    );
    expect(a.session).toBe("alice@example.test");
    expect(a.outcomes).toEqual([401, 401, 401, 401]);
    expect(a.mail).toBeNull();
    expect(a.contacts).toBeNull();
    expect(calls).toEqual([]);
    const runProbe = () =>
      page.evaluate(async () => {
        const modulePath = "/test/session-binding-probe.ts";
        const value: unknown = await import(/* @vite-ignore */ modulePath);
        if (typeof value !== "object" || value === null)
          throw new Error("Invalid test module");
        const run: unknown = Reflect.get(value, "runBindingProbe");
        if (typeof run !== "function") throw new Error("Invalid test probe");
        const result: unknown = await Reflect.apply(run, undefined, []);
        return result;
      });
    const b = resultSchema.parse(await runProbe());
    expect(b.outcomes).toEqual([200, 200, 200, 200]);
    expect(b.mail?.mailboxes[0]?.name).toBe("bob");
    expect(b.contacts?.state).toBe("bob");
    await setSession("a2");
    const stale = resultSchema.parse(
      await page.evaluate(
        async ({ binding }) => {
          const modulePath = "/test/session-binding-probe.ts";
          const value: unknown = await import(/* @vite-ignore */ modulePath);
          if (typeof value !== "object" || value === null)
            throw new Error("Invalid test module");
          const run: unknown = Reflect.get(value, "runBindingProbe");
          if (typeof run !== "function") throw new Error("Invalid test probe");
          const result: unknown = await Reflect.apply(run, undefined, [
            { binding, user: { email: "alice@example.test" } },
          ]);
          return result;
        },
        { binding: a.binding },
      ),
    );
    expect(stale.outcomes).toEqual([401, 401, 401, 401]);
    expect(stale.mail).toBeNull();
    expect(stale.contacts).toBeNull();
    const again = resultSchema.parse(await runProbe());
    expect(again.outcomes).toEqual([200, 200, 200, 200]);
    expect(again.mail?.mailboxes[0]?.name).toBe("alice");
    expect(again.contacts?.state).toBe("alice");
  } finally {
    waiting.resolve();
    await app.close();
  }
});
