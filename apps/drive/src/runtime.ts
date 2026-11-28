import { readFile } from "node:fs/promises";
import process from "node:process";
import { loadConfig, type Config } from "./config.ts";

/** Configuration from the environment and its secret files; exits if invalid. */
export const loadRuntimeConfig = async (): Promise<Config> => {
  const env = { ...process.env };
  if (env["DRIVE_INTERNAL_TOKEN_OVERRIDE_FILE"])
    env["DRIVE_INTERNAL_TOKEN_FILE"] =
      env["DRIVE_INTERNAL_TOKEN_OVERRIDE_FILE"];
  if (
    env["DRIVE_DATABASE_URL"] === undefined &&
    env["DRIVE_DATABASE_PASSWORD_FILE"] !== undefined
  ) {
    const password = (
      await readFile(env["DRIVE_DATABASE_PASSWORD_FILE"], "utf8")
    ).trim();
    const url = new URL("postgresql://postgres:5432/");
    url.username = "opensuite_drive";
    url.password = password;
    url.pathname = `/${encodeURIComponent(env["POSTGRES_DRIVE_DB"] ?? "opensuite_drive")}`;
    env["DRIVE_DATABASE_URL"] = url.toString();
  }
  if (env["DRIVE_S3_SECRET_KEY_FILE"] !== undefined) {
    env["DRIVE_S3_SECRET_KEY"] = (
      await readFile(env["DRIVE_S3_SECRET_KEY_FILE"], "utf8")
    ).trim();
  }
  const result = loadConfig(env);
  if (result.isErr()) {
    process.stderr.write(
      `${JSON.stringify({ message: "invalid Drive configuration", issues: result.error.issues })}\n`,
    );
    process.exit(1);
  }
  return result.value;
};

/** Service tokens shared with the API; exits on a configured but short token. */
export const readServiceTokens = async (config: Config) => {
  const configuredToken =
    config.DRIVE_ENTITLEMENTS_TOKEN_FILE === undefined
      ? undefined
      : (await readFile(config.DRIVE_ENTITLEMENTS_TOKEN_FILE, "utf8")).trim();
  if (configuredToken !== undefined && configuredToken.length < 32) {
    process.stderr.write("invalid Drive entitlements token\n");
    process.exit(1);
  }
  const internalToken =
    config.DRIVE_INTERNAL_TOKEN_FILE === undefined
      ? configuredToken
      : (await readFile(config.DRIVE_INTERNAL_TOKEN_FILE, "utf8")).trim();
  if (internalToken !== undefined && internalToken.length < 32) {
    process.stderr.write("invalid Drive internal token\n");
    process.exit(1);
  }
  return { configuredToken, internalToken };
};
