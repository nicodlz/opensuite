import { createHmac, timingSafeEqual } from "node:crypto";
import type { Actor } from "@opensuite/core/services/accounts";

/** A non-credential tag, scoped to both the actor and the individual session. */
export function sessionBinding(secret: string, actor: Actor): string | null {
  if (!actor.sessionId) return null;
  return createHmac("sha256", secret)
    .update("opensuite/session-binding/v1\0")
    .update(JSON.stringify([actor.id, actor.sessionId]))
    .digest("base64url");
}

export function bindingMatches(
  expected: string | null,
  supplied: unknown,
): boolean {
  if (
    expected === null ||
    typeof supplied !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(supplied)
  )
    return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(supplied);
  return left.length === right.length && timingSafeEqual(left, right);
}

// Only these versioned endpoints participate in the binding contract.
export const boundPaths = new Set([
  "/aliases/match",
  "/invitations/read",
  "/invitations/act",
  "/invitations/confirm",
  "/invitations/reconcile",
  "/calendar/calendars",
  "/portable-export",
  "/push/clear-session",
  "/push/unsubscribe",
  "/auth/sign-out",
  "/auth/two-factor/enable",
  "/auth/two-factor/disable",
  "/auth/two-factor/verify-totp",
  "/auth/two-factor/generate-backup-codes",
  "/auth/security-keys/register-options",
  "/auth/security-keys/register",
  "/auth/security-keys/remove",
  "/mail/imports/list",
  "/mail/imports/create",
  "/mail/imports/report",
  "/mail/imports/cancel",
  "/mail/imports/resume",
  "/mail/imports/remap",
  "/mail/imports/abandon",
  "/mail/direct-imports/create",
  "/mail/direct-imports/list",
  "/mail/direct-imports/report",
  "/mail/direct-imports/cancel",
  "/mail/direct-imports/revoke",
  "/mail/direct-imports/abandon",
  "/mail/direct-imports/resume",
  "/migration/calendar/preview",
  "/migration/calendar/list",
  "/migration/calendar/get",
  "/migration/calendar/delete",
  "/migration/calendar/confirm",
  "/migration/calendar/recover",
  "/migration/calendar/resume",
  "/mail/identity",
  "/mail/mailboxes",
  "/mail/mailboxes/create",
  "/mail/threads",
  "/mail/thread",
  "/mail/action",
  "/mail/drafts",
  "/mail/drafts/create",
  "/mail/drafts/update",
  "/mail/drafts/delete",
  "/mail/send",
  "/mail/attachments/upload",
  "/mail/attachments/download",
  "/mail/drafts/guard-status",
  "/mail/drafts/recover-copy",
  "/mail/scheduled/create",
  "/mail/scheduled/list",
  "/mail/scheduled/cancel",
  "/contacts/books",
  "/contacts/list",
  "/contacts/create",
  "/contacts/update",
  "/contacts/delete",
  "/contacts/import/preview",
  "/contacts/import",
  "/contacts/export",
  "/contacts/suggest",
]);

export const boundGetPaths = new Set([
  "/aliases",
  "/addresses",
  "/auth/security-keys/status",
]);
