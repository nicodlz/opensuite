import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { errAsync, okAsync } from "neverthrow";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { z } from "zod";
import { PrismaClient } from "../src/db/generated/index.js";
import { configureDriveRole } from "../src/db/role.ts";
import { createStorage } from "../src/adapters/storage.ts";
import { createDrive } from "../src/services/drive.ts";
import { buildServer } from "../src/server.ts";
import {
  createApiTokens,
  MAX_ACTIVE_TOKENS,
} from "../src/services/api-tokens.ts";
import { createComposeNetworks } from "../../../test-support/compose-networks.js";
import type { SessionVerifier } from "../src/domain/session.ts";
import type { AccountDirectory } from "../src/domain/accounts.ts";
import { linkKey } from "../src/sharing/tokens.ts";
import {
  DriveLinkSchema,
  DriveShareSchema,
  type DriveCommand,
} from "@opensuite/contracts";
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  CreateMultipartUploadCommand,
  AbortMultipartUploadCommand,
} from "@aws-sdk/client-s3";
import {
  reconcileObjects,
  type ReconciliationFinding,
} from "../src/services/reconcile.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const run = promisify(execFile);
const inputRunId = process.env[["CLE", "ITO_RUN_ID"].join("")] ?? "local";
const runId =
  inputRunId
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .slice(0, 30) || "local";
const project = `opensuite-drive-${runId}-${randomUUID().slice(0, 8)}`;
const networks = createComposeNetworks(project);
const args = [
  "compose",
  "--profile",
  "dev",
  "--project-name",
  project,
  "--env-file",
  "deploy/env.example",
  "-f",
  "compose.yaml",
  "-f",
  "compose.test.yaml",
  "-f",
  "apps/drive/test/compose.drive.yaml",
];
const compose = async (...cmd: string[]) =>
  (
    await run("docker", [...args, ...cmd], {
      cwd: root,
      env: {
        ...process.env,
        ...networks.env,
        DRIVE_S3_ENDPOINT: "http://localstack:4566",
        DRIVE_S3_PUBLIC_ENDPOINT: "http://localhost:4566",
        DRIVE_S3_BUCKET: "opensuite-drive",
        DRIVE_S3_REGION: "us-east-1",
        DRIVE_S3_ACCESS_KEY: "test",
        DRIVE_S3_SECRET_FILE: "/dev/null",
      },
      maxBuffer: 16 * 1024 * 1024,
    })
  ).stdout;
const cleanup = async () => {
  try {
    await compose("down", "--volumes", "--remove-orphans", "--timeout", "10");
  } finally {
    await networks.release();
  }
  const filter = `label=com.docker.compose.project=${project}`;
  const leftovers = await Promise.all([
    run("docker", ["ps", "-aq", "--filter", filter]),
    run("docker", ["volume", "ls", "-q", "--filter", filter]),
    run("docker", ["network", "ls", "-q", "--filter", filter]),
  ]);
  if (leftovers.some((result) => result.stdout.trim().length > 0))
    throw new Error(`Fixture cleanup incomplete for ${project}`);
};
let db: PrismaClient;
let storage: ReturnType<typeof createStorage>;
let drive: ReturnType<typeof createDrive>;
let app: ReturnType<typeof buildServer>;
let s3Endpoint: string;
let closeResources = () => Promise.resolve();
const sessions: SessionVerifier = {
  verify: (cookie) =>
    okAsync(cookie === "user=a" ? "a" : cookie === "user=b" ? "b" : null),
};
// Accounts of the application, by user ID.
const accounts = new Map([
  ["a", "alice@example.test"],
  ["b", "bob@example.test"],
  ["c", "carol@example.test"],
  ["meter-writer", "writer@example.test"],
]);
const directoryState: { down: boolean; resolved: string[] } = {
  down: false,
  resolved: [],
};
const directory: AccountDirectory = {
  resolve: (address) => {
    directoryState.resolved.push(address);
    if (directoryState.down) return errAsync("unavailable");
    const match = [...accounts].find(
      ([, known]) => known === address.toLowerCase(),
    );
    return okAsync(match?.[0] ?? null);
  },
  addresses: (userIds) =>
    directoryState.down
      ? errAsync("unavailable")
      : okAsync(
          new Map(
            userIds.flatMap((userId) => {
              const address = accounts.get(userId);
              return address === undefined ? [] : [[userId, address] as const];
            }),
          ),
        ),
};
const sharing = {
  accounts: directory,
  linkKey: linkKey("drive-test-internal-token-0123456789abcdef"),
};
const zipUrl = (ids: string[]) =>
  `/v1/zip?${new URLSearchParams({ ids: JSON.stringify(ids) }).toString()}`;
const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const resultId = z.object({ id: z.string() });
const signed = z.object({ id: z.string(), url: z.url().nullable() });
const signedPart = z.object({ url: z.url() });
const command = async (user: string, input: DriveCommand) =>
  drive.command(user, input);
const sharesOf = (output: unknown) =>
  z
    .object({
      shares: z.array(DriveShareSchema),
      links: z.array(DriveLinkSchema),
    })
    .parse(output);

beforeAll(async () => {
  try {
    await networks.reserve();
    await compose(
      "up",
      "--detach",
      "--wait",
      "--wait-timeout",
      "360",
      "postgres",
      "localstack",
    );
    const pgPort = /:(\d+)\s*$/.exec(
      await compose("port", "postgres", "5432"),
    )?.[1];
    const s3Port = /:(\d+)\s*$/.exec(
      await compose("port", "localstack", "4566"),
    )?.[1];
    if (pgPort === undefined || s3Port === undefined)
      throw new Error("Missing fixture port");
    const password = (
      await compose(
        "exec",
        "-T",
        "postgres",
        "cat",
        "/run/opensuite/postgres/password",
      )
    ).trim();
    const url = new URL("postgresql://127.0.0.1/opensuite_drive");
    url.port = pgPort;
    url.username = "opensuite";
    url.password = password;
    const admin = new PrismaClient({
      datasources: { db: { url: url.toString() } },
    });
    const drivePassword = "drive-test-password-01234567890123456789";
    try {
      await configureDriveRole(
        admin,
        drivePassword,
        "opensuite",
        "opensuite_drive",
      );
    } finally {
      await admin.$disconnect();
    }
    url.username = "opensuite_drive";
    url.password = drivePassword;
    await run(
      "pnpm",
      ["--filter", "@opensuite/drive", "exec", "prisma", "migrate", "deploy"],
      {
        cwd: root,
        env: { ...process.env, DATABASE_URL: url.toString() },
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    const endpoint = `http://127.0.0.1:${s3Port}`;
    s3Endpoint = endpoint;
    storage = createStorage({
      endpoint,
      publicEndpoint: endpoint,
      bucket: "opensuite-drive",
      prefix: "drive/",
      region: "us-east-1",
      accessKeyId: "test",
      secretAccessKey: "test",
      forcePathStyle: true,
    });
    drive = createDrive(db, storage, 7_000_000, undefined, sharing);
    app = buildServer(drive, storage, sessions);
    await app.ready();
    closeResources = async () => {
      await app.close();
      await db.$disconnect();
      storage.close();
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}, 480_000);
afterAll(async () => {
  try {
    await closeResources();
  } finally {
    await cleanup();
  }
}, 300_000);

it("uploads and protects files, shares, links and previews", async () => {
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  const begin = signed.parse(
    await command("a", {
      action: "upload",
      name: "photo.png",
      parentId: null,
      size: bytes.length,
      checksum: digest(bytes),
      contentType: "image/png",
      multipart: false,
    }),
  );
  if (begin.url === null) throw new Error("upload URL missing");
  expect(
    (
      await fetch(begin.url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: bytes,
      })
    ).ok,
  ).toBe(true);
  await expect(
    command("a", {
      action: "finish",
      id: begin.id,
      checksum: digest(Buffer.alloc(1)),
    }),
  ).rejects.toThrow(/checksum mismatch/);
  await command("a", { action: "finish", id: begin.id });
  await expect(storage.get(storage.key(begin.id, true))).rejects.toMatchObject({
    name: "NoSuchKey",
  });
  // A previously issued upload URL must not mutate the finalized object.
  expect(
    (
      await fetch(begin.url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: Buffer.alloc(bytes.length),
      })
    ).ok,
  ).toBe(true);
  const download = signedPart.parse(
    await command("a", { action: "download", id: begin.id }),
  );
  const response = await fetch(download.url);
  expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
  expect(response.headers.get("content-disposition")).toContain("attachment");
  const preview = await app.inject({
    method: "GET",
    url: `/v1/preview/${begin.id}`,
    headers: { cookie: "user=a" },
  });
  expect(preview.statusCode).toBe(200);
  expect(preview.headers["content-security-policy"]).toContain("sandbox");
  expect(preview.headers["x-content-type-options"]).toBe("nosniff");
  await expect(
    command("b", { action: "download", id: begin.id }),
  ).rejects.toThrow(/Entry not found/);
  await command("a", {
    action: "share",
    id: begin.id,
    address: "bob@example.test",
    access: "read",
  });
  await command("b", { action: "download", id: begin.id });
  const shared = z
    .object({ entries: z.array(resultId) })
    .parse(await command("b", { action: "shared" }));
  expect(shared.entries.map((entry) => entry.id)).toContain(begin.id);
  await expect(
    command("b", { action: "rename", id: begin.id, name: "no" }),
  ).rejects.toThrow(/Entry not found/);
  await command("a", {
    action: "share",
    id: begin.id,
    address: "Bob@Example.test",
    access: "write",
  });
  await command("b", { action: "rename", id: begin.id, name: "renamed.png" });
  const granted = sharesOf(
    await command("a", { action: "shares", id: begin.id }),
  );
  expect(granted.shares.map((share) => [share.address, share.access])).toEqual([
    ["bob@example.test", "write"],
  ]);
  await command("a", {
    action: "unshare",
    id: begin.id,
    shareId: granted.shares[0]?.id ?? "",
  });
  await expect(
    command("b", { action: "download", id: begin.id }),
  ).rejects.toThrow(/Entry not found/);
  const folder = resultId.parse(
    await command("a", { action: "folder", name: "folder", parentId: null }),
  );
  await command("a", { action: "move", id: begin.id, parentId: folder.id });
  await command("a", { action: "trash", id: begin.id });
  await expect(
    command("a", { action: "download", id: begin.id }),
  ).rejects.toThrow(/Entry not found/);
  await command("a", { action: "restore", id: begin.id });
  const link = z.object({ id: z.string(), token: z.string() }).parse(
    await command("a", {
      action: "link",
      id: begin.id,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }),
  );
  expect(
    (await app.inject({ method: "GET", url: `/v1/public/${link.token}` }))
      .statusCode,
  ).toBe(200);
  await command("a", { action: "unlink", id: begin.id, linkId: link.id });
  expect(
    (await app.inject({ method: "GET", url: `/v1/public/${link.token}` }))
      .statusCode,
  ).toBe(404);
  const expired = z.object({ token: z.string() }).parse(
    await command("a", {
      action: "link",
      id: begin.id,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }),
  );
  await db.publicLink.updateMany({
    where: { entryId: begin.id },
    data: { expiresAt: new Date(0) },
  });
  expect(
    (await app.inject({ method: "GET", url: `/v1/public/${expired.token}` }))
      .statusCode,
  ).toBe(404);
  await command("a", { action: "trash", id: begin.id });
  await command("a", { action: "delete", id: begin.id });
}, 120_000);

it("handles multipart and reserves quota before signing", async () => {
  const bytes = Buffer.alloc(5_300_000, 42);
  const begin = signed.parse(
    await command("a", {
      action: "upload",
      name: "large.bin",
      parentId: null,
      size: bytes.length,
      contentType: "application/octet-stream",
      multipart: true,
    }),
  );
  await expect(
    command("a", {
      action: "upload",
      name: "too-big",
      parentId: null,
      size: 2_000_000,
      checksum: digest(Buffer.alloc(0)),
      contentType: "application/octet-stream",
      multipart: false,
    }),
  ).rejects.toThrow(/Quota/);
  const parts = await Promise.all(
    [1, 2].map(async (partNumber) => {
      const part = signedPart.parse(
        await command("a", { action: "part", id: begin.id, partNumber }),
      );
      const offset = (partNumber - 1) * 5 * 1024 * 1024;
      const uploaded = await fetch(part.url, {
        method: "PUT",
        body: bytes.subarray(offset, offset + 5 * 1024 * 1024),
      });
      expect(uploaded.ok).toBe(true);
      const etag = uploaded.headers.get("etag");
      if (etag === null) throw new Error("missing part ETag");
      return { partNumber, etag };
    }),
  );
  // The checksum may arrive at finish, once the client has hashed the file.
  await expect(
    command("a", { action: "finish", id: begin.id, parts }),
  ).rejects.toThrow(/Missing upload checksum/);
  await command("a", {
    action: "finish",
    id: begin.id,
    parts,
    checksum: digest(bytes),
  });
  const download = signedPart.parse(
    await command("a", { action: "download", id: begin.id }),
  );
  expect(
    Buffer.from(await (await fetch(download.url)).arrayBuffer()).equals(bytes),
  ).toBe(true);
  await command("a", { action: "trash", id: begin.id });
  await command("a", { action: "delete", id: begin.id });
}, 120_000);

it("reserves a file above 5 GB, enforces quota and issues short-lived part URLs", async () => {
  const large = createDrive(db, storage, 10_000_000_000);
  const input = {
    action: "upload" as const,
    name: "large.bin",
    parentId: null,
    size: 5_000_000_001,
    checksum: digest(Buffer.alloc(0)),
    contentType: "application/octet-stream",
    multipart: true,
  };
  await expect(
    large.command("large-owner", { ...input, multipart: false }),
  ).rejects.toThrow(/multipart/);
  const begin = signed.parse(await large.command("large-owner", input));
  const reservation = await db.entry.findUniqueOrThrow({
    where: { id: begin.id },
  });
  expect(reservation.size).toBe(5_000_000_001n);
  expect(reservation.expiresAt?.getTime()).toBeGreaterThan(
    Date.now() + 23 * 60 * 60 * 1000,
  );
  const part = z.object({ url: z.url(), expiresIn: z.number() }).parse(
    await large.command("large-owner", {
      action: "part",
      id: begin.id,
      partNumber: 1,
    }),
  );
  expect(part.expiresIn).toBeLessThanOrEqual(300);
  await expect(
    large.command("other", { action: "part", id: begin.id, partNumber: 1 }),
  ).rejects.toThrow(/not found/i);
  await expect(
    large.command("large-owner", {
      action: "part",
      id: begin.id,
      partNumber: 955,
    }),
  ).rejects.toThrow(/reserved size/i);
  await expect(large.command("large-owner", input)).rejects.toThrow(/quota/i);
  await large.command("large-owner", { action: "trash", id: begin.id });
  await large.command("large-owner", { action: "delete", id: begin.id });
}, 120_000);

it("rejects invalid bytes and never previews active content", async () => {
  const bytes = Buffer.from("<svg onload=alert(1)></svg>");
  const begin = signed.parse(
    await command("a", {
      action: "upload",
      name: "active.svg",
      parentId: null,
      size: bytes.length,
      checksum: digest(Buffer.from("wrong")),
      contentType: "image/svg+xml",
      multipart: false,
    }),
  );
  if (begin.url === null) throw new Error("upload URL missing");
  expect(
    (
      await fetch(begin.url, {
        method: "PUT",
        headers: { "content-type": "image/svg+xml" },
        body: bytes,
      })
    ).ok,
  ).toBe(true);
  await expect(
    command("a", { action: "finish", id: begin.id }),
  ).rejects.toThrow(/checksum mismatch/);
  await expect(
    command("a", { action: "finish", id: begin.id }),
  ).rejects.toThrow(/not pending/);
  await command("a", { action: "trash", id: begin.id });
  await command("a", { action: "delete", id: begin.id });
  const safe = signed.parse(
    await command("a", {
      action: "upload",
      name: "active.svg",
      parentId: null,
      size: bytes.length,
      checksum: digest(bytes),
      contentType: "image/svg+xml",
      multipart: false,
    }),
  );
  if (safe.url === null) throw new Error("upload URL missing");
  expect(
    (
      await fetch(safe.url, {
        method: "PUT",
        headers: { "content-type": "image/svg+xml" },
        body: bytes,
      })
    ).ok,
  ).toBe(true);
  await command("a", { action: "finish", id: safe.id });
  expect(
    (
      await app.inject({
        method: "GET",
        url: `/v1/preview/${safe.id}`,
        headers: { cookie: "user=a" },
      })
    ).statusCode,
  ).toBe(415);
  // Any readable file can be shown as text, never as active content.
  const text = await app.inject({
    method: "GET",
    url: `/v1/preview/${safe.id}?text`,
    headers: { cookie: "user=a" },
  });
  expect(text.statusCode).toBe(200);
  expect(text.headers["content-type"]).toBe("text/plain; charset=utf-8");
  expect(text.headers["content-security-policy"]).toContain("sandbox");
  expect(text.rawPayload.equals(bytes)).toBe(true);
  expect(
    (
      await app.inject({
        method: "GET",
        url: `/v1/preview/${safe.id}?text`,
        headers: { cookie: "user=b" },
      })
    ).statusCode,
  ).toBe(404);
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/v1/command",
        payload: { action: "shared" },
      })
    ).statusCode,
  ).toBe(401);
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/v1/command",
        headers: { cookie: "user=a", "sec-fetch-site": "cross-site" },
        payload: { action: "shared" },
      })
    ).statusCode,
  ).toBe(403);
  const authenticated = await app.inject({
    method: "POST",
    url: "/v1/command",
    headers: { cookie: "user=a" },
    payload: { action: "list", parentId: null, trash: false },
  });
  expect(authenticated.statusCode).toBe(200);
}, 120_000);

it("serializes concurrent quota reservations", async () => {
  const input: DriveCommand = {
    action: "upload",
    name: "reservation.bin",
    parentId: null,
    size: 4_000_000,
    checksum: digest(Buffer.alloc(0)),
    contentType: "application/octet-stream",
    multipart: false,
  };
  const attempts = await Promise.allSettled([
    command("quota-user", input),
    command("quota-user", input),
  ]);
  const created = attempts.filter((attempt) => attempt.status === "fulfilled");
  expect(created).toHaveLength(1);
  const rejected = attempts.filter((attempt) => attempt.status === "rejected");
  expect(rejected).toHaveLength(1);
  expect(z.unknown().parse(rejected[0]?.reason)).toMatchObject({
    message: "Quota exceeded",
  });
  const entry = created[0];
  if (entry === undefined) throw new Error("reservation missing");
  const reservation = resultId.parse(entry.value);
  await command("quota-user", { action: "trash", id: reservation.id });
  await command("quota-user", { action: "delete", id: reservation.id });
}, 120_000);

it("uses the owner's shared quota under the reservation lock and fails closed", async () => {
  const calls: string[] = [];
  let available = true;
  const metered = createDrive(
    db,
    storage,
    async (owner) => {
      await Promise.resolve();
      calls.push(owner);
      if (!available) throw new Error("offline");
      return {
        quotaBytes: 7_000_000,
        mailBytes: 1_000_000,
        uploadsAllowed: true,
      };
    },
    undefined,
    sharing,
  );
  const folder = resultId.parse(
    await metered.command("meter-owner", {
      action: "folder",
      name: "shared",
      parentId: null,
    }),
  );
  await metered.command("meter-owner", {
    action: "share",
    id: folder.id,
    address: "writer@example.test",
    access: "write",
  });
  const input: DriveCommand = {
    action: "upload",
    name: "reservation.bin",
    parentId: folder.id,
    size: 4_000_000,
    checksum: digest(Buffer.alloc(0)),
    contentType: "application/octet-stream",
    multipart: false,
  };
  const attempts = await Promise.allSettled([
    metered.command("meter-writer", input),
    metered.command("meter-writer", input),
  ]);
  expect(
    attempts.filter((result) => result.status === "fulfilled"),
  ).toHaveLength(1);
  expect(
    attempts.filter((result) => result.status === "rejected"),
  ).toHaveLength(1);
  expect(calls).toEqual(["meter-owner", "meter-owner"]);
  expect(await metered.usage("meter-owner")).toBe(4_000_000);
  available = false;
  await expect(
    metered.command("meter-writer", { ...input, size: 1 }),
  ).rejects.toMatchObject({
    status: 503,
  });
  const fulfilled = attempts.find((result) => result.status === "fulfilled");
  if (fulfilled?.status !== "fulfilled") throw new Error("reservation missing");
  const id = resultId.parse(fulfilled.value).id;
  await metered.command("meter-owner", { action: "trash", id });
  expect(await metered.usage("meter-owner")).toBe(4_000_000);
  await metered.command("meter-owner", { action: "delete", id });
}, 120_000);

it("protects internal usage with the configured bearer token", async () => {
  const token = "x".repeat(32);
  const internal = buildServer(
    drive,
    storage,
    sessions,
    undefined,
    undefined,
    token,
  );
  try {
    expect(
      (await internal.inject("/internal/usage/meter-owner")).statusCode,
    ).toBe(401);
    expect(
      (
        await internal.inject({
          url: "/internal/usage/meter-owner",
          headers: { authorization: `Bearer ${"y".repeat(32)}` },
        })
      ).statusCode,
    ).toBe(401);
    const response = await internal.inject({
      url: "/internal/usage/meter-owner",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ driveBytes: 0 });
  } finally {
    await internal.close();
  }
});

it("refreshes mail quota after finish and delete without blocking on failure", async () => {
  const calls: string[] = [];
  const service = createDrive(db, storage, null, (owner) => {
    calls.push(owner);
    if (calls.length === 1) throw new Error("synchronous failure");
    return Promise.reject(new Error("unavailable"));
  });
  const bytes = Buffer.from("quota refresh fixture");
  const upload = signed.parse(
    await service.command("refresh-owner", {
      action: "upload",
      name: "fixture.txt",
      parentId: null,
      size: bytes.length,
      checksum: digest(bytes),
      contentType: "text/plain",
      multipart: false,
    }),
  );
  if (upload.url === null) throw new Error("upload URL missing");
  expect(
    (
      await fetch(upload.url, {
        method: "PUT",
        headers: { "content-type": "text/plain" },
        body: bytes,
      })
    ).ok,
  ).toBe(true);
  await service.command("refresh-owner", { action: "finish", id: upload.id });
  await service.command("refresh-owner", { action: "trash", id: upload.id });
  await service.command("refresh-owner", { action: "delete", id: upload.id });
  expect(calls).toEqual(["refresh-owner", "refresh-owner", "refresh-owner"]);
}, 120_000);

it("reports storage drift and only deletes old, unreferenced staging objects on request", async () => {
  const client = new S3Client({
    endpoint: s3Endpoint,
    region: "us-east-1",
    credentials: { accessKeyId: "test", secretAccessKey: "test" },
    forcePathStyle: true,
  });
  const prefix = `reconcile-${randomUUID()}/`;
  const bucket = "opensuite-drive";
  const missingId = randomUUID();
  const mismatchId = randomUUID();
  const orphanId = randomUUID();
  const liveId = randomUUID();
  const orphanKey = `${prefix}pending/${orphanId}`;
  const liveKey = `${prefix}pending/${liveId}`;
  const readyStagingKey = `${prefix}pending/${mismatchId}`;
  const multipartKey = `${prefix}pending/${randomUUID()}`;
  const finalOrphan = `${prefix}objects/${randomUUID()}`;
  const mismatchKey = `${prefix}objects/${mismatchId}`;
  const missingKey = `${prefix}objects/${missingId}`;
  try {
    await db.entry.createMany({
      data: [
        {
          id: missingId,
          ownerId: "reconcile",
          name: "missing",
          kind: "file",
          state: "ready",
          size: 10n,
          objectKey: missingKey,
        },
        {
          id: mismatchId,
          ownerId: "reconcile",
          name: "mismatch",
          kind: "file",
          state: "ready",
          size: 10n,
          objectKey: mismatchKey,
        },
        {
          id: liveId,
          ownerId: "reconcile",
          name: "pending",
          kind: "file",
          state: "pending",
          size: 5n,
        },
      ],
    });
    await Promise.all(
      [orphanKey, liveKey, readyStagingKey, finalOrphan, mismatchKey].map(
        (Key) =>
          client.send(
            new PutObjectCommand({ Bucket: bucket, Key, Body: "abc" }),
          ),
      ),
    );
    const multipart = await client.send(
      new CreateMultipartUploadCommand({ Bucket: bucket, Key: multipartKey }),
    );
    if (!multipart.UploadId) throw new Error("multipart fixture unavailable");
    const findings: ReconciliationFinding[] = [];
    const reconcile = (deleteStaging: boolean) =>
      reconcileObjects(
        db,
        client,
        {
          bucket,
          prefix,
          deleteStaging,
          now: new Date(Date.now() + 8 * 86_400_000),
        },
        (finding) => findings.push(finding),
      );
    await reconcile(false);
    expect(findings).toEqual(
      expect.arrayContaining([
        { kind: "missing", key: missingKey, entryId: missingId },
        {
          kind: "size_mismatch",
          key: mismatchKey,
          entryId: mismatchId,
          expected: "10",
          actual: 3,
        },
        { kind: "orphan", key: orphanKey },
        { kind: "orphan", key: readyStagingKey },
        { kind: "orphan", key: finalOrphan },
      ]),
    );
    expect(findings).not.toContainEqual({ kind: "orphan", key: liveKey });
    expect(findings).toContainEqual(
      expect.objectContaining({
        kind: "multipart",
        key: multipartKey,
        uploadId: multipart.UploadId,
      }),
    );
    await client.send(
      new AbortMultipartUploadCommand({
        Bucket: bucket,
        Key: multipartKey,
        UploadId: multipart.UploadId,
      }),
    );
    await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: orphanKey }),
    );
    // Never retry unconditionally if an S3 substitute lacks this feature.
    const failure: unknown = await reconcile(true).then(
      () => null,
      (error: unknown) => error,
    );
    const failureName =
      failure === null
        ? null
        : z.object({ name: z.string() }).parse(failure).name;
    expect([null, "NotImplemented"]).toContain(failureName);
    const deleted = failure === null;
    expect(
      findings.some(
        (finding) =>
          finding.kind === "deleted_staging" && finding.key === orphanKey,
      ),
    ).toBe(deleted);
    const exists = await client
      .send(new HeadObjectCommand({ Bucket: bucket, Key: orphanKey }))
      .then(
        () => true,
        () => false,
      );
    expect(exists).toBe(!deleted);
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: liveKey }));
    await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: finalOrphan }),
    );
  } finally {
    await db.entry.deleteMany({
      where: { id: { in: [missingId, mismatchId, liveId] } },
    });
    client.destroy();
  }
}, 120_000);

it("allows a write share to create a file in the owner's folder", async () => {
  const folder = resultId.parse(
    await command("a", {
      action: "folder",
      name: "collaboration",
      parentId: null,
    }),
  );
  await command("a", {
    action: "share",
    id: folder.id,
    address: "bob@example.test",
    access: "write",
  });
  const bytes = Buffer.from("shared file");
  const upload = signed.parse(
    await command("b", {
      action: "upload",
      name: "shared.txt",
      parentId: folder.id,
      size: bytes.length,
      checksum: digest(bytes),
      contentType: "text/plain",
      multipart: false,
    }),
  );
  if (upload.url === null) throw new Error("upload URL missing");
  expect(
    (
      await fetch(upload.url, {
        method: "PUT",
        headers: { "content-type": "text/plain" },
        body: bytes,
      })
    ).ok,
  ).toBe(true);
  await command("b", { action: "finish", id: upload.id });
  await expect(
    command("b", { action: "move", id: upload.id, parentId: null }),
  ).rejects.toThrow(/Entry not found/);
  const destination = resultId.parse(
    await command("a", {
      action: "folder",
      name: "destination",
      parentId: null,
    }),
  );
  await command("a", {
    action: "share",
    id: destination.id,
    address: "bob@example.test",
    access: "write",
  });
  await command("b", {
    action: "move",
    id: upload.id,
    parentId: destination.id,
  });
  await command("b", { action: "move", id: upload.id, parentId: folder.id });
  await command("a", { action: "trash", id: destination.id });
  await command("a", { action: "delete", id: destination.id });
  const listing = z
    .object({ entries: z.array(resultId) })
    .parse(
      await command("b", { action: "list", parentId: folder.id, trash: false }),
    );
  expect(listing.entries.map((entry) => entry.id)).toContain(upload.id);
  await command("a", { action: "download", id: upload.id });
  await command("a", { action: "trash", id: upload.id });
  await command("a", { action: "delete", id: upload.id });
  await command("a", { action: "trash", id: folder.id });
  await command("a", { action: "delete", id: folder.id });
}, 120_000);

const readyFile = async (user: string, name: string) => {
  const bytes = Buffer.from(name);
  const begin = signed.parse(
    await command(user, {
      action: "upload",
      name,
      parentId: null,
      size: bytes.length,
      checksum: digest(bytes),
      contentType: "text/plain",
      multipart: false,
    }),
  );
  if (begin.url === null) throw new Error("upload URL missing");
  expect(
    (
      await fetch(begin.url, {
        method: "PUT",
        headers: { "content-type": "text/plain" },
        body: bytes,
      })
    ).ok,
  ).toBe(true);
  await command(user, { action: "finish", id: begin.id });
  return begin.id;
};
const publicStatus = async (token: string) =>
  (await app.inject({ method: "GET", url: `/v1/public/${token}` })).statusCode;
const inAMinute = () => new Date(Date.now() + 60_000).toISOString();

it("shares by address and lists and revokes shares and links by ID", async () => {
  const id = await readyFile("a", "plan.txt");
  await expect(
    command("a", {
      action: "share",
      id,
      address: "nobody@example.test",
      access: "read",
    }),
  ).rejects.toMatchObject({ code: "RECIPIENT_NOT_FOUND", status: 404 });
  await expect(
    command("a", {
      action: "share",
      id,
      address: "alice@example.test",
      access: "read",
    }),
  ).rejects.toMatchObject({ status: 400 });
  const refused = await app.inject({
    method: "POST",
    url: "/v1/command",
    headers: { cookie: "user=a" },
    payload: {
      action: "share",
      id,
      address: "nobody@example.test",
      access: "read",
    },
  });
  expect(refused.statusCode).toBe(404);
  expect(refused.json()).toMatchObject({ code: "RECIPIENT_NOT_FOUND" });
  await Promise.all(
    ["carol@example.test", "bob@example.test"].map((address) =>
      command("a", { action: "share", id, address, access: "read" }),
    ),
  );
  // Sharing again with the same account changes its access.
  await command("a", {
    action: "share",
    id,
    address: "bob@example.test",
    access: "write",
  });
  const link = z
    .object({ id: z.string(), token: z.string() })
    .parse(await command("a", { action: "link", id, expiresAt: inAMinute() }));
  const listed = sharesOf(await command("a", { action: "shares", id }));
  expect(listed.shares.map((share) => [share.address, share.access])).toEqual([
    ["bob@example.test", "write"],
    ["carol@example.test", "read"],
  ]);
  expect(listed.links.map((item) => [item.id, item.token])).toEqual([
    [link.id, link.token],
  ]);
  const [bob, carol] = listed.shares;
  if (bob === undefined || carol === undefined) throw new Error("no shares");

  // Recipients and strangers get the same answer as for a missing item, and
  // their attempts never look an address up.
  const resolved = directoryState.resolved.length;
  await Promise.all(
    ["b", "c", "z"].flatMap((user) =>
      [
        command(user, { action: "shares", id }),
        command(user, {
          action: "share",
          id,
          address: "carol@example.test",
          access: "write",
        }),
        command(user, { action: "unshare", id, shareId: bob.id }),
        command(user, { action: "unlink", id, linkId: link.id }),
      ].map((attempt) => expect(attempt).rejects.toThrow(/Entry not found/)),
    ),
  );
  expect(directoryState.resolved).toHaveLength(resolved);
  await command("b", { action: "rename", id, name: "plan.txt" });

  // A share or link ID only acts on the item it belongs to.
  const other = await readyFile("c", "carol.txt");
  await command("c", {
    action: "share",
    id: other,
    address: "bob@example.test",
    access: "read",
  });
  const otherLink = z
    .object({ id: z.string(), token: z.string() })
    .parse(
      await command("c", { action: "link", id: other, expiresAt: inAMinute() }),
    );
  const [carolsShare] = sharesOf(
    await command("c", { action: "shares", id: other }),
  ).shares;
  if (carolsShare === undefined) throw new Error("no share");
  await command("a", { action: "unshare", id, shareId: carolsShare.id });
  await command("a", { action: "unlink", id, linkId: otherLink.id });
  await command("b", { action: "download", id: other });
  expect(await publicStatus(otherLink.token)).toBe(200);

  await command("a", { action: "unshare", id, shareId: bob.id });
  await expect(command("b", { action: "download", id })).rejects.toThrow(
    /Entry not found/,
  );
  await command("c", { action: "download", id });
  await command("a", { action: "unlink", id, linkId: link.id });
  expect(await publicStatus(link.token)).toBe(404);
  expect(sharesOf(await command("a", { action: "shares", id }))).toEqual({
    shares: [{ id: carol.id, address: "carol@example.test", access: "read" }],
    links: [],
  });

  // Links issued without the key, or under another one, keep working and can
  // be revoked, but cannot be shown again. Expired links are not listed.
  const keyless = createDrive(db, storage, 7_000_000);
  const older = z.object({ id: z.string(), token: z.string() }).parse(
    await keyless.command("a", {
      action: "link",
      id,
      expiresAt: inAMinute(),
    }),
  );
  const expired = z
    .object({ id: z.string() })
    .parse(await command("a", { action: "link", id, expiresAt: inAMinute() }));
  await db.publicLink.update({
    where: { id: expired.id },
    data: { expiresAt: new Date(0) },
  });
  expect(
    sharesOf(await command("a", { action: "shares", id })).links.map((item) => [
      item.id,
      item.token,
    ]),
  ).toEqual([[older.id, null]]);
  expect(await publicStatus(older.token)).toBe(200);
  await command("a", { action: "unlink", id, linkId: older.id });
  expect(await publicStatus(older.token)).toBe(404);

  // An account that no longer resolves stays listed and revocable.
  accounts.delete("c");
  try {
    expect(
      sharesOf(await command("a", { action: "shares", id })).shares,
    ).toEqual([{ id: carol.id, address: null, access: "read" }]);
  } finally {
    accounts.set("c", "carol@example.test");
  }

  // Directory failures are errors, never "no account" or an empty list.
  directoryState.down = true;
  try {
    await expect(
      command("a", {
        action: "share",
        id,
        address: "bob@example.test",
        access: "read",
      }),
    ).rejects.toMatchObject({ status: 503 });
    await expect(command("a", { action: "shares", id })).rejects.toMatchObject({
      status: 503,
    });
  } finally {
    directoryState.down = false;
  }
  await expect(
    keyless.command("a", {
      action: "share",
      id,
      address: "bob@example.test",
      access: "read",
    }),
  ).rejects.toMatchObject({ status: 503 });
  await command("a", { action: "unshare", id, shareId: carol.id });
  await expect(command("c", { action: "download", id })).rejects.toThrow(
    /Entry not found/,
  );
  await Promise.all(
    [
      ["a", id],
      ["c", other],
    ].map(async ([user = "", item = ""]) => {
      await command(user, { action: "trash", id: item });
      await command(user, { action: "delete", id: item });
    }),
  );
}, 120_000);

it("bounds address lookups per user", async () => {
  const limited = createDrive(db, storage, 7_000_000, undefined, sharing);
  const id = await readyFile("a", "limited.txt");
  const attempt = () =>
    limited.command("a", {
      action: "share",
      id,
      address: "nobody@example.test",
      access: "read",
    });
  await Promise.all(
    Array.from({ length: 60 }, () =>
      expect(attempt()).rejects.toMatchObject({ code: "RECIPIENT_NOT_FOUND" }),
    ),
  );
  await expect(attempt()).rejects.toMatchObject({ status: 429 });
  const before = directoryState.resolved.length;
  await expect(
    limited.command("a", {
      action: "share",
      id,
      address: "bob@example.test",
      access: "read",
    }),
  ).rejects.toMatchObject({ status: 429 });
  expect(directoryState.resolved).toHaveLength(before);
  await limited.command("a", { action: "trash", id });
  await limited.command("a", { action: "delete", id });
}, 120_000);

it("isolates the Drive role from the main database", async () => {
  const rows = z
    .array(
      z.object({
        drive_owner: z.boolean(),
        main_connect: z.boolean(),
        superuser: z.boolean(),
      }),
    )
    .parse(
      await db.$queryRaw`SELECT pg_get_userbyid(d.datdba) = current_user AS drive_owner,
      has_database_privilege(current_user, 'opensuite', 'CONNECT') AS main_connect,
      (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS superuser
      FROM pg_database d WHERE d.datname = current_database()`,
    );
  expect(rows).toEqual([
    { drive_owner: true, main_connect: false, superuser: false },
  ]);
}, 120_000);

it("expires reservations, rejects further work and sweeps multipart uploads", async () => {
  const input: DriveCommand = {
    action: "upload",
    name: "pending",
    parentId: null,
    size: 6_000_000,
    checksum: digest(Buffer.alloc(0)),
    contentType: "application/octet-stream",
    multipart: true,
  };
  const old = signed.parse(await command("expiry-user", input));
  const pending = await db.entry.findUniqueOrThrow({ where: { id: old.id } });
  if (pending.uploadId === null) throw new Error("multipart upload missing");
  await db.entry.update({
    where: { id: old.id },
    data: { expiresAt: new Date(0) },
  });
  await expect(
    command("expiry-user", { action: "part", id: old.id, partNumber: 1 }),
  ).rejects.toThrow(/expired/);
  await expect(
    command("expiry-user", { action: "finish", id: old.id, parts: [] }),
  ).rejects.toThrow(/expired/);
  const replacement = signed.parse(await command("expiry-user", input));
  await drive.sweepExpired();
  expect(await db.entry.findUnique({ where: { id: old.id } })).toBeNull();
  await expect(
    storage.complete(old.id, pending.uploadId, [
      { partNumber: 1, etag: '"none"' },
    ]),
  ).rejects.toThrow(/./);
  await command("expiry-user", { action: "trash", id: replacement.id });
  await command("expiry-user", { action: "delete", id: replacement.id });
}, 120_000);

it("keeps staging after a failed commit, retries, and removes copied objects on delete", async () => {
  const bytes = Buffer.from("retryable");
  const begin = signed.parse(
    await command("retry-user", {
      action: "upload",
      name: "retry",
      parentId: null,
      size: bytes.length,
      checksum: digest(bytes),
      contentType: "text/plain",
      multipart: false,
    }),
  );
  if (begin.url === null) throw new Error("upload URL missing");
  expect(
    (
      await fetch(begin.url, {
        method: "PUT",
        headers: { "content-type": "text/plain" },
        body: bytes,
      })
    ).ok,
  ).toBe(true);
  const update = vi
    .spyOn(db.entry, "update")
    .mockRejectedValueOnce(new Error("database unavailable"));
  try {
    await expect(
      command("retry-user", { action: "finish", id: begin.id }),
    ).rejects.toThrow(/database unavailable/);
  } finally {
    update.mockRestore();
  }
  expect(
    (await db.entry.findUniqueOrThrow({ where: { id: begin.id } })).state,
  ).toBe("pending");
  await storage.get(storage.key(begin.id, true));
  await storage.get(storage.key(begin.id, false));
  await command("retry-user", { action: "trash", id: begin.id });
  await command("retry-user", { action: "delete", id: begin.id });
  await expect(storage.get(storage.key(begin.id, false))).rejects.toMatchObject(
    { name: "NoSuchKey" },
  );
}, 120_000);

it("returns 404 when preview and public objects are missing", async () => {
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const begin = signed.parse(
    await command("missing-user", {
      action: "upload",
      name: "lost.png",
      parentId: null,
      size: bytes.length,
      checksum: digest(bytes),
      contentType: "image/png",
      multipart: false,
    }),
  );
  if (begin.url === null) throw new Error("upload URL missing");
  expect(
    (
      await fetch(begin.url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: bytes,
      })
    ).ok,
  ).toBe(true);
  await command("missing-user", { action: "finish", id: begin.id });
  const link = z.object({ token: z.string() }).parse(
    await command("missing-user", {
      action: "link",
      id: begin.id,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }),
  );
  await storage.remove(begin.id, storage.key(begin.id, false), null);
  const missingSession: SessionVerifier = {
    verify: () => okAsync("missing-user"),
  };
  const server = buildServer(drive, storage, missingSession);
  try {
    expect(
      (await server.inject({ method: "GET", url: `/v1/preview/${begin.id}` }))
        .statusCode,
    ).toBe(404);
    expect(
      (await server.inject({ method: "GET", url: `/v1/public/${link.token}` }))
        .statusCode,
    ).toBe(404);
  } finally {
    await server.close();
  }
  await command("missing-user", { action: "trash", id: begin.id });
  await command("missing-user", { action: "delete", id: begin.id });
}, 120_000);

it("serializes creating children against trash and restricts orphaning", async () => {
  const folder = resultId.parse(
    await command("race-user", {
      action: "folder",
      name: "race",
      parentId: null,
    }),
  );
  const results = await Promise.allSettled([
    command("race-user", { action: "trash", id: folder.id }),
    command("race-user", {
      action: "folder",
      name: "child",
      parentId: folder.id,
    }),
  ]);
  // Either the child lands before the folder is trashed, and goes with it, or
  // it is refused because the folder is already in the trash.
  expect(results[0].status).toBe("fulfilled");
  const children = await db.entry.findMany({ where: { parentId: folder.id } });
  const parent = await db.entry.findUniqueOrThrow({ where: { id: folder.id } });
  expect(parent.trashedAt).not.toBeNull();
  expect(children.every((child) => child.trashedAt !== null)).toBe(true);
  await command("race-user", { action: "delete", id: folder.id });
  expect(await db.entry.count({ where: { ownerId: "race-user" } })).toBe(0);
}, 120_000);

it("trashes, restores and deletes a whole folder tree", async () => {
  const user = "tree-user";
  const names = async (parentId: string | null, trash: boolean) =>
    z
      .object({ entries: z.array(z.object({ name: z.string() })) })
      .parse(await command(user, { action: "list", parentId, trash }))
      .entries.map((entry) => entry.name)
      .toSorted();
  const folder = resultId.parse(
    await command(user, { action: "folder", name: "photos", parentId: null }),
  );
  const year = resultId.parse(
    await command(user, {
      action: "folder",
      name: "2026",
      parentId: folder.id,
    }),
  );
  const early = resultId.parse(
    await command(user, { action: "folder", name: "old", parentId: folder.id }),
  );
  const bytes = Buffer.from("tree file");
  const begin = signed.parse(
    await command(user, {
      action: "upload",
      name: "a.txt",
      parentId: year.id,
      size: bytes.length,
      contentType: "text/plain",
      multipart: false,
    }),
  );
  if (begin.url === null) throw new Error("upload URL missing");
  await fetch(begin.url, {
    method: "PUT",
    headers: { "content-type": "text/plain" },
    body: bytes,
  });
  await command(user, {
    action: "finish",
    id: begin.id,
    checksum: digest(bytes),
  });
  await command(user, { action: "trash", id: early.id });
  expect(await names(null, true)).toEqual(["old"]);
  await command(user, { action: "trash", id: folder.id });
  expect(await names(null, true)).toEqual(["old", "photos"]);
  expect(await names(folder.id, true)).toEqual(["2026", "old"]);
  await expect(
    command(user, { action: "list", parentId: year.id, trash: false }),
  ).rejects.toThrow(/Entry not found/);
  await expect(
    command(user, { action: "download", id: begin.id }),
  ).rejects.toThrow(/Entry not found/);
  // Restoring the folder brings back its batch, not the item trashed earlier.
  await command(user, { action: "restore", id: folder.id });
  expect(await names(year.id, false)).toEqual(["a.txt"]);
  expect(await names(folder.id, false)).toEqual(["2026"]);
  expect(await names(null, true)).toEqual(["old"]);
  await command(user, { action: "restore", id: early.id });
  expect(await names(folder.id, false)).toEqual(["2026", "old"]);
  // An item restored from a trashed folder comes back to the root.
  await command(user, { action: "trash", id: folder.id });
  await command(user, { action: "restore", id: year.id });
  expect(await names(null, false)).toEqual(["2026"]);
  expect(await names(year.id, false)).toEqual(["a.txt"]);
  await command(user, { action: "trash", id: year.id });
  await command(user, { action: "delete", id: folder.id });
  await command(user, { action: "delete", id: year.id });
  expect(await db.entry.count({ where: { ownerId: user } })).toBe(0);
  await expect(storage.get(storage.key(begin.id, false))).rejects.toMatchObject(
    { name: "NoSuchKey" },
  );
}, 120_000);

it("limits repeated finish attempts per user", async () => {
  await Array.from({ length: 1200 }).reduce<Promise<void>>(async (previous) => {
    await previous;
    await expect(
      command("limited-user", { action: "finish", id: "missing" }),
    ).rejects.toThrow(/Entry not found/);
  }, Promise.resolve());
  await expect(
    command("limited-user", { action: "finish", id: "missing" }),
  ).rejects.toThrow(/Too many/);
}, 120_000);

it("restricts database deletion of a folder with children", async () => {
  const folder = resultId.parse(
    await command("fk-user", {
      action: "folder",
      name: "folder",
      parentId: null,
    }),
  );
  const child = resultId.parse(
    await command("fk-user", {
      action: "folder",
      name: "child",
      parentId: folder.id,
    }),
  );
  await expect(db.entry.delete({ where: { id: folder.id } })).rejects.toThrow(
    /foreign key/i,
  );
  await command("fk-user", { action: "trash", id: folder.id });
  await command("fk-user", { action: "delete", id: folder.id });
  await expect(
    db.entry.findUnique({ where: { id: child.id } }),
  ).resolves.toBeNull();
}, 120_000);

it("streams owned folders as a ZIP and validates every selected item and limit", async () => {
  const owner = "zip-owner";
  const rootId = randomUUID();
  const subId = randomUUID();
  const emptyId = randomUUID();
  const fileId = randomUUID();
  const foreignId = randomUUID();
  const trashedId = randomUUID();
  const bytes = Buffer.from("ZIP integration test contents");
  const key = storage.key(fileId, false);
  const s3 = new S3Client({
    endpoint: s3Endpoint,
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: "test", secretAccessKey: "test" },
  });
  try {
    await s3.send(
      new PutObjectCommand({
        Bucket: "opensuite-drive",
        Key: key,
        Body: bytes,
      }),
    );
    await db.entry.createMany({
      data: [
        {
          id: rootId,
          ownerId: owner,
          name: "root",
          kind: "folder",
          state: "ready",
        },
        {
          id: foreignId,
          ownerId: "someone-else",
          name: "foreign",
          kind: "folder",
          state: "ready",
        },
        {
          id: trashedId,
          ownerId: owner,
          name: "trash",
          kind: "folder",
          state: "ready",
          trashedAt: new Date(),
        },
      ],
    });
    await db.entry.createMany({
      data: [
        {
          id: subId,
          ownerId: owner,
          parentId: rootId,
          name: "nested",
          kind: "folder",
          state: "ready",
        },
        {
          id: emptyId,
          ownerId: owner,
          parentId: rootId,
          name: "empty",
          kind: "folder",
          state: "ready",
        },
      ],
    });
    await db.entry.create({
      data: {
        id: fileId,
        ownerId: owner,
        parentId: subId,
        name: "data.txt",
        kind: "file",
        state: "ready",
        size: bytes.length,
        objectKey: key,
      },
    });
    const zipSessions: SessionVerifier = { verify: () => okAsync(owner) };
    const zipApp = buildServer(
      drive,
      storage,
      zipSessions,
      undefined,
      undefined,
      undefined,
      { maxEntries: 4, maxBytes: bytes.length },
    );
    try {
      expect(
        (await app.inject({ method: "GET", url: zipUrl([rootId]) })).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: "GET",
            url: zipUrl([rootId]),
            headers: { cookie: "user=a" },
          })
        ).statusCode,
      ).toBe(400);
      const response = await zipApp.inject({
        method: "GET",
        url: zipUrl([rootId]),
      });
      expect(response.statusCode).toBe(200);
      const script = `import sys, zipfile, io, json, hashlib
z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
print(json.dumps({n: hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()}))`;
      const { spawn } = await import("node:child_process");
      const extracted = await new Promise<string>((resolve, reject) => {
        const child = spawn("python3", ["-c", script]);
        let out = "";
        let errors = "";
        child.stdout.on("data", (chunk: Buffer) => {
          out += chunk.toString();
        });
        child.stderr.on("data", (chunk: Buffer) => {
          errors += chunk.toString();
        });
        child.on("error", reject);
        child.on("close", (code) =>
          code === 0 ? resolve(out) : reject(new Error(errors)),
        );
        child.stdin.end(response.rawPayload);
      });
      const contents = z
        .record(z.string(), z.string())
        .parse(JSON.parse(extracted));
      expect(contents["root/nested/data.txt"]).toBe(digest(bytes));
      expect(contents["root/empty/"]).toBe(digest(Buffer.alloc(0)));
      const rejectedResponses = await Promise.all(
        [foreignId, trashedId, randomUUID()].map((id) =>
          zipApp.inject({ method: "GET", url: zipUrl([rootId, id]) }),
        ),
      );
      for (const rejected of rejectedResponses) {
        expect(rejected.statusCode).toBe(400);
        expect(
          z.object({ message: z.string() }).parse(rejected.json()).message,
        ).toMatch(/missing, trashed, or not owned/);
      }
      const overCount = buildServer(
        drive,
        storage,
        zipSessions,
        undefined,
        undefined,
        undefined,
        { maxEntries: 3, maxBytes: bytes.length },
      );
      const overSize = buildServer(
        drive,
        storage,
        zipSessions,
        undefined,
        undefined,
        undefined,
        { maxEntries: 4, maxBytes: bytes.length - 1 },
      );
      try {
        expect(
          z
            .object({ message: z.string() })
            .parse(
              (
                await overCount.inject({ method: "GET", url: zipUrl([rootId]) })
              ).json(),
            ).message,
        ).toMatch(/entry limit/);
        expect(
          z
            .object({ message: z.string() })
            .parse(
              (
                await overSize.inject({ method: "GET", url: zipUrl([rootId]) })
              ).json(),
            ).message,
        ).toMatch(/size limit/);
      } finally {
        await overCount.close();
        await overSize.close();
      }
    } finally {
      await zipApp.close();
    }
  } finally {
    s3.destroy();
  }
});

it("does not open storage if the client disconnects during ZIP validation", async () => {
  let validationStarted: () => void = vi.fn<() => void>();
  const started = new Promise<void>((resolve) => {
    validationStarted = resolve;
  });
  let releaseValidation: () => void = vi.fn<() => void>();
  const validationGate = new Promise<void>((resolve) => {
    releaseValidation = resolve;
  });
  let disconnected: () => void = vi.fn<() => void>();
  const closed = new Promise<void>((resolve) => {
    disconnected = resolve;
  });
  const entry = {
    id: "cancel-file",
    ownerId: "a",
    parentId: null,
    name: "cancel",
    kind: "file",
    state: "ready",
    size: 1n,
    checksum: null,
    contentType: null,
    objectKey: "cancel-key",
    uploadId: null,
    expiresAt: null,
    trashedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const delayed = {
    ...drive,
    prepareZip: async () => {
      validationStarted();
      await validationGate;
      return [{ path: "cancel", entry }];
    },
  };
  const server = buildServer(delayed, storage, sessions);
  server.addHook("onRequest", (_request, reply, done) => {
    reply.raw.once("close", disconnected);
    done();
  });
  const get = vi.spyOn(storage, "get");
  const abort = new AbortController();
  try {
    const address = await server.listen({ port: 0, host: "127.0.0.1" });
    const request = fetch(`${address}${zipUrl([entry.id])}`, {
      headers: { cookie: "user=a" },
      signal: abort.signal,
    }).catch(() => undefined);
    await started;
    abort.abort();
    await request;
    await closed;
    releaseValidation();
    await server.close();
    expect(get).not.toHaveBeenCalled();
  } finally {
    releaseValidation();
    get.mockRestore();
    await server.close();
  }
});

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
it("authenticates personal API tokens for their enabled owner only", async () => {
  let clock = new Date("2026-11-22T12:00:00Z");
  const tokens = createApiTokens(db, directory, () => clock);
  const origin = "https://drive.example.test";
  const server = buildServer(
    drive,
    storage,
    sessions,
    undefined,
    [origin],
    undefined,
    undefined,
    tokens,
  );
  const Created = z.object({
    id: z.string(),
    name: z.string(),
    token: z.string(),
    expiresAt: z.string().nullable(),
  });
  const folder = (headers: Record<string, string>, name: string) =>
    server.inject({
      method: "POST",
      url: "/v1/command",
      headers: { "content-type": "application/json", ...headers },
      payload: { action: "folder", name, parentId: null },
    });
  try {
    // A web session creates a token; it is returned once and stored hashed.
    const response = await server.inject({
      method: "POST",
      url: "/v1/tokens",
      headers: { origin, cookie: "user=a", "content-type": "application/json" },
      payload: { name: "agent" },
    });
    expect(response.statusCode).toBe(200);
    const created = Created.parse(response.json());
    expect(created.token).toMatch(/^esd_[A-Za-z0-9_-]{43}$/);
    expect(created.expiresAt).toBeNull();
    const stored = await db.apiToken.findUniqueOrThrow({
      where: { id: created.id },
    });
    expect(stored.tokenHash).not.toContain(created.token);
    expect(stored.tokenHash).toBe(
      createHash("sha256").update(created.token).digest("hex"),
    );
    const listed = await server.inject({
      url: "/v1/tokens",
      headers: { cookie: "user=a" },
    });
    expect(listed.json()).toEqual({
      tokens: [
        {
          id: created.id,
          name: "agent",
          createdAt: clock.toISOString(),
          lastUsedAt: null,
          expiresAt: null,
        },
      ],
    });

    // The token acts for its owner without an Origin header.
    const made = await folder(bearer(created.token), "from-api");
    expect(made.statusCode).toBe(200);
    const entry = z
      .object({ id: z.string(), ownerId: z.string() })
      .parse(made.json());
    expect(entry.ownerId).toBe("a");
    expect(
      (
        await db.apiToken.findUniqueOrThrow({ where: { id: created.id } })
      ).lastUsedAt?.toISOString(),
    ).toBe(clock.toISOString());
    const preview = await server.inject({
      url: `/v1/preview/${entry.id}`,
      headers: bearer(created.token),
    });
    expect(preview.statusCode).toBe(404);

    // A token cannot manage tokens, nor be combined with a session.
    const managing = await Promise.all(
      [
        { method: "GET" as const, url: "/v1/tokens" },
        { method: "POST" as const, url: "/v1/tokens", payload: { name: "x" } },
        { method: "DELETE" as const, url: `/v1/tokens/${created.id}` },
      ].map((request) =>
        server.inject({
          ...request,
          headers: {
            ...bearer(created.token),
            ...(request.payload === undefined
              ? {}
              : { "content-type": "application/json" }),
          },
        }),
      ),
    );
    expect(managing.map((r) => r.statusCode)).toEqual([403, 403, 403]);
    expect(
      (
        await folder(
          { ...bearer(created.token), cookie: "user=a", origin },
          "x",
        )
      ).statusCode,
    ).toBe(400);
    const refusedTokens = await Promise.all(
      [
        "Bearer esd_" + "A".repeat(43),
        "Bearer nonsense",
        `Basic ${created.token}`,
        `Bearer ${created.token} extra`,
      ].map((authorization) => folder({ authorization }, "x")),
    );
    expect(refusedTokens.map((r) => r.statusCode)).toEqual([
      401, 401, 401, 401,
    ]);

    // The owner's account is checked on every use.
    directoryState.down = true;
    try {
      expect((await folder(bearer(created.token), "x")).statusCode).toBe(503);
    } finally {
      directoryState.down = false;
    }
    const carol = await tokens.issue("c", "carol", null);
    accounts.delete("c");
    try {
      expect((await folder(bearer(carol.token), "x")).statusCode).toBe(401);
    } finally {
      accounts.set("c", "carol@example.test");
    }
    expect((await folder(bearer(carol.token), "carol-api")).statusCode).toBe(
      200,
    );

    // Another user cannot revoke it; its owner can, and it stops at once.
    expect(
      (
        await server.inject({
          method: "DELETE",
          url: `/v1/tokens/${created.id}`,
          headers: { origin, cookie: "user=b" },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await server.inject({
          method: "DELETE",
          url: `/v1/tokens/${created.id}`,
          headers: { origin, cookie: "user=a" },
        })
      ).json(),
    ).toEqual({ revoked: true });
    expect((await folder(bearer(created.token), "x")).statusCode).toBe(401);
    expect(
      (
        await server.inject({
          url: "/v1/tokens",
          headers: { cookie: "user=a" },
        })
      ).json(),
    ).toEqual({ tokens: [] });

    // Expiry is enforced and must be in the future.
    await expect(
      tokens.issue("a", "past", new Date(clock.getTime() - 1)),
    ).rejects.toThrow("The expiry must be in the future");
    const brief = await tokens.issue(
      "a",
      "brief",
      new Date(clock.getTime() + 60_000),
    );
    expect((await folder(bearer(brief.token), "brief")).statusCode).toBe(200);
    clock = new Date(clock.getTime() + 60_000);
    expect((await folder(bearer(brief.token), "x")).statusCode).toBe(401);

    // Active tokens are bounded per user.
    await Promise.all(
      Array.from({ length: MAX_ACTIVE_TOKENS }, (_, index) =>
        tokens.issue("b", `t${index}`, null),
      ),
    );
    const refused = await server.inject({
      method: "POST",
      url: "/v1/tokens",
      headers: {
        origin,
        cookie: "user=b",
        "content-type": "application/json",
      },
      payload: { name: "one too many" },
    });
    expect(refused.statusCode).toBe(409);
  } finally {
    await server.close();
  }
});
