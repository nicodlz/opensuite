import { describe, expect, it } from "vitest";
import {
  duplicates,
  initialsOf,
  matches,
  merged,
  sections,
} from "../src/contacts/model.ts";

const c = (id: string, name: string, emails: string[] = []) => ({
  id,
  name,
  emails,
  addressBookIds: [],
});

describe("contacts model", () => {
  it("groups by folded first letter with # last", () => {
    const result = sections([
      c("1", "Élodie"),
      c("2", "anna"),
      c("3", "42"),
      c("4", "Bob"),
    ]);
    expect(result.map((s) => s.letter)).toEqual(["A", "B", "E", "#"]);
  });
  it("builds initials", () => {
    expect(initialsOf("Jean Paul Sartre")).toBe("JS");
    expect(initialsOf("zoé")).toBe("Z");
  });
  it("searches names and emails without accents", () => {
    expect(matches(c("1", "Hélène", ["h@x.test"]), "helene")).toBe(true);
    expect(matches(c("1", "Hélène", ["h@x.test"]), "x.test")).toBe(true);
    expect(matches(c("1", "Hélène"), "bob")).toBe(false);
  });
  it("finds duplicates by email or name, transitively", () => {
    const groups = duplicates([
      c("1", "Ana", ["a@x.test"]),
      c("2", "Ana B", ["A@x.test", "b@x.test"]),
      c("3", "Other", ["b@x.test"]),
      c("4", "Solo", ["s@x.test"]),
    ]);
    expect(groups.map((g) => g.map((x) => x.id))).toEqual([["1", "2", "3"]]);
  });
  it("merges keeping longest name and unique emails", () => {
    expect(
      merged([
        c("1", "Ana", ["a@x.test"]),
        c("2", "Ana Bell", ["A@x.test", "b@x.test"]),
      ]),
    ).toEqual({
      name: "Ana Bell",
      emails: ["a@x.test", "b@x.test"],
    });
  });
});
