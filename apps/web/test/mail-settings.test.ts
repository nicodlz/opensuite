// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { Mailbox } from "@opensuite/contracts";
import {
  defaultPrefs,
  parsePrefs,
  setPref,
  sortFolders,
  validateFolderName,
  validateSignature,
  validateVacation,
} from "../src/mail/settings/model.ts";

const box = (id: string, name: string, role: Mailbox["role"]): Mailbox => ({
  id,
  name,
  role,
  total: 0,
  unread: 0,
});

describe("mail device preferences", () => {
  it("drops unknown keys and invalid values", () => {
    expect(parsePrefs(null)).toEqual(defaultPrefs);
    expect(
      parsePrefs({ density: "compact", readingPane: "left", evil: 1 }),
    ).toEqual({ ...defaultPrefs, density: "compact" });
    expect(parsePrefs({ showSnippets: "yes" }).showSnippets).toBe(true);
  });
  it("stores a preference on this device", () => {
    expect(setPref("density", "compact")).toBe(true);
    expect(
      JSON.parse(localStorage.getItem("esuno-mail-device-prefs") ?? "{}"),
    ).toMatchObject({ density: "compact" });
    expect(document.documentElement.dataset["mailDensity"]).toBe("compact");
  });
});

describe("mail settings validation", () => {
  const existing = [box("1", "Factures", "custom")];
  it("checks folder names", () => {
    expect(validateFolderName("  ", existing)).toMatch(/nom/);
    expect(validateFolderName("a/b", existing)).toMatch(/\//);
    expect(validateFolderName("factures", existing)).toMatch(/déjà/);
    expect(validateFolderName("Factures", existing, "1")).toBeNull();
    expect(validateFolderName("Corbeille", existing)).toMatch(/réservé/);
    expect(validateFolderName("x".repeat(101), existing)).toMatch(/100/);
    expect(validateFolderName("Voyages", existing)).toBeNull();
  });
  it("checks signatures and vacation replies", () => {
    expect(validateSignature("Merci")).toBeNull();
    expect(validateSignature("x".repeat(10_001))).not.toBeNull();
    const off = { enabled: false, subject: "", body: "", from: "", to: "" };
    expect(validateVacation(off)).toEqual({});
    const on = { ...off, enabled: true, from: "2026-12-20", to: "2026-12-01" };
    expect(Object.keys(validateVacation(on)).toSorted()).toEqual([
      "body",
      "to",
    ]);
  });
  it("orders system folders before custom ones", () => {
    const sorted = sortFolders([
      box("a", "Zèbre", "custom"),
      box("b", "Trash", "trash"),
      box("c", "Inbox", "inbox"),
      box("d", "Avion", "custom"),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["c", "b", "d", "a"]);
  });
});
