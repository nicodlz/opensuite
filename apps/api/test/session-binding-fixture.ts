import { createReadinessService } from "@opensuite/core";
import { createMailService } from "@opensuite/core/services/mail";
import { createContactsService } from "@opensuite/core/services/contacts";
import { contactVcardCodec } from "@opensuite/core/adapters/contacts";
import type { Actor } from "@opensuite/core/services/accounts";
import { err, ok } from "neverthrow";
import { buildServer } from "../src/server.ts";
import { sessionBinding } from "../src/auth/session-binding.ts";

const secret = "synthetic-session-binding-key-for-tests";
const now = () => performance.now();
function actorFrom(headers: Headers): Actor | null {
  const value = /(?:^|;\s*)test_session=(a1|a2|b1)(?:;|$)/.exec(
    headers.get("cookie") ?? "",
  )?.[1];
  if (!value) return null;
  const id = value.startsWith("a") ? "alice" : "bob";
  return { id, email: `${id}@example.test`, role: "user", sessionId: value };
}
export async function bindingFixture(origin: string) {
  const calls: string[] = [];
  const store = {
    getForOwner: () => Promise.resolve(err({ kind: "not_found" as const })),
  };
  const mail = {
    ...createMailService({ store, origin }),
    mailboxes: (actor: Actor) => {
      calls.push(`mail-read:${actor.id}`);
      return Promise.resolve(
        ok({
          mailboxes: [
            {
              id: actor.id,
              name: actor.id,
              role: "inbox" as const,
              total: 1,
              unread: 0,
            },
          ],
        }),
      );
    },
    createMailbox: (actor: Actor, _account: string, name: string) => {
      calls.push(`mail-create:${actor.id}:${name}`);
      return Promise.resolve(ok({ id: "new-folder" }));
    },
    send: (actor: Actor, _account: string, draft: string) => {
      calls.push(`mail-send:${actor.id}`);
      return Promise.resolve(ok({ messageId: draft, threadId: draft }));
    },
    download: (actor: Actor) => {
      calls.push(`mail-download:${actor.id}`);
      return Promise.resolve(
        ok(new TextEncoder().encode(`attachment:${actor.id}`)),
      );
    },
  };
  const contacts = {
    ...createContactsService({ store, origin, codec: contactVcardCodec }),
    list: (actor: Actor) => {
      calls.push(`contacts-read:${actor.id}`);
      return Promise.resolve(
        ok({ contacts: [], state: actor.id, position: 0, total: 0 }),
      );
    },
    delete: (actor: Actor) => {
      calls.push(`contacts-delete:${actor.id}`);
      return Promise.resolve(ok({ success: true as const }));
    },
  };
  const app = await buildServer({
    config: { logLevel: "silent" },
    monotonicMs: now,
    readiness: createReadinessService({
      probes: [],
      timeoutMs: 100,
      now: () => new Date(),
      monotonicMs: now,
    }),
    mail,
    contacts,
    identity: {
      publicOrigin: origin,
      actor: (headers) => Promise.resolve(actorFrom(headers)),
      sessionBinding: (actor) => sessionBinding(secret, actor),
      handler: (request) => {
        const actor = actorFrom(request.headers);
        return Promise.resolve(
          Response.json(
            actor === null
              ? null
              : {
                  user: {
                    id: actor.id,
                    email: actor.email,
                    twoFactorEnabled: false,
                  },
                  session: {
                    id: actor.sessionId,
                    token: "synthetic-secret-token",
                  },
                },
          ),
        );
      },
    },
  });
  return { app, calls };
}
