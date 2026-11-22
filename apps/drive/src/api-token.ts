// Operator command for personal Drive API tokens, run in the Drive container:
//   node src/api-token.ts issue ADDRESS NAME [EXPIRES_AT]
//   node src/api-token.ts list ADDRESS
//   node src/api-token.ts revoke ADDRESS TOKEN_ID
// `issue` prints the token once on stdout; everything else goes to stderr.
import { ORPCError } from "@orpc/server";
import process from "node:process";
import { httpAccountDirectory } from "./adapters/accounts.ts";
import { PrismaClient } from "./db/generated/index.js";
import { loadRuntimeConfig, readServiceTokens } from "./runtime.ts";
import { createApiTokens } from "./services/api-tokens.ts";

const [action, address, ...rest] = process.argv.slice(2);
const usage = () => {
  process.stderr.write(
    "usage: api-token.ts issue ADDRESS NAME [EXPIRES_AT] | list ADDRESS | revoke ADDRESS TOKEN_ID\n",
  );
  process.exit(2);
};
if (
  address === undefined ||
  !["issue", "list", "revoke"].includes(action ?? "")
)
  usage();

const config = await loadRuntimeConfig();
const { internalToken } = await readServiceTokens(config);
if (internalToken === undefined) {
  process.stderr.write("API tokens need the Drive internal token\n");
  process.exit(1);
}
const accounts = httpAccountDirectory(config.DRIVE_SESSION_API, internalToken);
const db = new PrismaClient({
  datasources: { db: { url: config.DRIVE_DATABASE_URL } },
});
try {
  const resolved = await accounts.resolve(String(address));
  if (resolved.isErr()) throw new Error("account directory unavailable");
  const userId = resolved.value;
  if (userId === null) throw new Error("no enabled account uses this address");
  const tokens = createApiTokens(db, accounts);
  if (action === "issue") {
    const [name, expires] = rest;
    if (name === undefined || name.trim().length === 0) usage();
    const expiresAt = expires === undefined ? null : new Date(expires);
    if (expiresAt !== null && Number.isNaN(expiresAt.getTime()))
      throw new Error("invalid expiry");
    const created = await tokens.issue(userId, String(name).trim(), expiresAt);
    process.stdout.write(`${created.token}\n`);
    process.stderr.write(
      `${JSON.stringify({ ...created, token: undefined })}\n`,
    );
  } else if (action === "list") {
    process.stderr.write(`${JSON.stringify(await tokens.list(userId))}\n`);
  } else {
    const [id] = rest;
    if (id === undefined) usage();
    await tokens.revoke(userId, String(id));
    process.stderr.write("revoked\n");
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
