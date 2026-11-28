import * as React from "react";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { ORPCError } from "@orpc/client";
import { auth, AuthError, type AuthSession } from "./client.ts";
import { sessionKey } from "./session-state.ts";

const BindingContext = createContext<string | null>(null);
const SessionContext = createContext<AuthSession | null>(null);
const ParentContext = createContext<QueryClient | null>(null);
export const useBoundSession = () => useContext(SessionContext);
export function useClearBoundSession() {
  const parent = useContext(ParentContext);
  return () => {
    if (parent) {
      clearSessionCache(parent);
      parent.clear();
    }
  };
}
export function useRefreshBoundSession() {
  const parent = useContext(ParentContext);
  const previous = useContext(SessionContext);
  const expire = useContext(ExpiryContext);
  return async (beforeReplace?: (session: AuthSession) => void) => {
    if (!parent) return undefined;
    const session = await auth.session();
    if (!session || session.user.email !== previous?.user.email) {
      expire();
      throw new AuthError(401, "Session changed or expired.");
    }
    beforeReplace?.(session);
    parent.setQueryData(sessionKey, session);
    return session;
  };
}
const RotationContext = createContext<{
  begin: () => void;
  finish: (success: boolean) => void;
}>({ begin: () => undefined, finish: () => undefined });
export const useBoundSessionRotation = () => useContext(RotationContext);
const ExpiryContext = createContext<() => void>(() => undefined);
export const useBoundSessionExpiry = () => useContext(ExpiryContext);
export const SessionBindingProvider = BindingContext.Provider;
export const useOptionalSessionBinding = () => useContext(BindingContext);
export function useSessionBinding(): string {
  const binding = useContext(BindingContext);
  if (binding === null) throw new Error("A bound session is required");
  return binding;
}

type CacheEntry = { client: QueryClient; listeners: Set<() => void> };
type SessionCache = {
  binding: string;
  entries: Map<string | symbol, CacheEntry>;
};
const caches = new WeakMap<QueryClient, SessionCache>();
export function clearSessionCache(parent: QueryClient) {
  const entry = caches.get(parent);
  if (!entry) return;
  caches.delete(parent);
  for (const cache of entry.entries.values()) {
    void cache.client.cancelQueries();
    cache.client.clear();
  }
}

function useRotationGuard(onExpired: () => void) {
  const active = useRef(true);
  const rotating = useRef(false);
  const pendingExpiry = useRef(false);
  const [rotation] = useState(() => ({
    begin: () => {
      rotating.current = true;
      pendingExpiry.current = false;
    },
    finish: (success: boolean) => {
      rotating.current = false;
      if (!success && pendingExpiry.current && active.current) onExpired();
      pendingExpiry.current = false;
    },
  }));
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [expire] = useState(() => () => {
    if (!active.current) return;
    if (rotating.current) pendingExpiry.current = true;
    else onExpired();
  });
  return { rotation, expire };
}

/** Each session has its own cache and its own immutable request binding. */
export function SessionBoundary({
  binding,
  session,
  onExpired,
  children,
  scope = "mail",
}: {
  binding: string;
  scope?: "mail" | "legacy";
  session?: AuthSession;
  onExpired: () => void;
  children?: ReactNode;
}) {
  const parent = useQueryClient();
  const { rotation, expire } = useRotationGuard(onExpired);
  // Historical screens get a new cache per mount. Their requests may still
  // be in flight when another route starts rendering.
  const [cacheKey] = useState(() =>
    scope === "legacy" ? Symbol("legacy") : scope,
  );
  const [client] = useState(() => {
    let sessionCache = caches.get(parent);
    if (sessionCache?.binding !== binding) {
      clearSessionCache(parent);
      sessionCache = { binding, entries: new Map() };
      caches.set(parent, sessionCache);
    }
    let entry = sessionCache.entries.get(cacheKey);
    if (!entry) {
      const listeners = new Set<() => void>();
      const notify = () => {
        for (const listener of listeners) listener();
      };
      const onError = (error: unknown) => {
        if (
          (error instanceof ORPCError || error instanceof AuthError) &&
          error.status === 401
        )
          notify();
      };
      entry = {
        listeners,
        client: new QueryClient({
          defaultOptions: parent.getDefaultOptions(),
          queryCache: new QueryCache({ onError }),
          mutationCache: new MutationCache({ onError }),
        }),
      };
      sessionCache.entries.set(cacheKey, entry);
    }
    return entry.client;
  });
  useEffect(() => {
    const sessionCache = caches.get(parent);
    const entry = sessionCache?.entries.get(cacheKey);
    if (entry?.client !== client) return undefined;
    entry.listeners.add(expire);
    return () => {
      entry.listeners.delete(expire);
      if (scope === "legacy" && entry.listeners.size === 0) {
        sessionCache?.entries.delete(cacheKey);
        void client.cancelQueries();
        client.clear();
      }
    };
  }, [parent, client, expire, scope, cacheKey]);
  return (
    <BindingContext.Provider value={binding}>
      <ExpiryContext.Provider value={expire}>
        <RotationContext.Provider value={rotation}>
          <ParentContext.Provider value={parent}>
            <SessionContext.Provider value={session ?? null}>
              <QueryClientProvider client={client}>
                {children}
              </QueryClientProvider>
            </SessionContext.Provider>
          </ParentContext.Provider>
        </RotationContext.Provider>
      </ExpiryContext.Provider>
    </BindingContext.Provider>
  );
}
