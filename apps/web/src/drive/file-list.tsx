import * as React from "react";
import { useEffect, useRef, type RefObject } from "react";
import type { MenuAction } from "../ui/action-menu.tsx";
import { pressedRecently, useLongPressSelect } from "../ui/gestures/long-press.ts";
import type { SwipeAction } from "../ui/gestures/swipe-row.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import type { Selection } from "../ui/selection.ts";
import { useVirtualWindow } from "../ui/virtual.ts";
import type { Dnd } from "./drop.ts";
import { EntryRow, EntryTile, type EntryProps } from "./entry-row.tsx";
import type { DriveEntry, Sort, SortKey } from "./model.ts";

export const ROW_HEIGHT = { desktop: 48, phone: 64 };

export type ListProps = {
  entries: DriveEntry[];
  view: "list" | "grid";
  trash: boolean;
  phone: boolean;
  selection: Selection;
  sort: Sort;
  onSort: (key: SortKey) => void;
  location: ((entry: DriveEntry) => string | null) | null;
  scroller: RefObject<HTMLElement | null>;
  dnd: Dnd;
  canMove: boolean;
  /** Folder ids from the root to the current folder, for drop checks. */
  pathIds: (string | null)[];
  actions: (entry: DriveEntry) => MenuAction[];
  swipe: (entry: DriveEntry) => { start?: SwipeAction; end?: SwipeAction };
  onOpen: (entry: DriveEntry) => void;
  onContext: (entry: DriveEntry, at: { x: number; y: number }) => void;
  onSheet: (entry: DriveEntry) => void;
};

function SortHeader({
  label,
  column,
  sort,
  onSort,
  className,
}: {
  label: string;
  column: SortKey;
  sort: Sort;
  onSort: (key: SortKey) => void;
  className: string;
}) {
  const active = sort.key === column;
  return (
    <button
      type="button"
      className={`drive-sort${active ? " active" : ""} ${className}`}
      aria-label={`Trier par ${label.toLowerCase()}${active ? (sort.descending ? ", ordre décroissant" : ", ordre croissant") : ""}`}
      onClick={() => onSort(column)}
    >
      {label}
      {active && <Glyph name={sort.descending ? "arrowDown" : "arrowUp"} size={16} />}
    </button>
  );
}

/** Moves focus between rows with the arrow keys, Shift extending the selection. */
function onArrows(props: ListProps, event: KeyboardEvent) {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.matches(".drive-item-main")) return;
  const row = target.closest<HTMLElement>("[data-index]");
  const index = Number(row?.dataset["index"] ?? -1);
  const columns =
    props.view === "grid"
      ? Math.max(
          1,
          Math.round(
            (row?.parentElement?.clientWidth ?? 1) / Math.max(1, row?.offsetWidth ?? 1),
          ),
        )
      : 1;
  const step: Record<string, number> = {
    ArrowDown: columns,
    ArrowUp: -columns,
    ...(props.view === "grid" ? { ArrowRight: 1, ArrowLeft: -1 } : {}),
    Home: -index,
    End: props.entries.length - 1 - index,
  };
  const delta = step[event.key];
  if (delta === undefined) return;
  const next = Math.min(props.entries.length - 1, Math.max(0, index + delta));
  const entry = props.entries[next];
  if (!entry) return;
  event.preventDefault();
  if (event.shiftKey) props.selection.choose(entry.id, { shiftKey: true, ctrlKey: false, metaKey: false });
  const focus = () =>
    document
      .querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(entry.id)}"] .drive-item-main`)
      ?.focus();
  const element = document.querySelector(`[data-entry-id="${CSS.escape(entry.id)}"]`);
  if (element) {
    element.scrollIntoView({ block: "nearest" });
    focus();
    return;
  }
  const scroller = props.scroller.current;
  if (scroller)
    scroller.scrollTop += delta * (props.phone ? ROW_HEIGHT.phone : ROW_HEIGHT.desktop);
  requestAnimationFrame(() => requestAnimationFrame(focus));
}

export function FileList(props: ListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  // Stays the same element when the view changes, for listeners.
  const rootRef = useRef<HTMLDivElement>(null);
  const { entries, selection, view, phone } = props;
  const rowHeight = phone ? ROW_HEIGHT.phone : ROW_HEIGHT.desktop;
  const slice = useVirtualWindow(props.scroller, listRef, {
    count: view === "list" ? entries.length : 0,
    columns: 1,
    rowHeight,
  });
  useLongPressSelect(rootRef, props.scroller, {
    onLongPress: (index) => {
      const entry = entries[index];
      if (entry) selection.press(entry.id);
    },
    onRange: (_anchor, index) => {
      const entry = entries[index];
      if (entry) selection.drag(entry.id);
    },
  });
  const selecting = selection.ids.length > 0;
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  useEffect(() => {
    const element = rootRef.current;
    if (!element) return undefined;
    const keys = (event: KeyboardEvent) => onArrows(latest.current, event);
    element.addEventListener("keydown", keys);
    return () => element.removeEventListener("keydown", keys);
  }, []);
  function propsFor(entry: DriveEntry, index: number): EntryProps {
    const folder = entry.kind === "folder" && entry.state === "ready" && !props.trash;
    const key = `item:${entry.id}`;
    return {
      entry,
      index,
      selected: selection.has(entry.id),
      selecting,
      trash: props.trash,
      phone,
      location: props.location?.(entry) ?? null,
      className: `${props.dnd.draggingIds.includes(entry.id) ? " dragging" : ""}${props.dnd.highlight(key)}`,
      draggable: props.canMove && !phone && entry.state === "ready",
      drop: folder
        ? props.dnd.targetProps({
            key,
            id: entry.id,
            name: entry.name,
            path: [...props.pathIds, entry.id],
            files: true,
            items: props.canMove,
          })
        : null,
      actions: () => props.actions(entry),
      swipe: props.swipe(entry),
      onActivate: (target, event, touch) => {
        if (pressedRecently()) return;
        if (touch && (phone || selecting)) {
          if (selecting) selection.toggle(target.id);
          else props.onOpen(target);
          return;
        }
        selection.choose(target.id, event);
      },
      onOpen: props.onOpen,
      onToggle: (target) => selection.toggle(target.id),
      onContext: (target, at) => {
        if (!selection.has(target.id)) selection.set([target.id]);
        props.onContext(target, at);
      },
      onSheet: props.onSheet,
      onDragStart: (event, target) => {
        if (!selection.has(target.id)) selection.set([target.id]);
        props.dnd.startDrag(
          event,
          selection.has(target.id) ? entries.filter((item) => selection.has(item.id)) : [target],
        );
      },
      onDragEnd: props.dnd.endDrag,
    };
  }
  if (view === "grid") {
    const order = new Map(entries.map((entry, index) => [entry.id, index]));
    const folders = entries.filter((entry) => entry.kind === "folder");
    const files = entries.filter((entry) => entry.kind !== "folder");
    return (
      <div ref={rootRef} className="drive-files">
      <div
        ref={listRef}
        className={`drive-grid${selecting ? " is-selecting" : ""}`}
      >
        {folders.length > 0 && (
          <>
            <h2 className="drive-section-title">Dossiers</h2>
            <div className="drive-tiles is-folders">
              {folders.map((entry) => (
                <EntryTile key={entry.id} {...propsFor(entry, order.get(entry.id) ?? 0)} />
              ))}
            </div>
          </>
        )}
        {files.length > 0 && (
          <>
            <h2 className="drive-section-title">Fichiers</h2>
            <div className="drive-tiles">
              {files.map((entry) => (
                <EntryTile key={entry.id} {...propsFor(entry, order.get(entry.id) ?? 0)} />
              ))}
            </div>
          </>
        )}
      </div>
      </div>
    );
  }
  return (
    <div ref={rootRef} className="drive-files">
    <div className={`drive-list${selecting ? " is-selecting" : ""}${props.location ? " has-location" : ""}`}>
      <div className="drive-list-head">
        <span className="drive-list-check" />
        <SortHeader label="Nom" column="name" sort={props.sort} onSort={props.onSort} className="drive-head-name" />
        {props.location && <span className="drive-cell drive-cell-location">Emplacement</span>}
        <SortHeader label="Date d’ajout" column="created" sort={props.sort} onSort={props.onSort} className="drive-cell drive-cell-date" />
        <SortHeader label="Taille" column="size" sort={props.sort} onSort={props.onSort} className="drive-cell drive-cell-size" />
        <span className="drive-list-more" />
      </div>
      <div
        ref={listRef}
        className="drive-rows"
        style={{ paddingTop: slice.before, paddingBottom: slice.after }}
      >
        {entries.slice(slice.start, slice.end).map((entry, offset) => (
          <EntryRow key={entry.id} {...propsFor(entry, slice.start + offset)} />
        ))}
      </div>
    </div>
    </div>
  );
}
