import { okAsync } from "neverthrow";
import { afterAll, expect, it } from "vitest";
import { PrismaClient } from "../src/db/generated/index.js";
import { createStorage } from "../src/adapters/storage.ts";
import { createDrive } from "../src/services/drive.ts";
import { buildServer } from "../src/server.ts";

const storage = createStorage({
  endpoint: "http://127.0.0.1:1",
  publicEndpoint: "http://127.0.0.1:1",
  region: "test",
  bucket: "test",
  prefix: "",
  accessKeyId: "fake",
  secretAccessKey: "fake",
  forcePathStyle: true,
});
const database = new PrismaClient({
  datasources: { db: { url: "postgresql://test:test@127.0.0.1:1/test" } },
});
const origin = "https://drive.example.test";
// Without a token service (no internal token), API tokens are refused.
const app = buildServer(
  createDrive(database, storage, 1000),
  storage,
  { verify: (cookie) => okAsync(cookie === "user=a" ? "a" : null) },
  undefined,
  [origin],
);
afterAll(async () => {
  await app.close();
  storage.close();
  await database.$disconnect();
});

it("refuses tokens when the token service is not configured", async () => {
  const response = await app.inject({
    method: "POST",
    url: "/v1/command",
    headers: {
      authorization: `Bearer esd_${"A".repeat(43)}`,
      "content-type": "application/json",
    },
    payload: { action: "shared" },
  });
  expect(response.statusCode).toBe(401);
  const listed = await app.inject({
    url: "/v1/tokens",
    headers: { cookie: "user=a" },
  });
  expect(listed.statusCode).toBe(503);
});

it("keeps the origin check for cookie requests that add an Authorization header", async () => {
  const response = await app.inject({
    method: "POST",
    url: "/v1/command",
    headers: {
      cookie: "user=a",
      authorization: "Bearer x",
      "content-type": "application/json",
    },
    payload: { action: "shared" },
  });
  expect(response.statusCode).toBe(403);
});
