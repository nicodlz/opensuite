import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { billingQuery } from "../billing/client.ts";
import { activeLayout, hubHref } from "../origins.ts";
import { AppShell } from "../shell/app-shell.tsx";
import { useHistoryLayers } from "../shell/history-layers.ts";
import { phoneQuery, useMediaQuery } from "../shell/media.ts";
import { PointMenu, type MenuAction } from "../ui/action-menu.tsx";
import { useEdgeSwipe } from "../ui/gestures/edge-swipe.ts";
import { PullIndicator, usePullToRefresh } from "../ui/gestures/pull-refresh.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { useSelection } from "../ui/selection.ts";
import { useDriveActions } from "./actions.ts";
import { DetailsPane } from "./details.tsx";
import { planDrop, planFromFiles, type UploadPlan } from "./dnd.ts";
import { useDriveState } from "./drive-state.ts";
import { useDriveDnd } from "./drop.ts";
import { EmptyState, ListSkeleton } from "./empty.tsx";
import { FileList } from "./file-list.tsx";
import { firstReachable, neighbour, useFocusAfter } from "./focus.ts";
import { DriveHeader } from "./header.tsx";
import { SelectionBar } from "../ui/selection-bar.tsx";
import { actionsFor, type ItemHandlers } from "./item-actions.ts";
import { placeTitle } from "./location.ts";
import { matches, type DriveEntry, type SortKey } from "./model.ts";
import { DriveModals, DriveSheets, type Modal, type Sheet } from "./overlays.tsx";
import { useDriveShortcuts } from "./shortcuts.ts";
import { BottomNav, DriveSidebar } from "./sidebar.tsx";
import { ConflictDialog, UploadPanel } from "./upload-panel.tsx";
import { useUploads } from "./uploads.ts";
import { Viewer } from "./viewer.tsx";
import { download, downloadZip } from "./zip-action.tsx";
// Vite injects the stylesheets; there is nothing to bind.
// oxlint-disable-next-line import/no-unassigned-import
import "../ui/mono.css";
// oxlint-disable-next-line import/no-unassigned-import
import "./drive.css";

const row = (id: string) =>
  document.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(id)}"] .drive-item-main`);

export function DrivePage() {
  const state = useDriveState();
  const { place, visible } = state;
  const phone = useMediaQuery(phoneQuery);
  const coarse = useMediaQuery("(pointer: coarse)");
  const billing = useQuery(billingQuery);
  const selection = useSelection(visible.map((entry) => entry.id));
  const selected = visible.filter((entry) => selection.has(entry.id));
  const [modal, setModal] = useState<Modal | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; actions: MenuAction[] } | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const focusAfter = useFocusAfter();
  const actions = useDriveActions(
    {
      past: (ids) => {
        const next = neighbour(visible.map((entry) => entry.id), ids);
        focusAfter(() => firstReachable(next === null ? null : row(next), headingRef.current));
      },
      item: (item) =>
        focusAfter(() =>
          matches(item.name, state.input) ? row(item.id) : document.getElementById("drive-search"),
        ),
    },
    selection.clear,
  );
  const uploads = useUploads((message) => actions.say(message));
  const here = state.here;

  function queue(plan: UploadPlan, parentId: string | null, label: string) {
    uploads.enqueue({ plan, parentId, label, owned: place === "drive" });
  }
  function pick(files: FileList | null, folder = false) {
    const list = Array.from(files ?? []);
    if (list.length === 0) return;
    queue(
      folder ? planFromFiles(list) : { folders: [], files: list.map((file) => ({ file, path: [] })) },
      state.parentId,
      here.name,
    );
  }
  const dnd = useDriveDnd({
    blocked: modal !== null || viewing !== null,
    canDropHere: state.canCreate,
    here,
    onUpload: (dropped, target, label) => {
      void planDrop(dropped).then(
        (plan) => queue(plan, target.id, label),
        () => actions.say("Impossible de lire les éléments déposés. Utilisez « Importer »."),
      );
    },
    onMove: (items, target) => void actions.moveItems(items, target, state.all),
    onTrash: (items) => void actions.trashItems(items),
    say: actions.say,
  });

  const handlers: ItemHandlers = {
    open: (entry) => {
      if (entry.kind === "folder") return state.openFolder(entry);
      if (place === "trash") return actions.say("Restaurez ce fichier pour l’ouvrir.");
      selection.set([entry.id]);
      setViewing(entry.id);
      return undefined;
    },
    share: (entry) => setModal({ kind: "share", entry }),
    copyLink: (entry) => void actions.copyLink(entry),
    download: (entry) => void download(entry, actions.say),
    zip: (entries) => void downloadZip(entries, actions.say),
    rename: (entry) => setModal({ kind: "rename", entry }),
    move: (entries) => setModal({ kind: "move", entries }),
    details: (entry) => {
      selection.set([entry.id]);
      if (phone) setSheet({ kind: "details", entry });
      else setDetailsOpen(true);
    },
    trash: (entries) => void actions.trashItems(entries),
    restore: (entries) => void actions.restoreItems(entries),
    destroy: (entries) => setModal({ kind: "delete", entries }),
  };
  const actionsOf = (entries: DriveEntry[]) => actionsFor(place, entries, handlers);
  const newActions: MenuAction[] = [
    { id: "folder", label: "Nouveau dossier", icon: "folderPlus", shortcut: "Maj+F", disabled: !state.canCreate, onSelect: () => setModal({ kind: "folder" }) },
    { id: "files", label: "Importer des fichiers", icon: "fileUpload", shortcut: "Maj+U", separatorBefore: true, disabled: !state.canCreate, onSelect: () => fileInput.current?.click() },
    ...(coarse
      ? [{ id: "camera", label: "Prendre une photo", icon: "camera" as const, disabled: !state.canCreate, onSelect: () => cameraInput.current?.click() }]
      : [{ id: "dir", label: "Importer un dossier", icon: "folderUpload" as const, disabled: !state.canCreate, onSelect: () => folderInput.current?.click() }]),
  ];
  function openNew() {
    if (phone) return setSheet({ kind: "new" });
    const anchor = document.querySelector(".shell-primary")?.getBoundingClientRect();
    setMenu({ at: { x: anchor?.left ?? 24, y: (anchor?.top ?? 80) - 4 }, actions: newActions });
    return undefined;
  }

  // Phone Back closes the topmost overlay first.
  const layers = [viewing !== null, modal !== null, sheet !== null];
  useHistoryLayers("drive", layers.filter(Boolean).length, (depth) => {
    const open = layers.flatMap((on, index) => (on ? [index] : []));
    for (const index of open.slice(depth)) {
      if (index === 0) setViewing(null);
      if (index === 1) setModal(null);
      if (index === 2) setSheet(null);
    }
  });
  useEdgeSwipe(state.folders.length > 0, state.up);
  const pull = usePullToRefresh(scroller, state.refresh, coarse);
  const first = selected[0];
  useDriveShortcuts(
    {
      search: () => document.getElementById("drive-search")?.focus(),
      newFolder: () => state.canCreate && setModal({ kind: "folder" }),
      upload: () => state.canCreate && fileInput.current?.click(),
      rename: () => first && selected.length === 1 && place !== "trash" && handlers.rename(first),
      share: () => first && selected.length === 1 && place === "drive" && handlers.share(first),
      move: () => selected.length > 0 && state.canMove && handlers.move(selected),
      details: () => setDetailsOpen((open) => !open),
      toggleView: () => state.setView(state.view === "list" ? "grid" : "list"),
      trash: () => selected.length > 0 && (place === "trash" ? handlers.destroy(selected) : place !== "shared" && handlers.trash(selected)),
      selectAll: selection.all,
      clear: selection.clear,
      up: state.up,
      help: () => setModal({ kind: "shortcuts" }),
    },
    modal === null && viewing === null && sheet === null,
  );

  const viewerFiles = visible.filter((entry) => entry.kind === "file" && entry.state === "ready");
  const viewerIndex = viewerFiles.findIndex((entry) => entry.id === viewing);
  const quotaBlocked = billing.data?.uploadsAllowed === false;
  const settings = hubHref(activeLayout(), "/settings/billing");
  const sortBy = (key: SortKey) =>
    state.setSort(state.sort.key === key ? { key, descending: !state.sort.descending } : { key, descending: key !== "name" });
  const title = state.searching ? `Résultats pour « ${state.query} »` : place === "recent" ? placeTitle.recent : null;

  return (
    <AppShell
      product="drive"
      title={state.searching ? "Recherche" : here.name}
      mainId="drive-main"
      mainClassName="drive-main"
      primaryAction={{ label: "Nouveau", icon: "plus", onClick: openNew }}
      sidebar={
        <DriveSidebar
          place={place}
          folderId={state.parentId}
          canMove={state.canMove}
          dnd={dnd}
          onPlace={state.goPlace}
          onTreeOpen={(_entry, chain) => state.go({ place: "drive", folders: chain.flatMap((crumb) => (crumb.id ? [crumb.id] : [])) })}
        />
      }
      search={
        <div className="shell-searchbox drive-search">
          <Glyph name="search" />
          <label className="visually-hidden" htmlFor="drive-search">
            Rechercher dans Drive
          </label>
          <input
            id="drive-search"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder={place === "drive" || place === "recent" ? "Rechercher dans Drive" : `Rechercher dans ${placeTitle[place]}`}
            value={state.input}
            onChange={(event) => state.setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") state.setInput("");
            }}
          />
          {state.input && (
            <button type="button" aria-label="Effacer la recherche" onClick={() => state.setInput("")}>
              <Glyph name="close" />
            </button>
          )}
        </div>
      }
    >
      <div className={`drive-page esuno-mono${phone ? " has-bottom-nav" : ""}${detailsOpen && !phone ? " with-details" : ""}`}>
        <div className="drive-content">
          {selected.length > 0 && (
            <SelectionBar
              total={selected.length}
              primary={
                place === "trash"
                  ? [{ id: "restore", label: "Restaurer", icon: "restore" as const, onSelect: () => handlers.restore(selected) }]
                  : [
                      ...(first && selected.length === 1 && place !== "shared"
                        ? [{ id: "share", label: "Partager", icon: "share" as const, onSelect: () => handlers.share(first) }]
                        : []),
                      {
                        id: "download",
                        label: "Télécharger",
                        icon: "download" as const,
                        onSelect: () => (first && selected.length === 1 && first.kind === "file" ? handlers.download(first) : handlers.zip(selected)),
                      },
                      ...(place !== "shared"
                        ? [
                            { id: "move", label: "Déplacer", icon: "move" as const, disabled: !state.canMove, onSelect: () => handlers.move(selected) },
                            { id: "trash", label: "Placer dans la corbeille", icon: "trash" as const, onSelect: () => handlers.trash(selected) },
                          ]
                        : []),
                    ]
              }
              more={actionsOf(selected).filter((action) => !["share", "download", "zip", "move", "trash", "restore"].includes(action.id))}
              onClear={selection.clear}
              onAll={selection.all}
            />
          )}
          {(phone || selected.length === 0) && (
            <DriveHeader
              crumbs={state.crumbs}
              place={place}
              title={title}
              canMove={state.canMove}
              dnd={dnd}
              folderActions={state.canCreate ? newActions : []}
              headingRef={headingRef}
              onCrumb={(index) => state.go({ place, folders: state.folders.slice(0, index) })}
              onUp={state.up}
              filters={state.filters}
              onFilters={state.setFilters}
              sort={state.sort}
              onSort={state.setSort}
              view={state.view}
              onView={state.setView}
              details={detailsOpen}
              onDetails={() => setDetailsOpen(!detailsOpen)}
            />
          )}
          {quotaBlocked && (
            <output className="mono-banner drive-banner">
              <Glyph name="cloud" />
              {billing.data?.plan === "none"
                ? "Choisissez un forfait pour activer les importations et la réception des e-mails."
                : "Espace de stockage plein : les importations et la réception des e-mails sont suspendues. Rien n’est supprimé."}
              <a href={settings}>Forfait et stockage</a>
            </output>
          )}
          {uploads.quotaError && (
            <div className="mono-banner is-error drive-banner" role="alert">
              <Glyph name="alert" />
              Espace de stockage insuffisant : l’importation n’a pas pu aboutir.
              <a href={settings}>Libérer ou obtenir de l’espace</a>
            </div>
          )}
          {state.status.partial && (
            <p className="drive-partial">Votre Drive est volumineux : seule une partie a été parcourue pour ces résultats.</p>
          )}
          <div className="drive-scroll-frame">
            <PullIndicator indicator={pull} />
            <div
              ref={scroller}
              className={`drive-scroll${state.status.stale ? " is-stale" : ""}`}
              aria-busy={state.status.fetching}
            >
              <section aria-label="Fichiers" className="drive-panel">
                {state.status.pending ? (
                  <ListSkeleton view={state.view} />
                ) : state.status.error ? (
                  <EmptyState kind="error" onRetry={state.status.retry} />
                ) : visible.length === 0 ? (
                  <EmptyState
                    kind={state.query || state.filters.type || state.filters.date ? "search" : place}
                    canCreate={state.canCreate}
                    onUpload={() => fileInput.current?.click()}
                  />
                ) : (
                  <FileList
                    entries={visible}
                    view={state.view}
                    trash={place === "trash"}
                    phone={coarse}
                    selection={selection}
                    sort={state.sort}
                    onSort={sortBy}
                    location={state.locationOf}
                    scroller={scroller}
                    dnd={dnd}
                    canMove={state.canMove && !state.searching && place === "drive"}
                    pathIds={state.crumbs.map((crumb) => crumb.id)}
                    actions={(entry) => actionsOf(selection.has(entry.id) && selected.length > 1 ? selected : [entry])}
                    swipe={(entry) =>
                      place === "trash"
                        ? { end: { label: "Restaurer", icon: "restore", onCommit: () => handlers.restore([entry]) } }
                        : place === "shared"
                          ? {}
                          : { end: { label: "Corbeille", icon: "trash", danger: true, onCommit: () => handlers.trash([entry]) } }
                    }
                    onOpen={handlers.open}
                    onContext={(entry, at) =>
                      setMenu({ at, actions: actionsOf(selection.has(entry.id) && selected.length > 1 ? selected : [entry]) })
                    }
                    onSheet={(entry) => setSheet({ kind: "item", entry })}
                  />
                )}
              </section>
            </div>
          </div>
        </div>
        {detailsOpen && !phone && (
          <DetailsPane
            entry={selected.length === 1 ? (first ?? null) : null}
            place={place}
            location={first ? (state.locationOf?.(first) ?? here.name) : here.name}
            selectedCount={selected.length}
            onShare={handlers.share}
            onClose={() => setDetailsOpen(false)}
          />
        )}
        {phone && <BottomNav place={place} onPlace={state.goPlace} />}
        <input ref={fileInput} className="visually-hidden" type="file" multiple tabIndex={-1} aria-label="Choisir des fichiers à importer" onChange={(event) => { pick(event.target.files); event.target.value = ""; }} />
        <input
          ref={(node) => {
            folderInput.current = node;
            node?.setAttribute("webkitdirectory", "");
          }}
          className="visually-hidden"
          type="file"
          tabIndex={-1}
          aria-label="Choisir un dossier à importer"
          onChange={(event) => { pick(event.target.files, true); event.target.value = ""; }}
        />
        <input ref={cameraInput} className="visually-hidden" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-label="Prendre une photo à importer" onChange={(event) => { pick(event.target.files); event.target.value = ""; }} />
        {dnd.overlay && modal === null && (
          <div className={`drive-drop-overlay${dnd.overlayRefused ? " refused" : ""}`} aria-hidden="true">
            <div className="drive-drop-card">
              <Glyph name="upload" size={28} />
              <strong>{dnd.overlay}</strong>
              <span>Les dossiers conservent leur arborescence.</span>
            </div>
          </div>
        )}
        <UploadPanel uploads={uploads} />
      </div>
      <PointMenu at={menu?.at ?? null} actions={menu?.actions ?? []} onClose={() => setMenu(null)} />
      <ConflictDialog conflict={uploads.conflict} />
      <DriveModals modal={modal} state={state} actions={actions} focusAfter={focusAfter} onClose={() => setModal(null)} />
      <DriveSheets
        sheet={sheet}
        state={state}
        actions={actionsOf}
        newActions={newActions}
        onShare={handlers.share}
        onClose={() => setSheet(null)}
      />
      {viewerIndex >= 0 && (
        <Viewer
          files={viewerFiles}
          index={viewerIndex}
          onIndex={(next) => {
            const target = viewerFiles[next];
            if (!target) return;
            setViewing(target.id);
            selection.set([target.id]);
          }}
          onClose={() => setViewing(null)}
          onDownload={handlers.download}
          onShare={(target) => {
            if (target.state !== "ready") return;
            setViewing(null);
            handlers.share(target);
          }}
        />
      )}
    </AppShell>
  );
}
