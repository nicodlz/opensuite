import { err, ok } from "neverthrow";
import { z } from "zod";

// These values in deploy/env.example are reserved for configuration validation.
const exampleEndpoint = "https://change-me.invalid";
const exampleValue = "CHANGE_ME";

const Env = z.object({
  ESUNO_DEPLOYMENT_MODE: z
    .enum(["self-hosted", "cloud"])
    .default("self-hosted"),
  DRIVE_HOST: z.string().default("0.0.0.0"),
  DRIVE_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DRIVE_DATABASE_URL: z
    .url()
    .refine((s) => ["postgres:", "postgresql:"].includes(new URL(s).protocol)),
  DRIVE_SESSION_API: z
    .url()
    .refine((s) => ["http:", "https:"].includes(new URL(s).protocol)),
  DRIVE_S3_ENDPOINT: z
    .url()
    .refine(
      (value) => value !== exampleEndpoint,
      "Replace the Drive endpoint placeholder",
    ),
  DRIVE_S3_PUBLIC_ENDPOINT: z
    .url()
    .refine(
      (value) => value !== exampleEndpoint,
      "Replace the Drive public endpoint placeholder",
    ),
  DRIVE_S3_REGION: z
    .string()
    .min(1)
    .refine(
      (value) => value !== exampleValue,
      "Replace the Drive region placeholder",
    ),
  DRIVE_S3_BUCKET: z
    .string()
    .min(3)
    .refine(
      (value) => value !== exampleValue,
      "Replace the Drive bucket placeholder",
    ),
  DRIVE_S3_PREFIX: z.string().regex(/^(?:[a-zA-Z0-9_-]+\/)*$/),
  DRIVE_S3_ACCESS_KEY: z
    .string()
    .min(1)
    .refine(
      (value) => value !== exampleValue,
      "Replace the Drive access key placeholder",
    ),
  DRIVE_S3_SECRET_KEY: z
    .string()
    .min(1, "Set DRIVE_S3_SECRET_FILE to a non-empty secret file"),
  DRIVE_S3_PATH_STYLE: z.enum(["true", "false"]).default("true"),
  // Exact origins whose pages may send state-changing requests.
  DRIVE_TRUSTED_ORIGINS: z
    .string()
    .transform((value) => value.split(/[\s,]+/).filter(Boolean))
    .pipe(
      z
        .array(
          z.url().refine((origin) => {
            const url = new URL(origin);
            return (
              ["http:", "https:"].includes(url.protocol) &&
              url.origin === origin &&
              !url.hostname.includes("*")
            );
          }),
        )
        .min(1),
    ),
  DRIVE_ZIP_MAX_ENTRIES: z.coerce
    .number()
    .int()
    .positive()
    .max(100_000)
    .default(10_000),
  DRIVE_ZIP_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER)
    .default(10_000_000_000),
  DRIVE_QUOTA_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER)
    .optional(),
  DRIVE_ENTITLEMENTS_TOKEN_FILE: z.string().min(1).optional(),
  DRIVE_INTERNAL_TOKEN_FILE: z.string().min(1).optional(),
  DRIVE_ENTITLEMENTS_API: z.url().optional(),
});
export type Config = z.infer<typeof Env>;
export const loadConfig = (environment: NodeJS.ProcessEnv) => {
  const parsed = Env.safeParse({
    ...environment,
    DRIVE_QUOTA_BYTES: environment["DRIVE_QUOTA_BYTES"] || undefined,
    DRIVE_ENTITLEMENTS_TOKEN_FILE:
      environment["DRIVE_ENTITLEMENTS_TOKEN_FILE"] || undefined,
    DRIVE_INTERNAL_TOKEN_FILE:
      environment["DRIVE_INTERNAL_TOKEN_FILE"] || undefined,
    DRIVE_ENTITLEMENTS_API: environment["DRIVE_ENTITLEMENTS_API"] || undefined,
  });
  return parsed.success
    ? ok(parsed.data)
    : err({
        issues: parsed.error.issues.map((i) => ({
          path: i.path,
          message: i.message,
        })),
      });
};
