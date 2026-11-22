import { oc } from "@orpc/contract";
import { z } from "zod";

// The identity boundary is Better Auth's documented get-session response.
export const SessionResponseSchema = z
  .object({
    user: z.object({ id: z.string().min(1) }),
    session: z.object({
      userId: z.string().min(1),
      expiresAt: z.iso.datetime({ offset: true }),
    }),
  })
  .nullable();

const id = z.string().min(1).max(200);
const name = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (s) =>
      s.isWellFormed() &&
      !s.split("").some((c) => c.charCodeAt(0) < 32 || c === "/" || c === "\\"),
  );
const parentId = id.nullable();
// The sign-in address of another account on this server.
const address = z.email().max(254);
const access = z.enum(["read", "write"]);
const checksum = z.string().regex(/^[a-f0-9]{64}$/);
export const DRIVE_MIN_PART_SIZE = 5 * 1024 * 1024;
export const DRIVE_MAX_PARTS = 10_000;
// Backblaze B2 accepts files up to 10 TB; a part-size bound alone would allow
// about 53.7 TB. Quotas (DRIVE_QUOTA_BYTES) still apply per user.
export const DRIVE_MAX_FILE_SIZE = 10_000_000_000_000;
export const drivePartSize = (size: number) =>
  Math.max(DRIVE_MIN_PART_SIZE, Math.ceil(size / DRIVE_MAX_PARTS));
export const DriveCommandSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("list"),
    parentId,
    trash: z.boolean().default(false),
  }),
  z.object({ action: z.literal("shared") }),
  z.object({ action: z.literal("folder"), name, parentId }),
  z.object({
    action: z.literal("upload"),
    name,
    parentId,
    size: z.number().int().nonnegative().max(DRIVE_MAX_FILE_SIZE),
    // Clients may send the checksum at finish instead, so hashing overlaps the upload.
    checksum: checksum.optional(),
    contentType: z
      .string()
      .min(1)
      .max(255)
      .regex(/^[\w.+-]+\/[\w.+-]+$/),
    multipart: z.boolean(),
  }),
  z.object({
    action: z.literal("part"),
    id,
    partNumber: z.number().int().min(1).max(10000),
  }),
  z.object({
    action: z.literal("finish"),
    id,
    checksum: checksum.optional(),
    parts: z
      .array(
        z.object({
          partNumber: z.number().int().min(1).max(10000),
          etag: z.string().min(1).max(200),
        }),
      )
      .max(10000)
      .optional(),
  }),
  z.object({ action: z.literal("download"), id }),
  z.object({ action: z.literal("rename"), id, name }),
  z.object({ action: z.literal("move"), id, parentId }),
  z.object({ action: z.literal("trash"), id }),
  z.object({ action: z.literal("restore"), id }),
  z.object({ action: z.literal("delete"), id }),
  z.object({ action: z.literal("shares"), id }),
  z.object({ action: z.literal("share"), id, address, access }),
  z.object({ action: z.literal("unshare"), id, shareId: id }),
  z.object({
    action: z.literal("link"),
    id,
    expiresAt: z.iso.datetime({ offset: true }),
  }),
  z.object({ action: z.literal("unlink"), id, linkId: id }),
]);
export type DriveCommand = z.infer<typeof DriveCommandSchema>;
export const DriveEntrySchema = z.object({
  id,
  ownerId: id,
  parentId,
  name,
  kind: z.string(),
  state: z.string(),
  size: z.number().nonnegative(),
  contentType: z.string().nullable(),
  trashedAt: z.string().nullable(),
  createdAt: z.string(),
});
export const DriveShareSchema = z.object({
  id,
  // Null when the account no longer exists or is disabled.
  address: z.string().nullable(),
  access,
});
export const DriveLinkSchema = z.object({
  id,
  expiresAt: z.string(),
  // Null when the link can be revoked but not shown again.
  token: z.string().nullable(),
});
export type DriveShare = z.infer<typeof DriveShareSchema>;
export type DriveLink = z.infer<typeof DriveLinkSchema>;
export const DriveOutputSchema = z.union([
  DriveEntrySchema,
  z.object({ entries: z.array(DriveEntrySchema) }),
  z.object({ id, url: z.url().nullable(), expiresIn: z.number().positive() }),
  z.object({ url: z.url(), expiresIn: z.number().positive() }),
  z.object({ deleted: z.literal(true) }),
  z.object({ shared: z.literal(true) }),
  z.object({ revoked: z.literal(true) }),
  z.object({ id, token: z.string(), expiresAt: z.string() }),
  z.object({
    shares: z.array(DriveShareSchema),
    links: z.array(DriveLinkSchema),
  }),
]);
export type DriveOutput = z.infer<typeof DriveOutputSchema>;
// Personal API tokens let scripts and agents call the Drive API with
// `Authorization: Bearer <token>`. Tokens are managed with a web session only.
const tokenName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(
    (s) => s.isWellFormed() && !s.split("").some((c) => c.charCodeAt(0) < 32),
  );
export const DriveApiTokenSchema = z.object({
  id,
  name: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  // Null for a token without expiry.
  expiresAt: z.string().nullable(),
});
export const DriveApiTokenCreateSchema = z.object({
  name: tokenName,
  expiresAt: z.iso.datetime({ offset: true }).nullable().default(null),
});
export type DriveApiToken = z.infer<typeof DriveApiTokenSchema>;
export const driveContract = {
  tokens: {
    list: oc
      .route({
        method: "GET",
        path: "/v1/tokens",
        summary: "List personal API tokens",
        tags: ["drive"],
      })
      .output(z.object({ tokens: z.array(DriveApiTokenSchema) })),
    create: oc
      .errors({
        TOO_MANY_TOKENS: { status: 409, message: "Too many active tokens" },
      })
      .route({
        method: "POST",
        path: "/v1/tokens",
        summary: "Create a personal API token; the token is shown once",
        tags: ["drive"],
      })
      .input(DriveApiTokenCreateSchema)
      .output(DriveApiTokenSchema.extend({ token: z.string() })),
    revoke: oc
      .route({
        method: "DELETE",
        path: "/v1/tokens/{id}",
        summary: "Revoke a personal API token",
        tags: ["drive"],
      })
      .input(z.object({ id }))
      .output(z.object({ revoked: z.literal(true) })),
  },
  command: oc
    .errors({
      NO_PLAN: { status: 403, message: "No active plan" },
      QUOTA_EXCEEDED: { status: 403, message: "Quota exceeded" },
      RECIPIENT_NOT_FOUND: {
        status: 404,
        message: "No account on this server uses this address",
      },
    })
    .route({
      method: "POST",
      path: "/v1/command",
      summary: "Drive operations",
      tags: ["drive"],
    })
    .input(DriveCommandSchema)
    .output(DriveOutputSchema),
};
