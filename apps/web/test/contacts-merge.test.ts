import type { Contact } from "@opensuite/contracts";
import { describe, expect, it } from "vitest";
import { hasExtras, mergedContent } from "../src/contacts/model.ts";

const contact = (id: string, extra: Partial<Contact>): Contact => ({
  id,
  name: "",
  emails: [],
  addressBookIds: ["personal"],
  ...extra,
});

describe("contact merge", () => {
  it("keeps every detail of every contact in the group", () => {
    const a = contact("a", { name: "Ana", emails: ["ana@example.test"] });
    const b = contact("b", {
      name: "Ana Martin",
      emails: ["ANA@example.test", "ana.m@example.test"],
      phoneDetails: { p1: { number: "+33 6 39 98 00 00" } },
      addresses: { a1: { full: "1 rue de la Paix, Paris" } },
      notes: { n1: { note: "Rencontrée à Lyon" } },
    });
    const merged = mergedContent([a, b]);
    expect(merged.name).toBe("Ana Martin");
    expect(merged.emails).toEqual(["ana@example.test", "ana.m@example.test"]);
    expect(Object.values(merged.phoneDetails ?? {})).toEqual([
      { number: "+33 6 39 98 00 00" },
    ]);
    expect(Object.values(merged.addresses ?? {})).toEqual([
      { full: "1 rue de la Paix, Paris" },
    ]);
    expect(Object.values(merged.notes ?? {})).toEqual([
      { note: "Rencontrée à Lyon" },
    ]);
  });

  it("never lets another contact's detail overwrite the kept one", () => {
    const a = contact("a", {
      name: "A",
      phoneDetails: { p1: { number: "1" } },
    });
    const b = contact("b", {
      name: "B",
      phoneDetails: { p1: { number: "2" } },
    });
    expect(Object.values(mergedContent([a, b]).phoneDetails ?? {})).toEqual([
      { number: "1" },
      { number: "2" },
    ]);
  });

  it("flags contacts whose vCard extras a merge cannot carry", () => {
    expect(hasExtras(contact("a", { vCard: { "x-custom": "1" } }))).toBe(true);
    expect(hasExtras(contact("b", {}))).toBe(false);
  });
});
