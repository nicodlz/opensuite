import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { billingQuery } from "../billing/client.ts";
import { activeLayout, hubHref } from "../origins.ts";
import { Glyph, type GlyphName } from "../ui/glyphs.tsx";
import type { Dnd, DropTarget } from "./drop.ts";
import { placeTitle, type Place } from "./location.ts";
import { formatBytes, sortEntries, type DriveEntry } from "./model.ts";
import { listQuery, type Crumb } from "./queries.ts";

const folders = (list: DriveEntry[]) =>
  sortEntries(list).filter(
    (entry) => entry.kind === "folder" && entry.state === "ready",
  );

/** Folders of My Drive, expandable, as in the Google Drive sidebar. */
export function FolderTree({
  parentId,
  depth,
  chain,
  selected,
  onOpen,
  excluded,
  dnd,
}: {
  parentId: string | null;
  depth: number;
  chain: Crumb[];
  selected: string | null;
  onOpen: (entry: DriveEntry, chain: Crumb[]) => void;
  excluded?: ReadonlySet<string> | undefined;
  dnd?: Dnd | undefined;
}) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const query = useQuery({ ...listQuery("drive", parentId), select: folders });
  if (query.isError)
    return <p className="drive-tree-error">Dossiers indisponibles</p>;
  return (
    <ul className="drive-tree" role={depth === 0 ? "tree" : "group"}>
      {(query.data ?? [])
        .filter((entry) => !excluded?.has(entry.id))
        .map((entry) => {
          const open = expanded.includes(entry.id);
          const nodeChain = [...chain, { id: entry.id, name: entry.name }];
          const key = `tree:${entry.id}`;
          const target: DropTarget = {
            key,
            id: entry.id,
            name: entry.name,
            path: [null, ...nodeChain.map((crumb) => crumb.id)],
            files: true,
            items: true,
          };
          return (
            <li key={entry.id} role="treeitem" aria-expanded={open} aria-selected={selected === entry.id}>
              <div
                className={`drive-tree-row${selected === entry.id ? " active" : ""}${dnd?.highlight(key) ?? ""}`}
                style={{ paddingLeft: `${depth * 16 + 4}px` }}
                {...dnd?.targetProps(target)}
              >
                <button
                  type="button"
                  className="drive-tree-toggle"
                  aria-label={`${open ? "Replier" : "Déplier"} ${entry.name}`}
                  onClick={() =>
                    setExpanded((current) =>
                      open
                        ? current.filter((id) => id !== entry.id)
                        : [...current, entry.id],
                    )
                  }
                >
                  <Glyph name={open ? "chevronDown" : "chevronRight"} size={16} />
                </button>
                <button
                  type="button"
                  className="drive-tree-name"
                  data-nav
                  aria-current={selected === entry.id ? "location" : undefined}
                  onClick={() => onOpen(entry, nodeChain)}
                >
                  <Glyph name="folder" size={18} filled={selected === entry.id} />
                  <span>{entry.name}</span>
                </button>
              </div>
              {open && depth < 20 && (
                <FolderTree
                  parentId={entry.id}
                  depth={depth + 1}
                  chain={nodeChain}
                  selected={selected}
                  onOpen={onOpen}
                  excluded={excluded}
                  dnd={dnd}
                />
              )}
            </li>
          );
        })}
    </ul>
  );
}

const nav: { place: Place; icon: GlyphName }[] = [
  { place: "drive", icon: "folder" },
  { place: "recent", icon: "clock" },
  { place: "shared", icon: "people" },
  { place: "trash", icon: "trash" },
];

/** Storage used by Drive and Mail, with the plan's quota when it has one. */
export function StorageMeter() {
  const overview = useQuery(billingQuery);
  const storage = overview.data?.storage;
  const href = hubHref(activeLayout(), "/settings/billing");
  if (!storage?.measured)
    return (
      <div className="drive-storage">
        <span className="drive-storage-title">
          <Glyph name="cloud" /> Stockage
        </span>
        <small>{overview.isPending ? "Calcul en cours…" : "Utilisation momentanément indisponible"}</small>
        <a className="drive-storage-link" href={href}>
          Forfait et stockage
        </a>
      </div>
    );
  const quota = storage.quotaBytes;
  const share = quota ? Math.min(1, storage.usedBytes / quota) : null;
  return (
    <div className="drive-storage">
      <span className="drive-storage-title">
        <Glyph name="cloud" /> Stockage{share !== null && share > 0.9 ? " (presque plein)" : ""}
      </span>
      {share !== null && (
        <div className={`drive-storage-bar${share > 0.9 ? " is-full" : ""}`} aria-hidden="true">
          <span style={{ width: `${share * 100}%` }} />
        </div>
      )}
      <small>
        {formatBytes(storage.usedBytes)} utilisés
        {quota !== null ? ` sur ${formatBytes(quota)}` : ""}
      </small>
      <small className="drive-storage-split">
        Drive {formatBytes(storage.driveBytes)} · Mail {formatBytes(storage.mailBytes)}
      </small>
      <a className="drive-storage-link" href={href}>
        Obtenir plus d’espace
      </a>
    </div>
  );
}

export function DriveSidebar({
  place,
  folderId,
  canMove,
  dnd,
  onPlace,
  onTreeOpen,
}: {
  place: Place;
  folderId: string | null;
  canMove: boolean;
  dnd: Dnd;
  onPlace: (place: Place) => void;
  onTreeOpen: (entry: DriveEntry, chain: Crumb[]) => void;
}) {
  const targets: Partial<Record<Place, DropTarget>> = {
    drive: { key: "nav:drive", id: null, name: placeTitle.drive, path: [null], files: true, items: canMove },
    trash: { key: "nav:trash", id: null, name: placeTitle.trash, path: [], files: false, items: canMove, trash: true },
  };
  return (
    <>
      <nav aria-label="Navigation Drive" className="drive-navigation">
        {nav.map((item) => {
          const target = targets[item.place];
          const active = place === item.place;
          return (
            <button
              key={item.place}
              type="button"
              data-nav
              className={`shell-nav-item${active ? " active" : ""}${target ? dnd.highlight(target.key) : ""}`}
              aria-current={active ? "page" : undefined}
              onClick={() => onPlace(item.place)}
              {...(target ? dnd.targetProps(target) : {})}
            >
              <Glyph name={item.icon} filled={active && item.place === "drive"} />
              <span className="shell-nav-label">{placeTitle[item.place]}</span>
            </button>
          );
        })}
      </nav>
      <p className="shell-nav-heading">Dossiers</p>
      <div className="drive-sidebar-tree">
        <FolderTree
          parentId={null}
          depth={0}
          chain={[]}
          selected={place === "drive" ? folderId : null}
          onOpen={onTreeOpen}
          dnd={dnd}
        />
      </div>
      <StorageMeter />
    </>
  );
}

/** Phone navigation between the four places, as in the Drive app. */
export function BottomNav({
  place,
  onPlace,
}: {
  place: Place;
  onPlace: (place: Place) => void;
}) {
  const labels: Record<Place, string> = {
    drive: "Fichiers",
    recent: "Récents",
    shared: "Partagés",
    trash: "Corbeille",
  };
  return (
    <nav className="drive-bottom-nav" aria-label="Sections de Drive">
      {nav.map((item) => {
        const active = place === item.place;
        return (
          <button
            key={item.place}
            type="button"
            className={active ? "active" : ""}
            aria-current={active ? "page" : undefined}
            onClick={() => onPlace(item.place)}
          >
            <span className="drive-bottom-icon">
              <Glyph name={item.icon} filled={active && item.place === "drive"} size={22} />
            </span>
            <span>{labels[item.place]}</span>
          </button>
        );
      })}
    </nav>
  );
}
