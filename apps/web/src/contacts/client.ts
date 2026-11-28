import { contactsContract } from "@opensuite/contracts";
import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi-client/fetch";

const productionClient: ContractRouterClient<typeof contactsContract> =
  createORPCClient(
    new OpenAPILink(contactsContract, {
      url: `${window.location.origin}/api`,
    }),
  );
// The development server uses synthetic contacts; production builds never
// include them.
export const contactsApi: ContractRouterClient<typeof contactsContract> =
  import.meta.env.DEV
    ? (await import("../dev-data/contacts.ts")).fakeContactsClient
    : productionClient;
export const accountId = "default";
