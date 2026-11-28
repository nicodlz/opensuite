// Browser-only test harness for the production clients; excluded from production imports.
import { QueryClient } from "@tanstack/react-query";
import { createAuthClient } from "../src/auth/client.ts";
import { createBoundMailClient } from "../src/mail/client.ts";
import { createBoundContactsClient } from "../src/export/client.ts";

export async function runBindingProbe(previous?: {
  binding: string;
  user: { email: string };
}) {
  const session = previous ?? (await createAuthClient().session());
  if (session === null) throw new Error("No test session");
  const mail = createBoundMailClient(session.binding);
  const contacts = createBoundContactsClient(session.binding);
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const outcomes = await Promise.allSettled([
    cache.fetchQuery({
      queryKey: ["mail"],
      queryFn: () => mail.mailboxes({ accountId: "default" }),
    }),
    cache.fetchQuery({
      queryKey: ["contacts"],
      queryFn: () => contacts.list({ accountId: "default" }),
    }),
    mail.send({ accountId: "default", draftId: "draft" }),
    contacts.delete({ accountId: "default", contactId: "x", state: "s" }),
  ]);
  return {
    session: session.user.email,
    binding: session.binding,
    outcomes: outcomes.map((item) =>
      item.status === "fulfilled"
        ? 200
        : item.reason instanceof Error && "status" in item.reason
          ? item.reason.status
          : 0,
    ),
    mail: cache.getQueryData(["mail"]) ?? null,
    contacts: cache.getQueryData(["contacts"]) ?? null,
  };
}
