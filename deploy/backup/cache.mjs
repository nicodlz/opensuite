// Runs inside the Drive image, with only the current source credentials.
// The cache and stage must be on the same private, encrypted filesystem.
import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  link,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  GetObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";

const [kind, bucket, prefix, stage] = process.argv.slice(2);
if (
  !["mail", "drive"].includes(kind) ||
  !bucket ||
  prefix === undefined ||
  (prefix && !prefix.endsWith("/")) ||
  !/^opensuite-backup\.[A-Za-z0-9_-]+$/.test(stage ?? "")
) {
  throw new Error("invalid cache arguments");
}
const {
  OBJECT_ENDPOINT: endpoint,
  OBJECT_REGION: region,
  OBJECT_ACCESS_KEY_ID: accessKeyId,
  OBJECT_SECRET_ACCESS_KEY: secretAccessKey,
} = process.env;
if (!endpoint || !region || !accessKeyId || !secretAccessKey)
  throw new Error("missing source configuration");
const identity = createHash("sha256")
  .update(JSON.stringify([endpoint, region, bucket, prefix]))
  .digest("hex");
const client = new S3Client({
  endpoint,
  region,
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey },
});
const cache = `/scratch/opensuite-object-cache/data/${kind}`;
// The same filesystem mounted twice is still two mount points to link(2).
const target = `/scratch/${stage}/data/objects/${kind}`;
const manifestPath = `/stage/data/config/objects-${kind}.sha256`;
const indexPath = `/stage/data/config/objects-${kind}.index.json`;
const previousPath = `/stage/previous-${kind}.index.json`;
await mkdir(cache, { recursive: true, mode: 0o700 });
await mkdir(target, { recursive: true, mode: 0o700 });

function checkName(key) {
  if (typeof key !== "string" || !key.startsWith(prefix))
    throw new Error("source key outside prefix");
  const name = key.slice(prefix.length);
  if (
    !name ||
    /[\r\n\\]/.test(name) ||
    name.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new Error("source key cannot be safely staged");
  }
  return name;
}
function manifest(entries) {
  return entries.map((item) => `${item.sha256}  ${item.name}\n`).join("");
}
async function list() {
  const entries = [];
  const tokens = new Set();
  let continuation;
  do {
    const result = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: continuation,
      }),
    );
    if (typeof result.IsTruncated !== "boolean")
      throw new Error("source listing has no completion marker");
    if (
      result.KeyCount !== undefined &&
      result.KeyCount !== (result.Contents ?? []).length
    )
      throw new Error("source listing count is inconsistent");
    for (const object of result.Contents ?? []) {
      const name = checkName(object.Key);
      if (
        typeof object.ETag !== "string" ||
        !object.ETag ||
        !Number.isSafeInteger(object.Size) ||
        object.Size < 0
      ) {
        throw new Error("source object metadata is incomplete");
      }
      entries.push({ name, etag: object.ETag, size: object.Size });
    }
    if (result.IsTruncated) {
      continuation = result.NextContinuationToken;
      if (!continuation || tokens.has(continuation))
        throw new Error("source listing is incomplete");
      tokens.add(continuation);
    } else continuation = undefined;
  } while (continuation);
  entries.sort((a, b) =>
    Buffer.compare(Buffer.from(a.name), Buffer.from(b.name)),
  );
  for (let i = 1; i < entries.length; i++) {
    if (
      entries[i - 1].name === entries[i].name ||
      entries[i].name.startsWith(`${entries[i - 1].name}/`)
    ) {
      throw new Error("duplicate or conflicting source paths");
    }
  }
  return entries;
}
async function sha256(file) {
  const hash = createHash("sha256");
  try {
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest("hex");
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}
const prior = new Map();
try {
  const index = JSON.parse(await readFile(previousPath, "utf8"));
  if (
    index.version === 1 &&
    index.identity === identity &&
    Array.isArray(index.entries)
  ) {
    for (const item of index.entries) {
      if (
        typeof item.name !== "string" ||
        typeof item.etag !== "string" ||
        !Number.isSafeInteger(item.size) ||
        !/^[a-f0-9]{64}$/.test(item.sha256)
      )
        throw new Error("invalid verified index");
      checkName(`${prefix}${item.name}`);
      if (prior.has(item.name))
        throw new Error("duplicate verified index entry");
      prior.set(item.name, item);
    }
  }
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const before = await list();
const entries = [];
let sourceBytes = 0;
for (const item of before) {
  const previous = prior.get(item.name);
  const file = path.join(
    cache,
    createHash("sha256").update(item.name).digest("hex"),
  );
  let digest;
  if (previous && previous.etag === item.etag && previous.size === item.size) {
    digest = await sha256(file);
    if (digest !== previous.sha256) digest = undefined;
  }
  if (!digest) {
    const tmp = `${file}.${randomBytes(12).toString("hex")}.tmp`;
    let handle;
    try {
      const result = await client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: `${prefix}${item.name}`,
          IfMatch: item.etag,
        }),
      );
      if (
        !result.Body ||
        result.ETag !== item.etag ||
        result.ContentLength !== item.size
      )
        throw new Error("source object changed during read");
      handle = await open(tmp, "wx", 0o600);
      const sha = createHash("sha256");
      const md5 = createHash("md5");
      let bytes = 0;
      for await (const chunk of result.Body) {
        bytes += chunk.length;
        if (bytes > item.size)
          throw new Error("source object exceeds expected size");
        sha.update(chunk);
        md5.update(chunk);
        await handle.writeFile(chunk);
      }
      if (bytes !== item.size) throw new Error("source object is incomplete");
      digest = sha.digest("hex");
      const standardEtag = /^"([a-fA-F0-9]{32})"$/.exec(item.etag);
      if (standardEtag && md5.digest("hex") !== standardEtag[1].toLowerCase())
        throw new Error("source object checksum mismatch");
      if (
        previous &&
        previous.etag === item.etag &&
        previous.size === item.size &&
        digest !== previous.sha256
      )
        throw new Error("source object changed without a new ETag");
      // Multipart ETags are not whole-file checksums. Compare a second
      // conditional read on first capture or change, matching the original
      // streaming controller's independent source-read check.
      if (
        !standardEtag &&
        !(
          previous &&
          previous.etag === item.etag &&
          previous.size === item.size
        )
      ) {
        const confirm = await client.send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: `${prefix}${item.name}`,
            IfMatch: item.etag,
          }),
        );
        if (
          !confirm.Body ||
          confirm.ETag !== item.etag ||
          confirm.ContentLength !== item.size
        )
          throw new Error("source object changed during confirmation");
        const check = createHash("sha256");
        let confirmBytes = 0;
        for await (const chunk of confirm.Body) {
          confirmBytes += chunk.length;
          if (confirmBytes > item.size)
            throw new Error("source confirmation exceeds expected size");
          check.update(chunk);
        }
        if (confirmBytes !== item.size || check.digest("hex") !== digest)
          throw new Error("source object confirmation mismatch");
        sourceBytes += confirmBytes;
      }
      await handle.close();
      handle = undefined;
      await rename(tmp, file);
      sourceBytes += bytes;
    } finally {
      if (handle) await handle.close();
      await rm(tmp, { force: true });
    }
  }
  const staged = path.join(target, item.name);
  await mkdir(path.dirname(staged), { recursive: true, mode: 0o700 });
  await link(file, staged);
  entries.push({ ...item, sha256: digest });
}
if (JSON.stringify(before) !== JSON.stringify(await list()))
  throw new Error("source listing changed during capture");
const retained = new Set(
  entries.map((item) => createHash("sha256").update(item.name).digest("hex")),
);
for (const filename of await readdir(cache)) {
  if (!retained.has(filename))
    await rm(path.join(cache, filename), { force: true });
}
await writeFile(manifestPath, manifest(entries), { mode: 0o600 });
await writeFile(indexPath, JSON.stringify({ version: 1, identity, entries }), {
  mode: 0o600,
});
await writeFile(
  `/stage/previous-${kind}.sha256`,
  manifest([...prior.values()]),
  { mode: 0o600 },
);
console.error(
  JSON.stringify({
    component: "backup",
    event: "cache_capture",
    kind,
    sourceBytes,
    objects: entries.length,
  }),
);
