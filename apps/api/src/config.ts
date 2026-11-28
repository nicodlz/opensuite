import { createECDH, createPrivateKey } from "node:crypto";
import { err, ok, type Result } from "neverthrow";
import { readFile } from "node:fs/promises";
import { z } from "zod";

const EnvSchema = z.object({
  API_HOST: z.string().min(1).default("127.0.0.1"),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  READINESS_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(50)
    .max(30_000)
    .default(2000),
  ADDRESS_PER_USER_CAP: z.coerce.number().int().min(1).max(100000).default(50),
  ALIAS_PER_USER_CAP: z.coerce.number().int().min(1).max(100000).default(1000),
});

export interface ApiConfig {
  readonly host: string;
  readonly port: number;
  readonly logLevel: z.infer<typeof EnvSchema>["LOG_LEVEL"];
  readonly readinessTimeoutMs: number;
  readonly aliasPerUserCap: number;
  readonly addressPerUserCap: number;
}

export interface ConfigError {
  readonly kind: "invalid_environment";
  /** Variable names and reasons only; values are never echoed. */
  readonly issues: readonly string[];
}

export const loadConfig = (
  env: Readonly<Record<string, string | undefined>>,
): Result<ApiConfig, ConfigError> => {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    return err({
      kind: "invalid_environment",
      issues: parsed.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      ),
    });
  }
  return ok({
    host: parsed.data.API_HOST,
    port: parsed.data.API_PORT,
    logLevel: parsed.data.LOG_LEVEL,
    readinessTimeoutMs: parsed.data.READINESS_TIMEOUT_MS,
    aliasPerUserCap: parsed.data.ALIAS_PER_USER_CAP,
    addressPerUserCap: parsed.data.ADDRESS_PER_USER_CAP,
  });
};

const DatabaseEnvironment = z.object({
  POSTGRES_HOST: z.string().min(1).optional(),
  POSTGRES_DB: z.string().min(1).optional(),
  APP_DATABASE_PASSWORD_FILE: z.string().min(1).optional(),
});

/** Resolve secrets without returning file contents or driver errors to logs. */
export const loadApplicationDatabaseUrl = async (
  env: Readonly<Record<string, string | undefined>>,
): Promise<Result<string, ConfigError>> => {
  const parsed = DatabaseEnvironment.safeParse(env);
  if (!parsed.success)
    return err({
      kind: "invalid_environment",
      issues: ["invalid database configuration"],
    });
  const {
    POSTGRES_HOST: host,
    POSTGRES_DB: database,
    APP_DATABASE_PASSWORD_FILE: file,
  } = parsed.data;
  if (host === undefined || database === undefined || file === undefined)
    return err({
      kind: "invalid_environment",
      issues: ["database connection is not configured"],
    });
  try {
    const password = (await readFile(file, "utf8")).trim();
    if (password.length < 32)
      return err({
        kind: "invalid_environment",
        issues: ["invalid database secret"],
      });
    const url = new URL("postgresql://localhost:5432/");
    url.hostname = host;
    url.username = "opensuite_app";
    url.password = password;
    url.pathname = `/${encodeURIComponent(database)}`;
    return ok(url.toString());
  } catch {
    return err({
      kind: "invalid_environment",
      issues: ["database secret unavailable"],
    });
  }
};

const mailDomain = z
  .string()
  .min(1)
  .regex(
    /^(?=.{1,253}$)[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?)+$/,
  );
/** Validate the subscriber policy against the same account-domain lookup used by auth. */
export async function loadSubscriberDomains(
  env: Readonly<Record<string, string | undefined>>,
  mode: "cloud" | "self-hosted",
  accountDomain: string,
  isAccountDomain: (name: string) => Promise<boolean>,
): Promise<Result<readonly string[] | undefined, ConfigError>> {
  const raw = env["SUBSCRIBER_DOMAINS"]?.trim();
  if (!raw)
    return mode === "cloud"
      ? err({
          kind: "invalid_environment",
          issues: ["cloud mode requires SUBSCRIBER_DOMAINS"],
        })
      : ok(undefined);
  const parsed = z
    .array(mailDomain)
    .min(1)
    .safeParse(raw.split(",").map((name) => name.trim().toLowerCase()));
  if (!parsed.success)
    return err({
      kind: "invalid_environment",
      issues: ["invalid SUBSCRIBER_DOMAINS"],
    });
  const domains = [...new Set(parsed.data)];
  if (mode === "cloud" && !domains.includes(accountDomain))
    return err({
      kind: "invalid_environment",
      issues: ["BILLING_ACCOUNT_DOMAIN must be in SUBSCRIBER_DOMAINS"],
    });
  if (!(await Promise.all(domains.map(isAccountDomain))).every(Boolean))
    return err({
      kind: "invalid_environment",
      issues: [
        "SUBSCRIBER_DOMAINS contains a domain that is not an account domain",
      ],
    });
  return ok(
    mode === "cloud"
      ? [accountDomain, ...domains.filter((domain) => domain !== accountDomain)]
      : domains,
  );
}
const AuthEnvironment = z.object({
  TRUSTED_PROXY_IP: z.ipv4(),
  AUTH_PUBLIC_ORIGIN: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value;
  }),
  MAIL_DOMAIN: mailDomain,
  // Further domains accepted for accounts, comma separated.
  MAIL_DOMAINS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item !== ""),
    )
    .pipe(z.array(mailDomain)),
  STALWART_INTERNAL_ORIGIN: z.url().refine((value) => {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && url.origin === value;
  }),
  STALWART_MANAGEMENT_CLIENT_IP: z.ipv4().optional(),
  AUTH_PRODUCT_ORIGINS: z.string().optional(),
  VAULT_PUBLIC_HOST: z.string().default("vault.localhost"),
  AUTH_SECRET_FILE: z.string().min(1),
  MAILBOX_KEY_FILE: z.string().min(1),
  STALWART_MANAGEMENT_PASSWORD_FILE: z.string().min(1),
});

const productNames = ["mail", "drive", "calendar", "vault", "music"] as const;
export type ProductName = (typeof productNames)[number];
/**
 * Parses application origins and the optional `vault=https://vault.example` vault.
 * Vault is separated before configuring authentication and handoffs.
 * Mail is always served by the public authentication origin. Every origin
 * must be an exact HTTPS origin; wildcards and parent domains are refused.
 */
export const parseProductOrigins = (
  publicOrigin: string,
  value: string | undefined,
): Partial<Record<ProductName, string>> | null => {
  const origins: Partial<Record<ProductName, string>> = { mail: publicOrigin };
  for (const entry of (value ?? "").split(",")) {
    const item = entry.trim();
    if (item === "") continue;
    const separator = item.indexOf("=");
    const name = item.slice(0, separator);
    const origin = item.slice(separator + 1);
    const product = productNames.find((candidate) => candidate === name);
    if (separator < 1 || product === undefined || product === "mail")
      return null;
    if (origins[product] !== undefined) return null;
    try {
      const url = new URL(origin);
      if (
        url.protocol !== "https:" ||
        url.origin !== origin ||
        !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(
          url.hostname,
        )
      )
        return null;
    } catch {
      return null;
    }
    if (Object.values(origins).includes(origin)) return null;
    origins[product] = origin;
  }
  return origins;
};

export const loadAuthConfig = async (
  env: Readonly<Record<string, string | undefined>>,
) => {
  const parsed = AuthEnvironment.safeParse(env);
  if (!parsed.success)
    return err<never, ConfigError>({
      kind: "invalid_environment",
      issues: ["invalid authentication configuration"],
    });
  try {
    const [secret, mailboxKey, adminPassword] = await Promise.all([
      readFile(parsed.data.AUTH_SECRET_FILE, "utf8"),
      readFile(parsed.data.MAILBOX_KEY_FILE, "utf8"),
      readFile(parsed.data.STALWART_MANAGEMENT_PASSWORD_FILE, "utf8"),
    ]);
    const values = z
      .object({
        secret: z.string().min(32),
        mailboxKey: z.string().regex(/^[a-f0-9]{64}$/),
        adminPassword: z.string().min(32),
      })
      .safeParse({
        secret: secret.trim(),
        mailboxKey: mailboxKey.trim(),
        adminPassword: adminPassword.trim(),
      });
    if (!values.success)
      return err<never, ConfigError>({
        kind: "invalid_environment",
        issues: ["invalid authentication secrets"],
      });
    const productOrigins = parseProductOrigins(
      parsed.data.AUTH_PUBLIC_ORIGIN,
      parsed.data.AUTH_PRODUCT_ORIGINS,
    );
    if (productOrigins === null)
      return err<never, ConfigError>({
        kind: "invalid_environment",
        issues: ["invalid product origins"],
      });
    const { vault: vaultOrigin, ...appOrigins } = productOrigins;
    if (
      vaultOrigin !== undefined &&
      vaultOrigin !== `https://${parsed.data.VAULT_PUBLIC_HOST.toLowerCase()}`
    )
      return err<never, ConfigError>({
        kind: "invalid_environment",
        issues: ["Vault origin must match VAULT_PUBLIC_HOST"],
      });
    return ok({
      publicOrigin: parsed.data.AUTH_PUBLIC_ORIGIN,
      productOrigins: appOrigins,
      ...(vaultOrigin === undefined ? {} : { vaultOrigin }),
      mailDomain: parsed.data.MAIL_DOMAIN,
      mailDomains: [
        ...new Set([parsed.data.MAIL_DOMAIN, ...parsed.data.MAIL_DOMAINS]),
      ],
      trustedProxyIp: parsed.data.TRUSTED_PROXY_IP,
      stalwartOrigin: parsed.data.STALWART_INTERNAL_ORIGIN,
      mailReadyUrl: new URL(
        "/healthz/ready",
        parsed.data.STALWART_INTERNAL_ORIGIN,
      ).toString(),
      ...(parsed.data.STALWART_MANAGEMENT_CLIENT_IP === undefined
        ? {}
        : { managementClientIp: parsed.data.STALWART_MANAGEMENT_CLIENT_IP }),
      ...values.data,
    });
  } catch {
    return err<never, ConfigError>({
      kind: "invalid_environment",
      issues: ["authentication secrets unavailable"],
    });
  }
};

/** VAPID material is read from files and never included in diagnostics. */
export async function loadVapidConfig(
  env: Readonly<Record<string, string | undefined>>,
) {
  try {
    const publicFile = z.string().min(1).parse(env["VAPID_PUBLIC_KEY_FILE"]);
    const privateFile = z.string().min(1).parse(env["VAPID_PRIVATE_KEY_FILE"]);
    const [publicKey, privateKey] = await Promise.all([
      readFile(publicFile, "utf8"),
      readFile(privateFile, "utf8"),
    ]);
    const keys = z
      .object({
        publicKey: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
        privateKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      })
      .parse({ publicKey: publicKey.trim(), privateKey: privateKey.trim() });
    const curve = createECDH("prime256v1");
    curve.setPrivateKey(Buffer.from(keys.privateKey, "base64url"));
    if (curve.getPublicKey().toString("base64url") !== keys.publicKey)
      throw new Error("Invalid key pair");
    return ok(keys);
  } catch {
    return err<never, ConfigError>({
      kind: "invalid_environment",
      issues: ["VAPID secrets unavailable or invalid"],
    });
  }
}

/**
 * FCM HTTP v1 sender for the Esuno Android apps: a Google service account key
 * read from FCM_SERVICE_ACCOUNT_FILE. Unset means no native push; the key is
 * never included in diagnostics.
 */
export async function loadFcmConfig(
  env: Readonly<Record<string, string | undefined>>,
) {
  const file = env["FCM_SERVICE_ACCOUNT_FILE"];
  if (file === undefined || file === "") return ok(undefined);
  try {
    const account = z
      .object({
        type: z.literal("service_account"),
        project_id: z.string().regex(/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/),
        client_email: z.email(),
        private_key: z.string().includes("PRIVATE KEY"),
        token_uri: z.url().refine((value) => value.startsWith("https://")),
      })
      .parse(JSON.parse(await readFile(file, "utf8")));
    createPrivateKey(account.private_key);
    return ok(account);
  } catch {
    return err<never, ConfigError>({
      kind: "invalid_environment",
      issues: ["FCM service account unavailable or invalid"],
    });
  }
}

const MailPushEnvironment = z.object({
  MAIL_PUSH_POLL_SECONDS: z.coerce.number().int().min(5).max(300).default(30),
  MAIL_PUSH_REFRESH_SECONDS: z.coerce
    .number()
    .int()
    .min(5)
    .max(300)
    .default(10),
  MAIL_PUSH_FRESHNESS_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(86400)
    .default(900),
  MAIL_PUSH_BURST_SECONDS: z.coerce.number().int().min(0).max(30).default(3),
  MAIL_PUSH_BURST_THRESHOLD: z.coerce.number().int().min(1).max(100).default(3),
  MAIL_PUSH_CONNECTIONS: z.coerce.number().int().min(0).max(1000).default(50),
});
export function loadMailPushConfig(
  env: Readonly<Record<string, string | undefined>>,
) {
  const result = MailPushEnvironment.safeParse(env);
  if (!result.success)
    return err<never, ConfigError>({
      kind: "invalid_environment",
      issues: result.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      ),
    });
  const value = result.data;
  return ok({
    pollMs: value.MAIL_PUSH_POLL_SECONDS * 1000,
    refreshMs: value.MAIL_PUSH_REFRESH_SECONDS * 1000,
    freshnessMs: value.MAIL_PUSH_FRESHNESS_SECONDS * 1000,
    burstMs: value.MAIL_PUSH_BURST_SECONDS * 1000,
    burstThreshold: value.MAIL_PUSH_BURST_THRESHOLD,
    pushConnections: value.MAIL_PUSH_CONNECTIONS,
  });
}

const BillingEnvironment = z.object({
  ESUNO_DEPLOYMENT_MODE: z
    .enum(["self-hosted", "cloud"])
    .default("self-hosted"),
  STRIPE_SECRET_KEY_FILE: z.string().min(1).optional(),
  STRIPE_WEBHOOK_SECRET_FILE: z.string().min(1).optional(),
  BILLING_INTERNAL_TOKEN_FILE: z.string().min(1).optional(),
  STRIPE_AUTOMATIC_TAX: z.enum(["true", "false"]).default("true"),
  // Where a cancelled checkout returns; the public site by default.
  BILLING_CANCEL_URL: z
    .url()
    .refine((value) => new URL(value).protocol === "https:")
    .optional(),
  // Domain of the accounts created by a paid public checkout; MAIL_DOMAIN by default.
  BILLING_ACCOUNT_DOMAIN: z
    .string()
    .regex(
      /^(?=.{1,253}$)[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?)+$/,
    )
    .optional(),
});
export type BillingConfig =
  | { readonly mode: "self-hosted" }
  | {
      readonly mode: "cloud";
      readonly stripeSecretKey: string;
      readonly webhookSecret: string;
      readonly internalToken: string;
      readonly automaticTax: boolean;
      readonly cancelUrl?: string;
      readonly accountDomain?: string;
    };
/**
 * The deployment mode comes from trusted server configuration only. Cloud
 * mode never falls back to self-hosted: missing Stripe secrets are fatal.
 */
export async function loadBillingConfig(
  env: Readonly<Record<string, string | undefined>>,
): Promise<Result<BillingConfig, ConfigError>> {
  const parsed = BillingEnvironment.safeParse({
    ...env,
    STRIPE_SECRET_KEY_FILE: env["STRIPE_SECRET_KEY_FILE"] || undefined,
    STRIPE_WEBHOOK_SECRET_FILE: env["STRIPE_WEBHOOK_SECRET_FILE"] || undefined,
    BILLING_INTERNAL_TOKEN_FILE:
      env["BILLING_INTERNAL_TOKEN_FILE"] || undefined,
    BILLING_CANCEL_URL: env["BILLING_CANCEL_URL"] || undefined,
    BILLING_ACCOUNT_DOMAIN: env["BILLING_ACCOUNT_DOMAIN"] || undefined,
  });
  if (!parsed.success)
    return err({
      kind: "invalid_environment",
      issues: parsed.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      ),
    });
  const value = parsed.data;
  if (value.ESUNO_DEPLOYMENT_MODE === "self-hosted")
    return ok({ mode: "self-hosted" });
  const files = [
    value.STRIPE_SECRET_KEY_FILE,
    value.STRIPE_WEBHOOK_SECRET_FILE,
    value.BILLING_INTERNAL_TOKEN_FILE,
  ];
  if (files.some((file) => file === undefined))
    return err({
      kind: "invalid_environment",
      issues: ["cloud mode requires Stripe and internal token secret files"],
    });
  try {
    const [secretKey, webhookSecret, internalToken] = await Promise.all(
      files.map(async (file) => (await readFile(file ?? "", "utf8")).trim()),
    );
    const secrets = z
      .object({
        secretKey: z.string().regex(/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/),
        webhookSecret: z.string().regex(/^whsec_[A-Za-z0-9+/=]{16,}$/),
        internalToken: z.string().min(32),
      })
      .safeParse({ secretKey, webhookSecret, internalToken });
    if (!secrets.success)
      return err({
        kind: "invalid_environment",
        issues: ["invalid billing secrets"],
      });
    return ok({
      mode: "cloud",
      stripeSecretKey: secrets.data.secretKey,
      webhookSecret: secrets.data.webhookSecret,
      internalToken: secrets.data.internalToken,
      automaticTax: value.STRIPE_AUTOMATIC_TAX === "true",
      ...(value.BILLING_CANCEL_URL === undefined
        ? {}
        : { cancelUrl: value.BILLING_CANCEL_URL }),
      ...(value.BILLING_ACCOUNT_DOMAIN === undefined
        ? {}
        : { accountDomain: value.BILLING_ACCOUNT_DOMAIN }),
    });
  } catch {
    return err({
      kind: "invalid_environment",
      issues: ["billing secrets unavailable"],
    });
  }
}
