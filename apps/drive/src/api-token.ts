// Operator command for personal Drive API tokens, run in the Drive container:
//   node apps/drive/src/api-token.ts issue ADDRESS NAME [EXPIRES_AT]
//   node apps/drive/src/api-token.ts list ADDRESS|user:USER_ID
//   node apps/drive/src/api-token.ts revoke ADDRESS|user:USER_ID TOKEN_ID
// Only enabled accounts receive tokens. `user:USER_ID` reaches the tokens of a
// disabled account, which stop working while it is disabled but would work
// again if it were enabled. `issue` prints the token once on stdout;
// everything else goes to stderr.
import { DriveApiTokenNameSchema } from "@opensuite/contracts";
import { ORPCError } from "@orpc/server";
import process from "node:process";
import { httpAccountDirectory } from "./adapters/accounts.ts";
import { PrismaClient } from "./db/generated/index.js";
import { loadRuntimeConfig, readServiceTokens } from "./runtime.ts";
import { createApiTokens } from "./services/api-tokens.ts";

const fail = (message: string, code: number): never => {
  process.stderr.write(`${message}\n`);
  process.exit(code);
};
const usage = () =>
  fail(
    "usage: api-token.ts issue ADDRESS NAME [EXPIRES_AT] | list ADDRESS|user:ID | revoke ADDRESS|user:ID TOKEN_ID",
    2,
  );
const [action, subject, ...rest] = process.argv.slice(2);
if (subject === undefined) usage();
const target = String(subject);
const byId = target.startsWith("user:") ? target.slice(5) : undefined;
let issue: { name: string; expiresAt: Date | null } | undefined;
let tokenId: string | undefined;
if (action === "issue") {
  if (byId !== undefined)
    fail("issue needs the address of an enabled account", 2);
  const [rawName, expires, ...extra] = rest;
  const name = DriveApiTokenNameSchema.safeParse(rawName);
  if (!name.success || extra.length > 0) usage();
  const expiresAt = expires === undefined ? null : new Date(expires);
  if (expiresAt !== null && Number.isNaN(expiresAt.getTime()))
    fail("invalid expiry", 2);
  issue = { name: name.data ?? "", expiresAt };
} else if (action === "list") {
  if (rest.length > 0) usage();
} else if (action === "revoke") {
  if (rest.length !== 1) usage();
  tokenId = rest[0];
} else usage();
if (byId !== undefined && !/^[^\s]{1,200}$/.test(byId))
  fail("invalid user ID", 2);

const config = await loadRuntimeConfig();
const { internalToken } = await readServiceTokens(config);
if (internalToken === undefined)
  fail("API tokens need the Drive internal token", 1);
const accounts = httpAccountDirectory(
  config.DRIVE_SESSION_API,
  String(internalToken),
);
const db = new PrismaClient({
  datasources: { db: { url: config.DRIVE_DATABASE_URL } },
});
try {
  let userId = byId;
  if (userId === undefined) {
    const resolved = await accounts.resolve(target);
    if (resolved.isErr()) throw new Error("account directory unavailable");
    if (resolved.value === null)
      throw new Error(
        "no enabled account uses this address; use user:USER_ID for a disabled account",
      );
    userId = resolved.value;
  }
  const tokens = createApiTokens(db, accounts);
  if (issue !== undefined) {
    const created = await tokens.issue(userId, issue.name, issue.expiresAt);
    process.stdout.write(`${created.token}\n`);
    process.stderr.write(
      `${JSON.stringify({ ...created, token: undefined, userId })}\n`,
    );
  } else if (tokenId !== undefined) {
    await tokens.revoke(userId, tokenId);
    process.stderr.write("revoked\n");
  } else {
    process.stderr.write(`${JSON.stringify(await tokens.list(userId))}\n`);
  }
} catch (error) {
  // Driver errors can contain connection details: print only our own.
  const own =
    error instanceof ORPCError ||
    (error instanceof Error && error.constructor === Error);
  process.stderr.write(`${own ? error.message : "API token command failed"}\n`);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
