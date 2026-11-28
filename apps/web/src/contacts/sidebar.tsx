import * as React from "react";
import { Glyph } from "../ui/glyphs.tsx";
import type { ContactsView } from "./location.ts";
import type { AddressBook } from "./queries.ts";

const item = (active: boolean) => `shell-nav-item${active ? " active" : ""}`;

export function ContactsSidebar({
  view,
  total,
  duplicates,
  books,
  counts,
  onView,
  onImport,
  onExport,
}: {
  view: ContactsView;
  total: number;
  duplicates: number;
  books: AddressBook[];
  counts: (bookId: string) => number;
  onView: (view: ContactsView) => void;
  onImport: () => void;
  onExport: () => void;
}) {
  const book = view.kind === "list" ? view.book : null;
  return (
    <nav aria-label="Navigation Contacts" className="contacts-navigation">
      <button
        type="button"
        data-nav
        className={item(view.kind !== "duplicates" && book === null)}
        aria-current={view.kind === "list" && book === null ? "page" : undefined}
        onClick={() => onView({ kind: "list", book: null })}
      >
        <Glyph name="person" />
        <span className="shell-nav-label">Contacts</span>
        <span className="shell-nav-count">{total || ""}</span>
      </button>
      <button
        type="button"
        data-nav
        className={item(view.kind === "duplicates")}
        aria-current={view.kind === "duplicates" ? "page" : undefined}
        onClick={() => onView({ kind: "duplicates" })}
      >
        <Glyph name="merge" />
        <span className="shell-nav-label">Fusionner et corriger</span>
        <span className="shell-nav-count">{duplicates || ""}</span>
      </button>
      <p className="shell-nav-heading">Libellés</p>
      {books.map((entry) => (
        <button
          key={entry.id}
          type="button"
          data-nav
          className={item(book === entry.id)}
          aria-current={book === entry.id ? "page" : undefined}
          onClick={() => onView({ kind: "list", book: entry.id })}
        >
          <Glyph name="label" />
          <span className="shell-nav-label">{entry.name}</span>
          <span className="shell-nav-count">{counts(entry.id) || ""}</span>
        </button>
      ))}
      <p className="shell-nav-heading">Outils</p>
      <button type="button" data-nav className="shell-nav-item" onClick={onImport}>
        <Glyph name="upload" />
        <span className="shell-nav-label">Importer</span>
      </button>
      <button type="button" data-nav className="shell-nav-item" onClick={onExport} disabled={total === 0}>
        <Glyph name="download" />
        <span className="shell-nav-label">Exporter</span>
      </button>
    </nav>
  );
}
