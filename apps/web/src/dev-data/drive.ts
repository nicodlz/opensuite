import type { DriveCommand, DriveOutput } from "@opensuite/contracts";
import { ORPCError } from "@orpc/client";
import type { DriveEntry } from "../drive/model.ts";

// Synthetic, in-memory data is loaded only by Vite's development build.
const now = "2026-10-28T10:30:00.000Z";
const make = (
  id: string,
  name: string,
  kind: string,
  parentId: string | null,
  size = 0,
  contentType: string | null = null,
): DriveEntry => ({
  id,
  name,
  kind,
  parentId,
  size,
  contentType,
  ownerId: "demo",
  state: "ready",
  trashedAt: null,
  createdAt: now,
});
let items: DriveEntry[] = [
  make("projects", "Projets", "folder", null),
  make("photos", "Photos", "folder", null),
  make("documents", "Documents", "folder", null),
  make(
    "welcome",
    "Bienvenue dans Drive.pdf",
    "file",
    null,
    143200,
    "application/pdf",
  ),
  make("notes", "Idées.txt", "file", "projects", 512, "text/plain"),
  make("plan", "Plan du projet.pdf", "file", "projects", 98200, "application/pdf"),
  make("budget", "Budget 2026.csv", "file", "documents", 2048, "text/csv"),
  make("minutes", "Compte rendu.md", "file", "documents", 1290, "text/markdown"),
  make("beach", "Plage.png", "file", "photos", 182400, "image/png"),
  make("mountain", "Montagne.png", "file", "photos", 201300, "image/png"),
  make("city", "Ville la nuit.png", "file", "photos", 176900, "image/png"),
  make("forest", "Forêt.png", "file", "photos", 190100, "image/png"),
  {
    ...make("shared", "Feuille de route partagée.txt", "file", null, 1024, "text/plain"),
    ownerId: "colleague",
  },
];
// Spread the sample over a few weeks so Recent and date filters mean something.
items = items.map((entry, index) => ({
  ...entry,
  createdAt: new Date(Date.parse(now) - index * 3 * 86_400_000).toISOString(),
}));
// A small, valid one-page PDF so the viewer renders something real.
function samplePdf(title = "Bienvenue dans Drive") {
  const text = `BT /F1 28 Tf 72 700 Td (${title}) Tj ET BT /F1 14 Tf 72 660 Td (Document de demonstration) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  return `${body}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join(
      "",
    )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}
// Synthetic photos drawn once, so thumbnails and the viewer show pictures.
function samplePhoto(seed: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const context = canvas.getContext("2d");
  if (!context) return new Blob([], { type: "image/png" });
  const palettes = [
    ["#87ceeb", "#f4d03f", "#1a5276"],
    ["#5d6d7e", "#d5dbdb", "#1c2833"],
    ["#0b0c2a", "#f5b041", "#1b2631"],
    ["#1e8449", "#a9dfbf", "#145a32"],
  ];
  const [sky = "#888", light = "#ccc", ground = "#222"] = palettes[seed % 4] ?? [];
  const gradient = context.createLinearGradient(0, 0, 0, 480);
  gradient.addColorStop(0, sky);
  gradient.addColorStop(1, light);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 640, 480);
  context.fillStyle = ground;
  context.beginPath();
  context.moveTo(0, 480);
  for (let x = 0; x <= 640; x += 40)
    context.lineTo(x, 300 + Math.sin(x / 60 + seed) * 50 + (seed % 2) * 40);
  context.lineTo(640, 480);
  context.fill();
  context.fillStyle = light;
  context.beginPath();
  context.arc(140 + seed * 90, 120, 40, 0, Math.PI * 2);
  context.fill();
  const binary = atob(canvas.toDataURL("image/png").split(",")[1] ?? "");
  return new Blob([Uint8Array.from(binary, (char) => char.charCodeAt(0))], {
    type: "image/png",
  });
}
const blobs = new Map<string, Blob>([
  ["welcome", new Blob([samplePdf()], { type: "application/pdf" })],
  ["plan", new Blob([samplePdf("Plan du projet")], { type: "application/pdf" })],
  ["notes", new Blob(["Idées pour le projet\n\n- Simplifier l’accueil\n- Partager le plan"], { type: "text/plain" })],
  ["budget", new Blob(["Poste;Montant\nHébergement;1200\nStockage;300\n"], { type: "text/csv" })],
  ["minutes", new Blob(["# Compte rendu\n\nDécisions de la réunion du lundi."], { type: "text/markdown" })],
  ["shared", new Blob(["Feuille de route"], { type: "text/plain" })],
  ["beach", samplePhoto(0)],
  ["mountain", samplePhoto(1)],
  ["city", samplePhoto(2)],
  ["forest", samplePhoto(3)],
]);
const pending = new Map<string, Blob[]>();
// Other accounts of the synthetic server, by sign-in address.
const accounts = new Map([["colleague@example.org", "colleague"]]);
type Share = {
  id: string;
  userId: string;
  address: string;
  access: "read" | "write";
};
const shares = new Map<string, Share[]>();
const links = new Map<
  string,
  { id: string; token: string; expiresAt: string }[]
>();
const previews = new WeakMap<Blob, string>();
const fail = (message: string): never => {
  throw new Error(message);
};
function item(id: string) {
  return items.find((entry) => entry.id === id) ?? fail("Item not found");
}
// Mirrors the service: a folder carries its whole tree.
function tree(id: string): typeof items {
  return [
    item(id),
    ...items
      .filter((entry) => entry.parentId === id)
      .flatMap((entry) => tree(entry.id)),
  ];
}
type ShareInput = Extract<
  DriveCommand,
  { action: "shares" | "share" | "unshare" | "link" | "unlink" }
>;
const shareActions = new Set<DriveCommand["action"]>([
  "shares",
  "share",
  "unshare",
  "link",
  "unlink",
]);
const isShareInput = (input: DriveCommand): input is ShareInput =>
  shareActions.has(input.action);
function shareWith(input: Extract<ShareInput, { action: "share" }>) {
  const address = input.address.toLowerCase();
  const userId = accounts.get(address);
  if (userId === undefined)
    throw new ORPCError("RECIPIENT_NOT_FOUND", {
      status: 404,
      defined: true,
      message: "No account on this server uses this address",
    });
  const current = shares.get(input.id) ?? [];
  const existing = current.find((share) => share.userId === userId);
  if (existing) existing.access = input.access;
  else
    shares.set(input.id, [
      ...current,
      { id: crypto.randomUUID(), userId, address, access: input.access },
    ]);
  return { shared: true as const };
}
function createLink(id: string, expiresAt: string) {
  const link = {
    id: crypto.randomUUID(),
    token: `synthetic_${crypto.randomUUID()}`,
    expiresAt,
  };
  links.set(id, [...(links.get(id) ?? []), link]);
  return link;
}
// Shares and public links of the synthetic owner, kept per item.
function shareCommand(input: ShareInput): DriveOutput {
  item(input.id);
  switch (input.action) {
    case "shares":
      return {
        shares: (shares.get(input.id) ?? []).map(({ id, address, access }) => ({
          id,
          address,
          access,
        })),
        // Without a link key, the server cannot show a token again.
        links: (links.get(input.id) ?? [])
          .filter((link) => Date.parse(link.expiresAt) > Date.now())
          .map(({ id, token, expiresAt }) => ({
            id,
            expiresAt,
            token: sessionStorage.getItem("drive-fixture-keyless-links")
              ? null
              : token,
          })),
      };
    case "share":
      return shareWith(input);
    case "unshare":
      shares.set(
        input.id,
        (shares.get(input.id) ?? []).filter(
          (share) => share.id !== input.shareId,
        ),
      );
      return { revoked: true };
    case "link":
      return createLink(input.id, input.expiresAt);
    case "unlink":
      links.set(
        input.id,
        (links.get(input.id) ?? []).filter((link) => link.id !== input.linkId),
      );
      return { revoked: true };
  }
  throw new Error("Unknown action");
}
async function command(input: DriveCommand): Promise<DriveOutput> {
  await Promise.resolve();
  if (
    sessionStorage.getItem("drive-fixture-fail-list") &&
    (input.action === "list" || input.action === "shared")
  )
    fail("Drive unavailable");
  if (
    sessionStorage.getItem("drive-fixture-fail-action") &&
    input.action !== "list" &&
    input.action !== "shared"
  )
    fail("Action failed");
  if (isShareInput(input)) return shareCommand(input);
  switch (input.action) {
    case "list":
      return {
        entries: items.filter(
          (entry) =>
            entry.ownerId === "demo" &&
            Boolean(entry.trashedAt) === input.trash &&
            (input.trash && input.parentId === null
              ? !items.some(
                  (parent) =>
                    parent.id === entry.parentId &&
                    parent.trashedAt === entry.trashedAt,
                )
              : entry.parentId === input.parentId),
        ),
      };
    case "shared":
      return {
        entries: items.filter(
          (entry) => entry.ownerId !== "demo" && !entry.trashedAt,
        ),
      };
    case "folder": {
      const entry = make(
        crypto.randomUUID(),
        input.name,
        "folder",
        input.parentId,
      );
      items.push(entry);
      return entry;
    }
    case "upload": {
      const entry = {
        ...make(
          crypto.randomUUID(),
          input.name,
          "file",
          input.parentId,
          input.size,
          input.contentType,
        ),
        state: "pending",
      };
      items.push(entry);
      pending.set(entry.id, []);
      return {
        id: entry.id,
        url: input.multipart ? null : `https://fixture.invalid/${entry.id}/0`,
        expiresIn: 300,
      };
    }
    case "part":
      return {
        url: `https://fixture.invalid/${input.id}/${input.partNumber}`,
        expiresIn: 300,
      };
    case "finish": {
      const entry = item(input.id);
      const data = pending.get(input.id) ?? [];
      const original = new Blob(data);
      const bytes = new Uint8Array(await original.slice(0, 12).arrayBuffer());
      const matches = (signature: number[], offset = 0) =>
        signature.every((byte, index) => bytes[offset + index] === byte);
      const safe =
        (entry.contentType === "image/png" &&
          matches([137, 80, 78, 71, 13, 10, 26, 10])) ||
        (entry.contentType === "image/jpeg" && matches([255, 216, 255])) ||
        (entry.contentType === "image/gif" &&
          (matches([71, 73, 70, 56, 55, 97]) ||
            matches([71, 73, 70, 56, 57, 97]))) ||
        (entry.contentType === "image/webp" &&
          matches([82, 73, 70, 70]) &&
          matches([87, 69, 66, 80], 8)) ||
        (entry.contentType === "application/pdf" &&
          matches([37, 80, 68, 70, 45]));
      entry.contentType = safe ? entry.contentType : "application/octet-stream";
      const blob = new Blob(data, {
        type: entry.contentType ?? "application/octet-stream",
      });
      blobs.set(input.id, blob);
      pending.delete(input.id);
      entry.state = "ready";
      return entry;
    }
    case "download": {
      const blob = blobs.get(input.id) ?? new Blob(["Fichier de démonstration"]);
      return { url: URL.createObjectURL(blob), expiresIn: 300 };
    }
    case "rename": {
      const entry = item(input.id);
      entry.name = input.name;
      return entry;
    }
    case "move": {
      const entry = item(input.id);
      if (input.parentId === input.id) fail("Cannot move into itself");
      entry.parentId = input.parentId;
      return entry;
    }
    case "trash": {
      const entry = item(input.id);
      if (entry.trashedAt) return entry;
      const trashedAt = new Date().toISOString();
      for (const value of tree(entry.id)) value.trashedAt ??= trashedAt;
      return entry;
    }
    case "restore": {
      const entry = item(input.id);
      const batch = entry.trashedAt;
      if (!batch) return entry;
      for (const value of tree(entry.id))
        if (value.trashedAt === batch) value.trashedAt = null;
      const home = items.find((value) => value.id === entry.parentId);
      if (entry.parentId !== null && (!home || home.trashedAt))
        entry.parentId = null;
      return entry;
    }
    case "delete": {
      const entry = item(input.id);
      if (!entry.trashedAt) fail("Move to trash first");
      const removed = new Set(tree(entry.id).map((value) => value.id));
      items = items.filter((value) => !removed.has(value.id));
      for (const id of removed) {
        blobs.delete(id);
        pending.delete(id);
      }
      return { deleted: true };
    }
  }
  throw new Error("Unknown action");
}
async function put(
  url: string,
  body: Blob,
  _type: string | null,
  signal: AbortSignal,
  progress: (loaded: number) => void,
) {
  await Promise.resolve();
  signal.throwIfAborted();
  if (sessionStorage.getItem("drive-fixture-hold-upload")) {
    sessionStorage.setItem("drive-fixture-upload-started", "1");
    await new Promise<void>((_resolve, reject) => {
      signal.addEventListener(
        "abort",
        () => reject(new DOMException("Upload cancelled", "AbortError")),
        { once: true },
      );
    });
  }
  const segments = new URL(url).pathname.split("/");
  const id = segments[1] ?? "";
  const parts = pending.get(id) ?? fail("Upload not found");
  // Parts arrive in parallel; keep them in part order.
  parts[Math.max(0, Number(segments[2] ?? 0) - 1)] = body;
  progress(body.size);
  return `"part-${segments[2] ?? "0"}"`;
}
export const fakeDriveTransport = {
  command,
  put,
  zip: async (ids: string[]) => {
    await Promise.resolve();
    if (sessionStorage.getItem("drive-fixture-fail-action"))
      fail("Impossible de préparer le fichier ZIP.");
    for (const id of ids)
      if (item(id).ownerId !== "demo" || item(id).trashedAt)
        fail("Un élément est introuvable, dans la corbeille ou ne vous appartient pas.");
    return URL.createObjectURL(
      new Blob(["Téléchargement ZIP synthétique"], { type: "application/zip" }),
    );
  },
  // One object URL per file keeps the viewer and thumbnails stable.
  preview: (id: string) => {
    const blob = blobs.get(id);
    if (!blob) return "about:blank";
    const url = previews.get(blob) ?? URL.createObjectURL(blob);
    previews.set(blob, url);
    return url;
  },
  text: async (id: string) =>
    (blobs.get(id) ?? fail("Preview unavailable")).slice(0, 512 * 1024).text(),
};
