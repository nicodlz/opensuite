import * as React from "react";
import { useRef, type DragEvent as ReactDragEvent, type MouseEvent } from "react";
import { MoreMenu, type MenuAction } from "../ui/action-menu.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { SwipeRow, type SwipeAction } from "../ui/gestures/swipe-row.tsx";
import type { DropHandlers } from "./drop.ts";
import {
  category,
  categoryLabel,
  formatBytes,
  shortDate,
  type DriveEntry,
} from "./model.ts";
import { FileIcon, Thumbnail } from "./thumbs.tsx";

export type EntryProps = {
  entry: DriveEntry;
  index: number;
  selected: boolean;
  selecting: boolean;
  trash: boolean;
  phone: boolean;
  location: string | null;
  className: string;
  draggable: boolean;
  drop: DropHandlers | null;
  actions: () => MenuAction[];
  swipe: { start?: SwipeAction | undefined; end?: SwipeAction | undefined };
  onActivate: (entry: DriveEntry, event: MouseEvent, touch: boolean) => void;
  onOpen: (entry: DriveEntry) => void;
  onToggle: (entry: DriveEntry) => void;
  onContext: (entry: DriveEntry, at: { x: number; y: number }) => void;
  onSheet: (entry: DriveEntry) => void;
  onDragStart: (event: ReactDragEvent<HTMLElement>, entry: DriveEntry) => void;
  onDragEnd: () => void;
};

const stateLabel = (entry: DriveEntry) =>
  entry.state === "ready" ? "" : ", importation en cours";
export const entryLabel = (entry: DriveEntry) =>
  `${entry.name}, ${entry.kind === "folder" ? "dossier" : "fichier"}${stateLabel(entry)}`;

function Menu({ props }: { props: EntryProps }) {
  const label = `Plus d’actions pour ${props.entry.name}`;
  if (props.phone)
    return (
      <button
        type="button"
        className="mono-icon-button drive-more"
        aria-label={label}
        data-no-long-press
        onClick={() => props.onSheet(props.entry)}
      >
        <Glyph name="moreVert" />
      </button>
    );
  return <MoreMenu label={label} actions={props.actions()} className="mono-icon-button drive-more" />;
}

/** Hooks a row's main button to mouse, touch and keyboard conventions. */
function useMain(props: EntryProps) {
  const touch = useRef(false);
  return {
    onPointerDown: (event: React.PointerEvent) => {
      touch.current = event.pointerType !== "mouse";
    },
    onClick: (event: MouseEvent) => props.onActivate(props.entry, event, touch.current),
    onDoubleClick: () => {
      if (!touch.current) props.onOpen(props.entry);
    },
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        props.onOpen(props.entry);
      }
    },
    onContextMenu: (event: MouseEvent) => {
      if (touch.current || props.phone) return;
      event.preventDefault();
      props.onContext(props.entry, { x: event.clientX, y: event.clientY });
    },
  };
}

function Check({ props }: { props: EntryProps }) {
  return (
    <input
      type="checkbox"
      className="drive-check"
      checked={props.selected}
      aria-label={`Sélectionner ${props.entry.name}`}
      data-no-long-press
      onChange={() => props.onToggle(props.entry)}
    />
  );
}

/** One line of the list view. */
export function EntryRow(props: EntryProps) {
  const { entry, selected, trash } = props;
  const main = useMain(props);
  const meta =
    entry.kind === "folder"
      ? categoryLabel.folder
      : `${shortDate(entry.createdAt)} · ${formatBytes(entry.size)}`;
  return (
    <SwipeRow
      start={props.swipe.start}
      end={props.swipe.end}
      disabled={!props.phone || props.selecting}
      className={`drive-row${selected ? " selected" : ""}${props.className}`}
      data-index={props.index}
      data-entry-id={entry.id}
      draggable={props.draggable}
      onDragStart={(event) => props.onDragStart(event, entry)}
      onDragEnd={props.onDragEnd}
      {...props.drop}
    >
      <div className="drive-row-inner">
        <Check props={props} />
        <button
          type="button"
          className="drive-item-main"
          aria-pressed={selected}
          aria-label={entryLabel(entry)}
          {...main}
        >
          <span className="drive-row-icon">
            {/* The icon stays mounted: a touch that started on it must end on it. */}
            <FileIcon entry={entry} trash={trash} />
            {props.phone && (
              <span className="drive-selected-mark" hidden={!selected}>
                <Glyph name="check" size={20} />
              </span>
            )}
          </span>
          <span className="drive-row-name">
            <span className="drive-name-text">{entry.name}</span>
            <small className="drive-row-meta">
              {props.location ? `${props.location} · ` : ""}
              {entry.state === "ready" ? meta : "Importation en cours…"}
            </small>
          </span>
          <span className="drive-cell drive-cell-location">{props.location ?? ""}</span>
          <span className="drive-cell drive-cell-date">{shortDate(entry.createdAt)}</span>
          <span className="drive-cell drive-cell-size">
            {entry.kind === "folder" ? "—" : formatBytes(entry.size)}
          </span>
        </button>
        <Menu props={props} />
      </div>
    </SwipeRow>
  );
}

/** One tile of the grid view: folders are compact, files show a preview. */
export function EntryTile(props: EntryProps) {
  const { entry, selected, trash } = props;
  const main = useMain(props);
  const folder = entry.kind === "folder";
  return (
    <div
      className={`drive-tile${folder ? " is-folder" : ""}${selected ? " selected" : ""}${props.className}`}
      data-index={props.index}
      data-entry-id={entry.id}
      draggable={props.draggable}
      onDragStart={(event) => props.onDragStart(event, entry)}
      onDragEnd={props.onDragEnd}
      {...props.drop}
    >
      <Check props={props} />
      <button
        type="button"
        className="drive-item-main"
        aria-pressed={selected}
        aria-label={entryLabel(entry)}
        {...main}
      >
        {!folder && <Thumbnail entry={entry} trash={trash} />}
        <span className="drive-tile-name">
          <span className="drive-tile-icon">
            <FileIcon entry={{ ...entry, contentType: folder ? null : entry.contentType }} trash />
            {props.phone && (
              <span className="drive-selected-mark small" hidden={!selected}>
                <Glyph name="check" size={16} />
              </span>
            )}
          </span>
          <span className="drive-name-text">{entry.name}</span>
        </span>
        {!folder && (
          <small className="drive-tile-meta">
            {props.location ?? `${categoryLabel[category(entry)]} · ${formatBytes(entry.size)}`}
          </small>
        )}
      </button>
      <Menu props={props} />
    </div>
  );
}
