import type { ReadinessService } from "@opensuite/core/services/readiness";
import { OpenAPIHandler } from "@orpc/openapi/fastify";
import { ORPCError } from "@orpc/server";
import Fastify, { LogController } from "fastify";
import type { IncomingHttpHeaders } from "node:http";
import { Readable } from "node:stream";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Storage } from "./adapters/storage.ts";
import type { SessionVerifier } from "./domain/session.ts";
import type { DriveService } from "./services/drive.ts";
import type { ApiTokenService } from "./services/api-tokens.ts";
import { registerZip } from "./routes/zip.ts";
import { zipStream } from "./adapters/zip-stream.ts";
import type { ZipItem, ZipLimits } from "./services/download-zip.ts";
import { router, type Context } from "./routes/index.ts";

const Token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const digest = (value: string) => createHash("sha256").update(value).digest();
const TEXT_PREVIEW_BYTES = 512 * 1024;
const zipOutput = (storage: Storage) => (items: ZipItem[]) =>
  zipStream(items, async (key, signal) => {
    const object = await storage.get(key, undefined, signal);
    if (!object.Body) throw new Error("Missing object body");
    return object.Body instanceof Readable
      ? object.Body
      : Readable.from(object.Body.transformToWebStream());
  });
export const buildServer = (
  drive: DriveService,
  storage: Storage,
  sessions: SessionVerifier,
  readiness?: ReadinessService,
  trustedOrigins?: readonly string[],
  internalToken?: string,
  zipLimits: ZipLimits = { maxEntries: 10_000, maxBytes: 10_000_000_000 },
  tokens?: ApiTokenService,
) => {
  const app = Fastify({
    logger: true,
    logController: new LogController({ disableRequestLogging: true }),
  });
  app.addHook("onRequest", (request, reply, done) => {
    reply.header("x-request-id", request.id);
    done();
  });
  // Session cookies are SameSite=Lax, which does not separate sibling
  // subdomains. Refuse writes whose Origin is not an application origin.
  // A request without cookies that carries an Authorization header can only
  // act through an API token, which a browser never attaches on its own.
  app.addHook("onRequest", async (request, reply) => {
    if (
      trustedOrigins !== undefined &&
      !(
        request.headers.authorization !== undefined &&
        request.headers.cookie === undefined
      ) &&
      request.method !== "GET" &&
      request.method !== "HEAD" &&
      !trustedOrigins.includes(request.headers.origin ?? "")
    )
      return reply
        .code(403)
        .send({ code: "FORBIDDEN", message: "Invalid origin" });
    return undefined;
  });
  app.addHook("onResponse", (request, reply, done) => {
    request.log.info(
      {
        method: request.method,
        statusCode: reply.statusCode,
        durationMs: Math.round(reply.elapsedTime),
      },
      "request completed",
    );
    done();
  });
  const handler = new OpenAPIHandler<Context>(router);
  const authenticate = async (
    headers: IncomingHttpHeaders,
  ): Promise<Pick<Context, "userId" | "via">> => {
    const { authorization, cookie } = headers;
    if (authorization !== undefined) {
      if (cookie !== undefined)
        throw new ORPCError("BAD_REQUEST", {
          message: "Use either a session or an API token",
        });
      const token = /^Bearer ([^\s]+)$/i.exec(authorization)?.[1];
      if (token === undefined || tokens === undefined)
        throw new ORPCError("UNAUTHORIZED");
      const result = await tokens.verify(token);
      if (result.status === "unavailable")
        throw new ORPCError("SERVICE_UNAVAILABLE", {
          message: "Account service unavailable",
        });
      if (result.status === "invalid") throw new ORPCError("UNAUTHORIZED");
      return { userId: result.userId, via: "token" };
    }
    const result = await sessions.verify(cookie);
    if (result.isErr())
      throw new ORPCError("SERVICE_UNAVAILABLE", {
        message: "Session service unavailable",
      });
    if (result.value === null) throw new ORPCError("UNAUTHORIZED");
    return { userId: result.value, via: "session" };
  };
  const identity = async (headers: IncomingHttpHeaders) =>
    (await authenticate(headers)).userId;
  app.get("/health", () => ({ status: "ok" }));
  app.get("/internal/usage/:userId", async (request, reply) => {
    const supplied = request.headers.authorization ?? "";
    const expected =
      internalToken === undefined ? "" : `Bearer ${internalToken}`;
    if (
      internalToken === undefined ||
      !timingSafeEqual(digest(supplied), digest(expected))
    )
      return reply.code(401).send({ code: "UNAUTHORIZED" });
    const params = z
      .object({ userId: z.string().min(1).max(200) })
      .parse(request.params);
    reply.header("cache-control", "no-store");
    return { driveBytes: await drive.usage(params.userId) };
  });
  app.get("/ready", async (_request, reply) => {
    if (readiness === undefined)
      return reply.code(503).send({ status: "not_ready" });
    const { readiness: state } = await readiness.check();
    return reply.code(state.status === "ready" ? 200 : 503).send(state);
  });
  registerZip(app, drive, identity, zipLimits, zipOutput(storage));
  // Images and PDFs preview as themselves. `?text` returns the start of any
  // readable file as plain text for the in-app text viewer.
  app.get("/v1/preview/:id", async (request, reply) => {
    const params = z
      .object({ id: z.string().min(1).max(200) })
      .parse(request.params);
    const { text } = z
      .object({ text: z.string().optional() })
      .parse(request.query);
    const entry = await drive.file(await identity(request.headers), params.id);
    if (entry.objectKey === null || entry.contentType === null)
      throw new ORPCError("NOT_FOUND");
    if (
      text === undefined &&
      !entry.contentType.startsWith("image/") &&
      entry.contentType !== "application/pdf"
    )
      return reply.code(415).send();
    const object = await storage.get(
      entry.objectKey,
      text === undefined || entry.size === 0n
        ? undefined
        : `bytes=0-${TEXT_PREVIEW_BYTES - 1}`,
    );
    if (object.Body === undefined) throw new ORPCError("NOT_FOUND");
    return reply
      .headers({
        "content-type":
          text === undefined ? entry.contentType : "text/plain; charset=utf-8",
        "content-disposition": "inline",
        "content-security-policy":
          "sandbox; default-src 'none'; style-src 'none'",
        "x-content-type-options": "nosniff",
        "cross-origin-resource-policy": "same-origin",
        // Images may be cached briefly, per session, so thumbnails and the
        // viewer stay quick; documents and text are never stored.
        "cache-control":
          text === undefined && entry.contentType.startsWith("image/")
            ? "private, max-age=300"
            : "private, no-store",
        vary: "Cookie, Authorization",
      })
      .send(Readable.from(object.Body.transformToWebStream()));
  });
  app.get("/v1/public/:token", async (request, reply) => {
    const token = Token.parse(
      z.object({ token: z.string() }).parse(request.params).token,
    );
    const entry = await drive.publicFile(token);
    if (entry.objectKey === null) throw new ORPCError("NOT_FOUND");
    const object = await storage.get(entry.objectKey);
    if (object.Body === undefined) throw new ORPCError("NOT_FOUND");
    const filename = encodeURIComponent(entry.name).replace(
      /[!'()*]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    return reply
      .headers({
        "content-type": entry.contentType ?? "application/octet-stream",
        "content-disposition": `attachment; filename="download"; filename*=UTF-8''${filename}`,
        "content-security-policy": "sandbox; default-src 'none'",
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
        "referrer-policy": "no-referrer",
      })
      .send(Readable.from(object.Body.transformToWebStream()));
  });
  app.all("/*", async (request, reply) => {
    if (request.headers["sec-fetch-site"] === "cross-site")
      return reply.code(403).send({ code: "FORBIDDEN" });
    const { userId, via } = await authenticate(request.headers);
    const { matched } = await handler.handle(request, reply, {
      context: {
        userId,
        via,
        drive,
        ...(tokens === undefined ? {} : { tokens }),
      },
    });
    if (!matched) return reply.code(404).send({ code: "NOT_FOUND" });
    return reply;
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ORPCError)
      return reply
        .code(error.status)
        .send({ code: String(error.code), message: error.message });
    if (error instanceof z.ZodError)
      return reply.code(400).send({ code: "BAD_REQUEST" });
    const errorName = error instanceof Error ? error.name : "UnknownError";
    request.log.error({ errorName }, "Drive request failed");
    if (errorName === "NoSuchKey" || errorName === "NotFound")
      return reply.code(404).send({ code: "NOT_FOUND" });
    return reply.code(500).send({ code: "INTERNAL_SERVER_ERROR" });
  });
  return app;
};
