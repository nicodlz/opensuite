import { useMemo } from "react";
import { portableExportContract } from "@opensuite/contracts";
import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { boundFetch } from "../auth/bound-fetch.ts";
import {
  useBoundSessionExpiry,
  useSessionBinding,
} from "../auth/session-boundary.tsx";

const livePortable: ContractRouterClient<typeof portableExportContract> =
  createORPCClient(
    new OpenAPILink(portableExportContract, {
      url: `${window.location.origin}/api`,
    }),
  );
const fixtures = import.meta.env.DEV ? await import("./fixtures.ts") : null;
export const portableClient = fixtures?.portableFixture ?? livePortable;
export { createBoundContactsClient } from "../contacts/clients.tsx";
export { accountId } from "../mail/client.ts";

export function useBoundPortableClient() {
  const binding = useSessionBinding();
  const expire = useBoundSessionExpiry();
  return useMemo<ContractRouterClient<typeof portableExportContract>>(
    () =>
      fixtures?.portableFixture ??
      createORPCClient(
        new OpenAPILink(portableExportContract, {
          url: `${window.location.origin}/api/bound`,
          headers: { "x-opensuite-session-binding": binding },
          fetch: boundFetch(expire),
        }),
      ),
    [binding, expire],
  );
}
