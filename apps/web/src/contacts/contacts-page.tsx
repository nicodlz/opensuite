import * as React from "react";
import { useMemo, useState } from "react";
import { AppShell, SidebarItem } from "../shell/app-shell.tsx";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icons.tsx";
import { useToast } from "../ui/toast.tsx";
import { ContactDetail } from "./contact-detail.tsx";
import { ContactEditor } from "./contact-editor.tsx";
import { ContactList } from "./contact-list.tsx";
import {
  exportContacts,
  useBooks,
  useContacts,
  useContactWrites,
} from "./data.ts";
import { DuplicatesView } from "./duplicates.tsx";
import { ImportDialog } from "./import-dialog.tsx";
import { duplicates, matches, sections } from "./model.ts";
// oxlint-disable-next-line import/no-unassigned-import
import "./contacts.css";

type View =
  { kind: "all" } | { kind: "book"; id: string } | { kind: "duplicates" };

export function ContactsPage() {
  const contactsQuery = useContacts();
  const booksQuery = useBooks();
  const writes = useContactWrites();
  const { notify } = useToast();
  const [view, setView] = useState<View>({ kind: "all" });
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string>();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);
  const [importing, setImporting] = useState(false);
  const all = useMemo(
    () => contactsQuery.data?.contacts ?? [],
    [contactsQuery.data],
  );
  const books = booksQuery.data?.books ?? [];
  const groups = useMemo(() => duplicates(all), [all]);
  const visible = useMemo(
    () =>
      all.filter(
        (contact) =>
          (view.kind !== "book" || contact.addressBookIds.includes(view.id)) &&
          matches(contact, query),
      ),
    [all, view, query],
  );
  const grouped = useMemo(() => sections(visible), [visible]);
  const active = all.find((contact) => contact.id === activeId);
  const editingContact = editing?.id
    ? (all.find((c) => c.id === editing.id) ?? null)
    : null;

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  async function runExport(ids: readonly string[]) {
    if (ids.length === 0) return;
    try {
      await exportContacts(ids);
      notify({
        message:
          ids.length === 1
            ? "Contact exporté"
            : `${ids.length} contacts exportés`,
      });
    } catch {
      notify({ message: "L’export a échoué. Réessayez." });
    }
  }
  function runDelete(ids: readonly string[]) {
    const label =
      ids.length === 1 ? "ce contact" : `ces ${ids.length} contacts`;
    if (!window.confirm(`Supprimer ${label} ? Cette action est définitive.`))
      return;
    writes.remove.mutate(ids, {
      onSuccess: () => {
        notify({
          message:
            ids.length === 1
              ? "Contact supprimé"
              : `${ids.length} contacts supprimés`,
        });
        setSelected(new Set());
        if (activeId && ids.includes(activeId)) setActiveId(undefined);
      },
      onError: () => notify({ message: "La suppression a échoué. Réessayez." }),
    });
  }

  const title =
    view.kind === "duplicates"
      ? "Doublons"
      : view.kind === "book"
        ? (books.find((book) => book.id === view.id)?.name ?? "Carnet")
        : "Tous les contacts";
  const sidebar = (
    <nav aria-label="Carnets d’adresses" className="contact-sidebar">
      <SidebarItem
        icon="contacts"
        label="Tous les contacts"
        count={all.length}
        active={view.kind === "all"}
        onClick={() => setView({ kind: "all" })}
      />
      {books.map((book) => (
        <SidebarItem
          key={book.id}
          icon="label"
          label={book.name}
          count={
            all.filter((contact) => contact.addressBookIds.includes(book.id))
              .length
          }
          active={view.kind === "book" && view.id === book.id}
          onClick={() => setView({ kind: "book", id: book.id })}
        />
      ))}
      <SidebarItem
        icon="sparkle"
        label="Doublons"
        count={groups.length}
        active={view.kind === "duplicates"}
        onClick={() => setView({ kind: "duplicates" })}
      />
      <SidebarItem
        icon="upload"
        label="Importer (vCard)"
        onClick={() => setImporting(true)}
      />
      <SidebarItem
        icon="download"
        label="Tout exporter"
        onClick={() => void runExport(all.map((c) => c.id))}
      />
    </nav>
  );
  const search = (
    <label className="contact-search">
      <Icon name="search" />
      <input
        type="search"
        placeholder="Rechercher des contacts"
        aria-label="Rechercher des contacts"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
    </label>
  );

  let body: React.ReactNode;
  if (contactsQuery.isPending) body = <ListSkeleton />;
  else if (contactsQuery.isError)
    body = (
      <div className="contact-empty" role="alert">
        <h2>Contacts indisponibles</h2>
        <p>Vérifiez votre connexion puis réessayez.</p>
        <Button onClick={() => void contactsQuery.refetch()}>Réessayer</Button>
      </div>
    );
  else if (view.kind === "duplicates")
    body = (
      <DuplicatesView
        groups={groups}
        merging={writes.merge.isPending}
        onMerge={(input) =>
          writes.merge.mutate(input, {
            onSuccess: () => notify({ message: "Contacts fusionnés" }),
            onError: () =>
              notify({ message: "La fusion a échoué. Réessayez." }),
          })
        }
      />
    );
  else if (visible.length === 0)
    body = (
      <div className="contact-empty">
        <span className="contact-empty-icon">
          <Icon name={query ? "search" : "contacts"} size={32} />
        </span>
        <h2>{query ? "Aucun résultat" : "Aucun contact"}</h2>
        <p>
          {query
            ? `Aucun contact ne correspond à « ${query} ».`
            : "Créez un contact ou importez un fichier vCard."}
        </p>
        {!query && (
          <div className="contact-empty-actions">
            <Button onClick={() => setEditing({ id: null })}>
              Créer un contact
            </Button>
            <Button variant="secondary" onClick={() => setImporting(true)}>
              Importer
            </Button>
          </div>
        )}
      </div>
    );
  else
    body = (
      <ContactList
        sections={grouped}
        activeId={activeId}
        selected={selected}
        onOpen={setActiveId}
        onToggle={toggle}
      />
    );

  return (
    <AppShell
      product="contacts"
      title={title}
      sidebar={sidebar}
      search={search}
      primaryAction={{
        label: "Créer un contact",
        icon: "plus",
        onClick: () => setEditing({ id: null }),
      }}
      mainClassName="contacts-main"
    >
      <div className={`contacts-layout ${active ? "has-detail" : ""}`}>
        <section className="contacts-pane" aria-label={title}>
          {selected.size > 0 ? (
            <div
              className="contact-bulk"
              role="toolbar"
              aria-label="Actions sur la sélection"
            >
              <button
                type="button"
                className="contact-icon-button"
                aria-label="Annuler la sélection"
                onClick={() => setSelected(new Set())}
              >
                <Icon name="close" size={20} />
              </button>
              <span className="contact-bulk-count" aria-live="polite">
                {selected.size} sélectionné{selected.size > 1 ? "s" : ""}
              </span>
              <button
                type="button"
                className="contact-icon-button"
                aria-label="Tout sélectionner"
                onClick={() => setSelected(new Set(visible.map((c) => c.id)))}
              >
                <Icon name="check" size={20} />
              </button>
              <button
                type="button"
                className="contact-icon-button"
                aria-label="Exporter la sélection"
                onClick={() => void runExport([...selected])}
              >
                <Icon name="download" size={20} />
              </button>
              <button
                type="button"
                className="contact-icon-button"
                aria-label="Supprimer la sélection"
                disabled={writes.remove.isPending}
                onClick={() => runDelete([...selected])}
              >
                <Icon name="trash" size={20} />
              </button>
            </div>
          ) : (
            <div className="contact-pane-head">
              <h1>{title}</h1>
              {view.kind !== "duplicates" && !contactsQuery.isPending && (
                <span className="contact-muted">
                  {visible.length} contact{visible.length > 1 ? "s" : ""}
                </span>
              )}
            </div>
          )}
          {body}
        </section>
        <section
          className="contact-detail-pane"
          aria-label="Détails du contact"
        >
          {active ? (
            <ContactDetail
              contact={active}
              bookNames={books
                .filter((book) => active.addressBookIds.includes(book.id))
                .map((book) => book.name)}
              onBack={() => setActiveId(undefined)}
              onEdit={() => setEditing({ id: active.id })}
              onDelete={() => runDelete([active.id])}
              onExport={() => void runExport([active.id])}
            />
          ) : (
            <div className="contact-empty contact-detail-placeholder">
              <span className="contact-empty-icon">
                <Icon name="contacts" size={32} />
              </span>
              <p>Sélectionnez un contact pour afficher ses détails.</p>
            </div>
          )}
        </section>
      </div>
      <ContactEditor
        open={editing !== null}
        contact={editingContact}
        books={books}
        saving={writes.save.isPending}
        onOpenChange={(open) => !open && setEditing(null)}
        onSave={({ bookId, name, emails }) =>
          writes.save.mutate(
            {
              ...(editing?.id ? { id: editing.id } : {}),
              bookId,
              contact: { name, emails },
            },
            {
              onSuccess: (id) => {
                notify({
                  message: editing?.id ? "Contact enregistré" : "Contact créé",
                });
                setEditing(null);
                setActiveId(id);
              },
              onError: () =>
                notify({ message: "L’enregistrement a échoué. Réessayez." }),
            },
          )
        }
      />
      <ImportDialog
        open={importing}
        books={books}
        onOpenChange={setImporting}
      />
    </AppShell>
  );
}

function ListSkeleton() {
  return (
    <ul
      className="contact-skeleton"
      aria-busy="true"
      aria-label="Chargement des contacts"
    >
      {Array.from({ length: 8 }, (_, index) => (
        <li key={index}>
          <span className="contact-skeleton-avatar" />
          <span className="contact-skeleton-line" />
        </li>
      ))}
    </ul>
  );
}
