// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { AuthError } from "../src/auth/client.ts";
import {
  SessionBoundary,
  useBoundSessionExpiry,
  useBoundSessionRotation,
} from "../src/auth/session-boundary.tsx";

it("isolates caches and ignores delayed expiration from an unmounted session", async () => {
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  const parent = new QueryClient();
  const onExpired = vi.fn<() => void>();
  const clients: QueryClient[] = [];
  const expire: (() => void)[] = [];
  function Child() {
    const client = useQueryClient();
    const notify = useBoundSessionExpiry();
    React.useEffect(() => {
      clients.push(client);
      expire.push(notify);
    }, [client, notify]);
    return null;
  }
  const view = (binding: string, scope: "mail" | "legacy" = "mail") =>
    React.createElement(
      QueryClientProvider,
      { client: parent },
      React.createElement(
        SessionBoundary,
        { key: `${binding}:${scope}`, binding, scope, onExpired },
        React.createElement(Child),
      ),
    );
  act(() => {
    root.render(view("A"));
  });
  const a = clients[0];
  if (!a) throw new Error("Session A did not mount");
  a.setQueryData(["mail"], "private A data");
  // A protected route unmount/remount retains reconciliation data for this session.
  act(() => {
    root.render(
      React.createElement(QueryClientProvider, { client: parent }, null),
    );
  });
  act(() => {
    root.render(view("A"));
  });
  expect(clients[1]).toBe(a);
  expect(clients[1]?.getQueryData(["mail"])).toBe("private A data");
  act(() => root.render(view("A", "legacy")));
  const legacy = clients[2];
  if (!legacy) throw new Error("Legacy cache did not mount");
  expect(legacy).not.toBe(a);
  legacy.setQueryData(["calendar"], "private B data from a legacy call");
  act(() => root.render(view("A")));
  expect(clients[3]).toBe(a);
  expect(a.getQueryData(["calendar"])).toBeUndefined();
  expect(legacy.getQueryData(["calendar"])).toBeUndefined();
  const pending = Promise.withResolvers<string>();
  const request = a
    .fetchQuery({ queryKey: ["pending"], queryFn: () => pending.promise })
    .catch(() => undefined);
  act(() => {
    root.render(view("B"));
  });
  const b = clients[4];
  if (!b) throw new Error("Session B did not mount");
  expect(b).not.toBe(a);
  expect(b.getQueryData(["mail"])).toBeUndefined();
  await act(async () => {
    pending.reject(new AuthError(401, "stale"));
    await request;
    expire[0]?.();
  });
  expect(onExpired).not.toHaveBeenCalled();
  act(() => {
    expire[4]?.();
  });
  expect(onExpired).toHaveBeenCalledTimes(1);
  act(() => {
    root.unmount();
  });
  node.remove();
});

it("defers a stale request during MFA rotation and expires if rotation fails", () => {
  const node = document.createElement("div");
  const root = createRoot(node);
  const parent = new QueryClient();
  const onExpired = vi.fn<() => void>();
  const actions: {
    begin: () => void;
    finish: (success: boolean) => void;
    expire: () => void;
  }[] = [];
  function Child() {
    const rotation = useBoundSessionRotation();
    const expire = useBoundSessionExpiry();
    React.useEffect(() => {
      actions.push({ ...rotation, expire });
    }, [rotation, expire]);
    return null;
  }
  act(() =>
    root.render(
      React.createElement(
        QueryClientProvider,
        { client: parent },
        React.createElement(
          SessionBoundary,
          { binding: "A", onExpired },
          React.createElement(Child),
        ),
      ),
    ),
  );
  expect(actions).toHaveLength(1);
  act(() => {
    actions[0]?.begin();
    actions[0]?.expire();
    actions[0]?.finish(true);
  });
  expect(onExpired).not.toHaveBeenCalled();
  act(() => {
    actions[0]?.begin();
    actions[0]?.expire();
    actions[0]?.finish(false);
  });
  expect(onExpired).toHaveBeenCalledOnce();
  act(() => root.unmount());
});
