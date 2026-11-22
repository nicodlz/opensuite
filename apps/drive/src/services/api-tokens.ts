import { ORPCError } from "@orpc/server";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { ApiToken, PrismaClient } from "../db/generated/index.js";
import type { AccountDirectory } from "../domain/accounts.ts";

/** Personal Drive API tokens: `esd_` followed by 32 random bytes in base64url. */
const PREFIX = "esd_";
const PATTERN = /^esd_[A-Za-z0-9_-]{43}$/;
export const MAX_ACTIVE_TOKENS = 20;
// Last use is recorded at most once per minute and token.
const TOUCH_INTERVAL_MS = 60_000;

const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const view = (row: ApiToken) => ({
  id: row.id,
  name: row.name,
  createdAt: row.createdAt.toISOString(),
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  expiresAt: row.expiresAt?.toISOString() ?? null,
});

export type TokenIdentity =
  | { status: "valid"; userId: string }
  | { status: "invalid" }
  | { status: "unavailable" };

/**
 * Tokens act for their owner on the Drive API only. Each use also checks
 * that the owner's account is still enabled, so disabling an account stops
 * its tokens as it ends its sessions.
 */
export const createApiTokens = (
  db: PrismaClient,
  accounts: Pick<AccountDirectory, "addresses">,
  now: () => Date = () => new Date(),
) => {
  const active = (userId: string) => ({
    userId,
    revokedAt: null,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now() } }],
  });
  return {
    async list(userId: string) {
      const rows = await db.apiToken.findMany({
        where: active(userId),
        orderBy: { createdAt: "desc" },
      });
      return rows.map(view);
    },
    async issue(userId: string, name: string, expiresAt: Date | null) {
      if (expiresAt !== null && expiresAt.getTime() <= now().getTime())
        throw new ORPCError("BAD_REQUEST", {
          message: "The expiry must be in the future",
        });
      const token = PREFIX + randomBytes(32).toString("base64url");
      // The per-user lock makes the active-token bound exact.
      const row = await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`api-token:${userId}`}, 0))`;
        const count = await tx.apiToken.count({ where: active(userId) });
        if (count >= MAX_ACTIVE_TOKENS)
          throw new ORPCError("TOO_MANY_TOKENS", {
            status: 409,
            message: "Too many active tokens",
          });
        return tx.apiToken.create({
          data: {
            id: randomUUID(),
            userId,
            name,
            tokenHash: hash(token),
            createdAt: now(),
            expiresAt,
          },
        });
      });
      return { ...view(row), token };
    },
    async revoke(userId: string, id: string) {
      const result = await db.apiToken.updateMany({
        where: { id, userId, revokedAt: null },
        data: { revokedAt: now() },
      });
      if (result.count === 0) throw new ORPCError("NOT_FOUND");
      return { revoked: true as const };
    },
    async verify(token: string): Promise<TokenIdentity> {
      if (!PATTERN.test(token)) return { status: "invalid" };
      const row = await db.apiToken.findUnique({
        where: { tokenHash: hash(token) },
      });
      const at = now();
      if (
        row === null ||
        row.revokedAt !== null ||
        (row.expiresAt !== null && row.expiresAt.getTime() <= at.getTime())
      )
        return { status: "invalid" };
      const enabled = await accounts.addresses([row.userId]);
      if (enabled.isErr()) return { status: "unavailable" };
      if (!enabled.value.has(row.userId)) return { status: "invalid" };
      if (
        row.lastUsedAt === null ||
        at.getTime() - row.lastUsedAt.getTime() >= TOUCH_INTERVAL_MS
      )
        await db.apiToken.updateMany({
          where: { id: row.id, revokedAt: null },
          data: { lastUsedAt: at },
        });
      return { status: "valid", userId: row.userId };
    },
  };
};
export type ApiTokenService = ReturnType<typeof createApiTokens>;
