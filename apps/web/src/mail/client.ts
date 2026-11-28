import { invitationsContract, mailContract } from "@opensuite/contracts";
import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { useMemo } from "react";
import { boundFetch } from "../auth/bound-fetch.ts";
import {
  useBoundSessionExpiry,
  useSessionBinding,
} from "../auth/session-boundary.tsx";

const url = `${window.location.origin}/api`;
// The synthetic mailbox also answers the invitation calls for its messages.
const synthetic = import.meta.env.DEV
  ? (await import("../dev-data/mail.ts")).fakeMailClient
  : undefined;
export function createBoundMailClient(
  binding: string,
  onUnauthorized: () => void = () => undefined,
): ContractRouterClient<typeof mailContract> {
  return createORPCClient(
    new OpenAPILink(mailContract, {
      url: `${url}/bound`,
      headers: { "x-opensuite-session-binding": binding },
      fetch: boundFetch(onUnauthorized),
    }),
  );
}
export function useMailClient(): ContractRouterClient<typeof mailContract> {
  const binding = useSessionBinding();
  const expire = useBoundSessionExpiry();
  return useMemo(
    () => synthetic ?? createBoundMailClient(binding, expire),
    [binding, expire],
  );
}
export function useAttachmentFetch() {
  const binding = useSessionBinding();
  const expire = useBoundSessionExpiry();
  return useMemo(
    () => (address: string | URL) => {
      const target = new URL(address, window.location.origin);
      if (
        import.meta.env.DEV &&
        target.protocol === "blob:" &&
        target.origin === window.location.origin
      )
        return fetch(target);
      if (
        target.origin !== window.location.origin ||
        !target.pathname.startsWith("/api/bound/mail/attachments/file/")
      )
        throw new Error("Invalid attachment URL");
      return boundFetch(expire)(target, {
        credentials: "same-origin",
        headers: { "x-opensuite-session-binding": binding },
      });
    },
    [binding, expire],
  );
}
export const invitationsClient: ContractRouterClient<
  typeof invitationsContract
> =
  synthetic?.invitations ??
  createORPCClient(new OpenAPILink(invitationsContract, { url }));
export const accountId = "default";
/** Every Mail query starts with this key. */
export const mailKey = ["mail", accountId] as const;

/** Invitation operations initiated from Mail keep the same binding. */
export function useMailInvitationsClient(): ContractRouterClient<
  typeof invitationsContract
> {
  const binding = useSessionBinding();
  const expire = useBoundSessionExpiry();
  return useMemo(
    () =>
      synthetic?.invitations ??
      createORPCClient(
        new OpenAPILink(invitationsContract, {
          url: `${url}/bound`,
          headers: { "x-opensuite-session-binding": binding },
          fetch: boundFetch(expire),
        }),
      ),
    [binding, expire],
  );
}
