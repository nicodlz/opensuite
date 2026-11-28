import { addressesContract, aliasesContract } from "@opensuite/contracts";
import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { useMemo } from "react";
import { addressesClient } from "../addresses/client.ts";
import { aliasesClient } from "../aliases/client.ts";
import { boundFetch } from "../auth/bound-fetch.ts";
import {
  useBoundSessionExpiry,
  useSessionBinding,
} from "../auth/session-boundary.tsx";

export function useMailSupportingClients() {
  const binding = useSessionBinding();
  const expire = useBoundSessionExpiry();
  return useMemo(() => {
    const options = {
      url: `${window.location.origin}/api/bound`,
      headers: { "x-opensuite-session-binding": binding },
      fetch: boundFetch(expire),
    };
    const aliases: ContractRouterClient<typeof aliasesContract> =
      createORPCClient(new OpenAPILink(aliasesContract, options));
    const addresses: ContractRouterClient<typeof addressesContract> =
      createORPCClient(new OpenAPILink(addressesContract, options));
    return {
      aliases: import.meta.env.DEV ? aliasesClient : aliases,
      addresses: import.meta.env.DEV ? addressesClient : addresses,
    };
  }, [binding, expire]);
}
