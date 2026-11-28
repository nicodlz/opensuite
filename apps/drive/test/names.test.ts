import { execFileSync } from "node:child_process";
import { DriveCommandSchema } from "@opensuite/contracts";
import { expect, it } from "vitest";

it("accepts valid Unicode names and rejects lone surrogates for every name operation", () => {
  for (const name of ["\ud800", "\udc00", "bad\ud800name"]) {
    expect(
      DriveCommandSchema.safeParse({ action: "folder", name, parentId: null })
        .success,
    ).toBe(false);
    expect(
      DriveCommandSchema.safeParse({ action: "rename", name, id: "1" }).success,
    ).toBe(false);
    expect(
      DriveCommandSchema.safeParse({
        action: "upload",
        name,
        parentId: null,
        size: 0,
        checksum: "0".repeat(64),
        contentType: "text/plain",
        multipart: false,
      }).success,
    ).toBe(false);
  }
  expect(
    DriveCommandSchema.safeParse({
      action: "folder",
      name: "\ud83d\ude80",
      parentId: null,
    }).success,
  ).toBe(true);
});

it("validates Drive names when the JavaScript engine lacks isWellFormed", () => {
  // An isolated process cannot alter Vitest's own string primitives.
  const moduleUrl = new URL(
    "../../../packages/contracts/src/drive.ts",
    import.meta.url,
  ).href;
  const script = String.raw`
    import assert from "node:assert/strict";
    import { DriveCommandSchema, DriveEntrySchema } from ${JSON.stringify(moduleUrl)};
    delete String.prototype.isWellFormed;
    for (const name of ["Documents", "École", "photo 🚀"]) {
      assert.equal(DriveCommandSchema.safeParse({ action: "folder", name, parentId: null }).success, true);
      assert.equal(DriveEntrySchema.safeParse({
          id: "file",
          ownerId: "owner",
          parentId: null,
          name,
          kind: "file",
          state: "ready",
          size: 0,
          contentType: "text/plain",
          trashedAt: null,
          createdAt: "2026-11-08T00:00:00Z",
      }).success, true);
    }
    for (const name of ["bad\ud800", "\udc00bad"]) {
      assert.equal(DriveCommandSchema.safeParse({ action: "folder", name, parentId: null }).success, false);
    }
  `;
  expect(
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      encoding: "utf8",
    }),
  ).toBe("");
});
