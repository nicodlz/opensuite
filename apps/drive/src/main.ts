import { createReadinessService, probe } from "@opensuite/core";
import process from "node:process";
import { PrismaClient } from "./db/generated/index.js";
import { createStorage } from "./adapters/storage.ts";
import { httpSessionVerifier } from "./adapters/session.ts";
import { httpEntitlements, httpQuotaRefresh } from "./adapters/entitlements.ts";
import { httpAccountDirectory } from "./adapters/accounts.ts";
import { linkKey } from "./sharing/tokens.ts";
import { loadRuntimeConfig, readServiceTokens } from "./runtime.ts";
import { createDrive } from "./services/drive.ts";
import { createApiTokens } from "./services/api-tokens.ts";
import { buildServer } from "./server.ts";

const config = await loadRuntimeConfig();
const db = new PrismaClient({
  datasources: { db: { url: config.DRIVE_DATABASE_URL } },
});
const storage = createStorage({
  endpoint: config.DRIVE_S3_ENDPOINT,
  publicEndpoint: config.DRIVE_S3_PUBLIC_ENDPOINT,
  region: config.DRIVE_S3_REGION,
  bucket: config.DRIVE_S3_BUCKET,
  prefix: config.DRIVE_S3_PREFIX,
  accessKeyId: config.DRIVE_S3_ACCESS_KEY,
  secretAccessKey: config.DRIVE_S3_SECRET_KEY,
  forcePathStyle: config.DRIVE_S3_PATH_STYLE === "true",
});
const readiness = createReadinessService({
  probes: [
    probe("database", async () => {
      await db.$queryRaw`SELECT 1`;
    }),
    probe("object-storage", (signal) => storage.check(signal)),
  ],
  timeoutMs: 2000,
  now: () => new Date(),
  monotonicMs: () => performance.now(),
});

const { configuredToken, internalToken } = await readServiceTokens(config);
const token =
  config.ESUNO_DEPLOYMENT_MODE === "cloud"
    ? (configuredToken ?? internalToken)
    : undefined;
if (config.ESUNO_DEPLOYMENT_MODE === "cloud" && token === undefined) {
  process.stderr.write("Cloud Drive requires an entitlements token\n");
  process.exit(1);
}
// Sharing by address, copyable links and API tokens need the internal token.
const accounts =
  internalToken === undefined
    ? undefined
    : httpAccountDirectory(config.DRIVE_SESSION_API, internalToken);
const drive = createDrive(
  db,
  storage,
  token === undefined
    ? (config.DRIVE_QUOTA_BYTES ?? null)
    : httpEntitlements(
        config.DRIVE_ENTITLEMENTS_API ?? config.DRIVE_SESSION_API,
        token,
      ),
  token === undefined
    ? undefined
    : httpQuotaRefresh(
        config.DRIVE_ENTITLEMENTS_API ?? config.DRIVE_SESSION_API,
        token,
      ),
  internalToken === undefined || accounts === undefined
    ? {}
    : { accounts, linkKey: linkKey(internalToken) },
);
const app = buildServer(
  drive,
  storage,
  httpSessionVerifier(
    config.DRIVE_SESSION_API,
    configuredToken ?? internalToken,
  ),
  readiness,
  config.DRIVE_TRUSTED_ORIGINS,
  internalToken,
  {
    maxEntries: config.DRIVE_ZIP_MAX_ENTRIES,
    maxBytes: config.DRIVE_ZIP_MAX_BYTES,
  },
  accounts === undefined ? undefined : createApiTokens(db, accounts),
);
let sweepTask: Promise<void> | undefined;
const runSweep = async () => {
  try {
    await drive.sweepExpired();
  } catch (error) {
    app.log.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "Drive upload sweep failed",
    );
  }
};
const sweep = () => {
  if (sweepTask !== undefined) return;
  sweepTask = runSweep().finally(() => {
    sweepTask = undefined;
  });
};
const timer = setInterval(sweep, 60_000);
timer.unref();
sweep();
app.addHook("onClose", async () => {
  clearInterval(timer);
  await sweepTask;
  storage.close();
  await db.$disconnect();
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    void app.close();
  });
await app.listen({ host: config.DRIVE_HOST, port: config.DRIVE_PORT });
