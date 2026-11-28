import * as React from "react";
import type { Contact } from "@opensuite/contracts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { useDeferredValue, useRef, useState } from "react";
import { AppShell } from "../shell/app-shell.tsx";
import { useHistoryLayers } from "../shell/history-layers.ts";
import { phoneQuery, useMediaQuery } from "../shell/media.ts";
import type { MenuAction } from "../ui/action-menu.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { useEdgeSwipe } from "../ui/gestures/edge-swipe.ts";
import { PullIndicator, usePullToRefresh } from "../ui/gestures/pull-refresh.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { SelectionBar } from "../ui/selection-bar.tsx";
import { useSelection } from "../ui/selection.ts";
import { BottomSheet, SheetActions } from "../ui/sheet.tsx";
import { useContactActions } from "./actions.ts";
import { Avatar } from "./avatar.tsx";
import { useContactsClient } from "./clients.tsx";
import { ContactDetail } from "./contact-detail.tsx";
import { ContactEditor } from "./contact-editor.tsx";
import { ContactList } from "./contact-list.tsx";
import { ImportDialog } from "./import-dialog.tsx";
import { parseContactsSearch, searchOf, viewOf, type ContactsView } from "./location.ts";
import { MergeView } from "./merge-view.tsx";
import { displayName, duplicateGroups, matchesContact } from "./model.ts";
import { booksQuery, contactsQuery } from "./queries.ts";
import { ContactsSidebar } from "./sidebar.tsx";
// Vite injects the stylesheets; there is nothing to bind.
// oxlint-disable-next-line import/no-unassigned-import
import "../ui/mono.css";
// oxlint-disable-next-line import/no-unassigned-import
import "./contacts.css";

export function ContactsPage() {
  const client = useContactsClient();
  const navigate = useNavigate();
  const router = useRouter();
  const view = viewOf(parseContactsSearch(useSearch({ strict: false })));
  const phone = useMediaQuery(phoneQuery);
  const coarse = useMediaQuery("(pointer: coarse)");
  const list = useQuery(contactsQuery(client));
  const books = useQuery(booksQuery(client)).data ?? [];
  const actions = useContactActions();
  const [input, setInput] = useState("");
  const query = useDeferredValue(input);
  const [importing, setImporting] = useState(false);
  const [sheet, setSheet] = useState<Contact | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const all = list.data?.contacts ?? [];
  const book = view.kind === "list" ? view.book : null;
  const shown = all.filter(
    (contact) => matchesContact(contact, query) && (!book || contact.addressBookIds.includes(book)),
  );
  const selection = useSelection(shown.map((contact) => contact.id));
  const selected = shown.filter((contact) => selection.has(contact.id));
  const groups = duplicateGroups(all);
  const go = (next: ContactsView, replace = false) => void navigate({ to: "/contacts", search: searchOf(next), replace });
  const back = () => (router.history.canGoBack() ? router.history.back() : go({ kind: "list", book: null }, true));
  const focused = view.kind === "contact" || view.kind === "edit" ? all.find((contact) => contact.id === view.id) : undefined;
  const actionsFor = (contacts: Contact[]): MenuAction[] => {
    const [first] = contacts;
    return [
      ...(first && contacts.length === 1
        ? [{ id: "edit", label: "Modifier", icon: "edit" as const, onSelect: () => go({ kind: "edit", id: first.id }) }]
        : []),
      { id: "export", label: "Exporter (vCard)", icon: "download", onSelect: () => void actions.exportContacts(contacts) },
      ...(contacts.length > 1
        ? [{ id: "merge", label: "Fusionner", icon: "merge" as const, onSelect: () => void actions.mergeGroup(contacts).then(selection.clear) }]
        : []),
      {
        id: "delete",
        label: "Supprimer",
        icon: "trash",
        danger: true,
        separatorBefore: true,
        onSelect: () => {
          selection.clear();
          if (view.kind !== "list") back();
          void actions.remove(contacts);
        },
      },
    ];
  };
  useHistoryLayers("contacts", (importing ? 1 : 0) + (sheet ? 1 : 0), (depth) => {
    if (depth < 2) setSheet(null);
    if (depth < 1) setImporting(false);
  });
  useEdgeSwipe(view.kind !== "list", back);
  const pull = usePullToRefresh(scroller, actions.refresh, coarse && view.kind === "list");
  const title =
    view.kind === "duplicates" ? "Fusionner et corriger" : focused ? displayName(focused) : view.kind === "new" ? "Nouveau contact" : "Contacts";

  function body() {
    if (list.isPending)
      return (
        <output className="contact-skeleton" aria-label="Chargement des contacts">
          {Array.from({ length: 8 }, (_, index) => (
            <span key={index}>
              <span className="mono-skeleton contact-skeleton-avatar" />
              <span className="mono-skeleton contact-skeleton-line" style={{ width: `${30 + ((index * 13) % 40)}%` }} />
            </span>
          ))}
        </output>
      );
    if (list.isError)
      return (
        <div className="mono-empty" role="alert">
          <span className="mono-empty-art">
            <Glyph name="alert" size={40} />
          </span>
          <strong>Contacts est momentanément indisponible</strong>
          <p>{actions.describe(list.error)}</p>
          <Button variant="secondary" onClick={() => void list.refetch()}>
            <Glyph name="refresh" size={18} /> Réessayer
          </Button>
        </div>
      );
    if (view.kind === "duplicates")
      return <MergeView groups={groups} onBack={back} onMerge={actions.mergeGroup} />;
    if (view.kind === "new" || view.kind === "edit")
      return view.kind === "edit" && !focused ? (
        <p className="contact-muted contact-missing">Ce contact n’existe plus.</p>
      ) : (
        <ContactEditor
          key={view.kind === "edit" ? view.id : "new"}
          contact={focused ?? null}
          books={books}
          onCancel={back}
          onSave={async (content, bookId) => {
            if (focused) {
              await actions.update(focused.id, content);
              go({ kind: "contact", id: focused.id }, true);
            } else {
              const id = await actions.create(content, bookId);
              go({ kind: "contact", id }, true);
            }
          }}
        />
      );
    if (view.kind === "contact")
      return focused ? (
        <ContactDetail
          contact={focused}
          books={books}
          actions={actionsFor([focused]).filter((action) => action.id !== "edit")}
          onBack={back}
          onEdit={() => go({ kind: "edit", id: focused.id })}
        />
      ) : (
        <p className="contact-muted contact-missing">Ce contact n’existe plus.</p>
      );
    return (
      <>
        {selected.length > 0 ? (
          <SelectionBar
            total={selected.length}
            primary={[
              { id: "export", label: "Exporter", icon: "download", onSelect: () => void actions.exportContacts(selected) },
              { id: "delete", label: "Supprimer", icon: "trash", onSelect: () => actionsFor(selected).at(-1)?.onSelect() },
            ]}
            more={actionsFor(selected).filter((action) => action.id === "merge")}
            onClear={selection.clear}
            onAll={selection.all}
          />
        ) : (
          <header className="contacts-header">
            <h1>
              {book ? (books.find((item) => item.id === book)?.name ?? "Libellé") : "Contacts"}{" "}
              <span className="contacts-count">({shown.length})</span>
            </h1>
            <div className="contacts-header-tools">
              <Button variant="secondary" size="small" onClick={() => setImporting(true)}>
                <Glyph name="upload" size={18} /> Importer
              </Button>
              <Button variant="secondary" size="small" disabled={shown.length === 0} onClick={() => void actions.exportContacts(shown)}>
                <Glyph name="download" size={18} /> Exporter
              </Button>
            </div>
          </header>
        )}
        {shown.length === 0 ? (
          <div className="mono-empty">
            <span className="mono-empty-art">
              <Glyph name={query ? "search" : "people"} size={40} />
            </span>
            <strong>{query ? "Aucun contact trouvé" : "Aucun contact pour l’instant"}</strong>
            <p>
              {query
                ? "Vérifiez l’orthographe ou cherchez une adresse e-mail."
                : "Ajoutez un contact ou importez un fichier vCard depuis votre ancien service."}
            </p>
            {!query && (
              <Button variant="secondary" onClick={() => setImporting(true)}>
                <Glyph name="upload" size={18} /> Importer des contacts
              </Button>
            )}
          </div>
        ) : (
          <ContactList
            contacts={shown}
            books={books}
            selection={selection}
            phone={coarse}
            scroller={scroller}
            actions={(contact) => actionsFor(selection.has(contact.id) && selected.length > 1 ? selected : [contact])}
            onOpen={(contact) => go({ kind: "contact", id: contact.id })}
            onEdit={(contact) => go({ kind: "edit", id: contact.id })}
            onDelete={(contact) => void actions.remove([contact])}
            onSheet={setSheet}
          />
        )}
      </>
    );
  }

  return (
    <AppShell
      product="contacts"
      title={title}
      mainId="contacts-main"
      mainClassName="contacts-main"
      primaryAction={{ label: "Créer un contact", icon: "plus", onClick: () => go({ kind: "new" }) }}
      sidebar={
        <ContactsSidebar
          view={view}
          total={all.length}
          duplicates={groups.length}
          books={books}
          counts={(id) => all.filter((contact) => contact.addressBookIds.includes(id)).length}
          onView={(next) => {
            selection.clear();
            go(next);
          }}
          onImport={() => setImporting(true)}
          onExport={() => void actions.exportContacts(all)}
        />
      }
      search={
        <div className="shell-searchbox">
          <Glyph name="search" />
          <label className="visually-hidden" htmlFor="contacts-search">
            Rechercher des contacts
          </label>
          <input
            id="contacts-search"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder="Rechercher"
            value={input}
            onFocus={() => view.kind !== "list" && go({ kind: "list", book: null })}
            onChange={(event) => setInput(event.target.value)}
          />
          {input && (
            <button type="button" aria-label="Effacer la recherche" onClick={() => setInput("")}>
              <Glyph name="close" />
            </button>
          )}
        </div>
      }
    >
      <div className={`contacts-page esuno-mono${phone ? " is-phone" : ""}${view.kind === "list" ? "" : " no-fab"}`}>
        <PullIndicator indicator={pull} />
        <div ref={scroller} className="contacts-scroll" aria-busy={list.isFetching}>
          {body()}
        </div>
      </div>
      <Dialog open={importing} onOpenChange={setImporting}>
        {importing && <ImportDialog books={books} onDone={() => setImporting(false)} />}
      </Dialog>
      {sheet && (
        <BottomSheet
          open
          onOpenChange={(open) => !open && setSheet(null)}
          title={displayName(sheet)}
          header={
            <span className="drive-sheet-head">
              <Avatar contact={sheet} size={32} />
              <strong>{displayName(sheet)}</strong>
            </span>
          }
        >
          <SheetActions actions={actionsFor([sheet])} onDone={() => setSheet(null)} />
        </BottomSheet>
      )}
    </AppShell>
  );
}
