import { contract } from "@opensuite/contracts";
import { implement, ORPCError } from "@orpc/server";
import type { ApiTokenService } from "../services/api-tokens.ts";
import type { DriveService } from "../services/drive.ts";

export interface Context {
  userId: string;
  drive: DriveService;
  /** How the request was authenticated. */
  via: "session" | "token";
  tokens?: ApiTokenService;
}
const drive = implement(contract.drive).$context<Context>();
// A token cannot list, create or revoke tokens: only a web session can.
const sessionOnly = drive.middleware(({ context, next }) => {
  if (context.via !== "session") throw new ORPCError("FORBIDDEN");
  if (context.tokens === undefined)
    throw new ORPCError("SERVICE_UNAVAILABLE", {
      message: "API tokens are not configured",
    });
  return next({ context: { tokens: context.tokens } });
});
export const router = drive.router({
  command: drive.command.handler(({ input, context }) =>
    context.drive.command(context.userId, input),
  ),
  tokens: {
    list: drive.tokens.list.use(sessionOnly).handler(async ({ context }) => ({
      tokens: await context.tokens.list(context.userId),
    })),
    create: drive.tokens.create
      .use(sessionOnly)
      .handler(({ input, context }) =>
        context.tokens.issue(
          context.userId,
          input.name,
          input.expiresAt === null ? null : new Date(input.expiresAt),
        ),
      ),
    revoke: drive.tokens.revoke
      .use(sessionOnly)
      .handler(({ input, context }) =>
        context.tokens.revoke(context.userId, input.id),
      ),
  },
});
