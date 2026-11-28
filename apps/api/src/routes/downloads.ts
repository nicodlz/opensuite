import { requestHeaders } from "../auth/request-headers.ts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Actor } from "@opensuite/core/services/accounts";
import type { ServerDependencies } from "./server-dependencies.ts";
import { randomBytes } from "node:crypto";
import { ORPCError } from "@orpc/server";
type DownloadToken = {
  userId: string;
  accountId: string;
  blobId: string;
  expires: number;
  binding: string | null;
};

export function registerDownloads(
  app: FastifyInstance,
  dependencies: ServerDependencies,
  actors: WeakMap<FastifyRequest, Actor | null>,
) {
  const tokens = new Map<string, DownloadToken>();
  const sweepTokens = () => {
    const now = Date.now();
    for (const [key, token] of tokens)
      if (token.expires <= now) tokens.delete(key);
  };
  const tokenTimer = setInterval(sweepTokens, 60_000);
  tokenTimer.unref();
  app.addHook("onClose", (_app, done) => {
    clearInterval(tokenTimer);
    done();
  });
  const downloads = {
    issue(
      userId: string,
      accountId: string,
      blobId: string,
      binding: string | null = null,
    ) {
      const now = Date.now();
      sweepTokens();
      if (tokens.size >= 5000) {
        const oldest = tokens.keys().next().value;
        if (oldest !== undefined) tokens.delete(oldest);
      }
      const origin = dependencies.identity?.publicOrigin;
      if (origin === undefined)
        throw new ORPCError("UPSTREAM_UNAVAILABLE", {
          status: 503,
          defined: true,
        });
      const token = randomBytes(32).toString("base64url");
      const expires = now + 60_000;
      tokens.set(token, { userId, accountId, blobId, expires, binding });
      return {
        url: new URL(
          `/api${binding === null ? "" : "/bound"}/mail/attachments/file/${token}`,
          origin,
        ).toString(),
        expiresAt: new Date(expires).toISOString(),
      };
    },
  };
  registerDownloadRoute(app, dependencies, tokens, actors);
  return downloads;
}

function tokenMatchesSession(
  bound: boolean,
  token: DownloadToken,
  actor: Actor,
  dependencies: ServerDependencies,
) {
  return (
    bound === (token.binding !== null) &&
    (!bound || dependencies.identity?.sessionBinding?.(actor) === token.binding)
  );
}

async function consumeToken(
  request: FastifyRequest<{ Params: { token: string } }>,
  dependencies: ServerDependencies,
  tokens: Map<string, DownloadToken>,
  actors: WeakMap<FastifyRequest, Actor | null>,
): Promise<
  { status: 401 | 403 | 404 } | { token: DownloadToken; actor: Actor }
> {
  const token = tokens.get(request.params.token);
  if (token === undefined) return { status: 404 };
  if (token.expires <= Date.now()) {
    tokens.delete(request.params.token);
    return { status: 404 };
  }
  const bound = request.url.startsWith("/bound/");
  const actor = bound
    ? actors.get(request)
    : await dependencies.identity?.actor?.(requestHeaders(request));
  if (actor === undefined || actor === null) return { status: 401 };
  if (actor.id !== token.userId) return { status: 403 };
  if (!tokenMatchesSession(bound, token, actor, dependencies))
    return { status: 401 };
  if (tokens.get(request.params.token) !== token) return { status: 404 };
  tokens.delete(request.params.token);
  if (token.expires <= Date.now()) return { status: 404 };
  return { token, actor };
}

function registerDownloadRoute(
  app: FastifyInstance,
  dependencies: ServerDependencies,
  tokens: Map<string, DownloadToken>,
  actors: WeakMap<FastifyRequest, Actor | null>,
) {
  for (const path of [
    "/mail/attachments/file/:token",
    "/bound/mail/attachments/file/:token",
  ])
    app.get<{ Params: { token: string } }>(path, async (request, reply) => {
      const result = await consumeToken(request, dependencies, tokens, actors);
      if ("status" in result) return reply.code(result.status).send();
      const { token, actor } = result;
      if (dependencies.mail === undefined) return reply.code(503).send();
      const data = await dependencies.mail.download(
        actor,
        token.accountId,
        token.blobId,
      );
      if (data.isErr())
        return reply
          .code(
            data.error.kind === "forbidden"
              ? 403
              : data.error.kind === "not_found"
                ? 404
                : 503,
          )
          .send();
      return reply
        .header("Cache-Control", "private, no-store")
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Disposition", "attachment")
        .type("application/octet-stream")
        .send(Buffer.from(data.value));
    });
}
