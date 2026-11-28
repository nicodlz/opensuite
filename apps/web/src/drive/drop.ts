import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from "react";
import {
  checkMove,
  decodeItems,
  dragKind,
  DRIVE_ITEMS_TYPE,
  encodeItems,
  moveRefusal,
  type DraggedItem,
  type DropSource,
} from "./dnd.ts";
import { count, type DriveEntry } from "./model.ts";
import type { Crumb } from "./queries.ts";

/** A folder (or the trash) that accepts drops. `path` lists folder ids from the root. */
export type DropTarget = {
  key: string;
  id: string | null;
  name: string;
  path: (string | null)[];
  files: boolean;
  items: boolean;
  trash?: boolean;
};
export type DropHandlers = {
  onDragOver: (event: ReactDragEvent<HTMLElement>) => void;
  onDragLeave: (event: ReactDragEvent<HTMLElement>) => void;
  onDrop: (event: ReactDragEvent<HTMLElement>) => void;
};
export type Dnd = ReturnType<typeof useDriveDnd>;

export function sources(transfer: DataTransfer): DropSource[] {
  const items = Array.from(transfer.items).filter((item) => item.kind === "file");
  // Entries must be read during the drop event; the list is emptied afterwards.
  return items.length > 0
    ? items.map((item) => ({ entry: item.webkitGetAsEntry(), file: item.getAsFile() }))
    : Array.from(transfer.files).map((file) => ({ entry: null, file }));
}

/**
 * Desktop drag and drop: files from the computer upload where they are
 * dropped (the page or a folder), Drive items move onto folders or the
 * trash. Everything stays possible with buttons and the Move dialog.
 */
export function useDriveDnd(options: {
  blocked: boolean;
  canDropHere: boolean;
  here: Crumb;
  onUpload: (dropped: DropSource[], target: Crumb, label: string) => void;
  onMove: (items: DraggedItem[], target: Crumb) => void;
  onTrash: (items: DraggedItem[]) => void;
  say: (message: string) => void;
}) {
  const [fileDrag, setFileDrag] = useState(false);
  const [hover, setHover] = useState<{ key: string; valid: boolean; name: string } | null>(null);
  const [draggingIds, setDraggingIds] = useState<string[]>([]);
  const dragging = useRef<DraggedItem[] | null>(null);
  const depth = useRef(0);

  function evaluate(target: DropTarget, types: readonly string[]) {
    const kind = dragKind(types);
    if (options.blocked || !kind) return "none";
    if (kind === "files") return target.files ? "copy" : "none";
    if (!target.items) return "none";
    const items = dragging.current;
    if (!items || target.trash) return "move";
    return checkMove(items, target.id, target.path).ok ? "move" : "none";
  }
  function endDrag() {
    dragging.current = null;
    setDraggingIds([]);
    setHover(null);
  }
  function targetProps(target: DropTarget): DropHandlers {
    return {
      onDragOver: (event) => {
        if (!dragKind(event.dataTransfer.types)) return;
        const effect = evaluate(target, event.dataTransfer.types);
        event.preventDefault();
        event.dataTransfer.dropEffect = effect;
        const valid = effect !== "none";
        setHover((current) =>
          current?.key === target.key && current.valid === valid
            ? current
            : { key: target.key, valid, name: target.name },
        );
      },
      onDragLeave: (event) => {
        const related = event.relatedTarget;
        if (related instanceof Node && event.currentTarget.contains(related)) return;
        setHover((current) => (current?.key === target.key ? null : current));
      },
      onDrop: (event) => {
        const kind = dragKind(event.dataTransfer.types);
        if (!kind) return;
        event.preventDefault();
        setHover(null);
        if (evaluate(target, event.dataTransfer.types) === "none") {
          const items = dragging.current;
          const check = kind === "items" && items ? checkMove(items, target.id, target.path) : null;
          options.say(
            check && !check.ok
              ? moveRefusal(check.reason)
              : target.trash
                ? "Impossible d’importer des fichiers dans la corbeille."
                : "Impossible de déposer ces éléments ici.",
          );
          endDrag();
          return;
        }
        if (kind === "files") {
          options.onUpload(sources(event.dataTransfer), target, target.name);
          return;
        }
        const items = dragging.current ?? decodeItems(event.dataTransfer.getData(DRIVE_ITEMS_TYPE));
        endDrag();
        if (target.trash) return options.onTrash(items);
        const check = checkMove(items, target.id, target.path);
        if (!check.ok) options.say(moveRefusal(check.reason));
        else options.onMove(check.items, target);
      },
    };
  }
  function highlight(key: string) {
    if (hover?.key !== key) return "";
    return hover.valid ? " drop-target" : " drop-refused";
  }
  function startDrag(event: ReactDragEvent<HTMLElement>, group: DriveEntry[]) {
    const ready = group.filter((item) => item.state === "ready");
    const [first] = ready;
    if (!first) {
      event.preventDefault();
      return;
    }
    dragging.current = ready;
    setDraggingIds(ready.map((item) => item.id));
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(DRIVE_ITEMS_TYPE, encodeItems(ready));
    const ghost = document.createElement("div");
    ghost.className = "drive-drag-image";
    const label = document.createElement("span");
    label.textContent = ready.length === 1 ? first.name : count(ready.length, "élément");
    const badge = document.createElement("strong");
    badge.textContent = String(ready.length);
    ghost.append(badge, label);
    document.body.append(ghost);
    event.dataTransfer.setDragImage(ghost, 20, 20);
    setTimeout(() => ghost.remove(), 0);
  }

  const onWindowDrag = useEffectEvent((event: DragEvent) => {
    if (event.type === "dragend") return endDrag();
    const data = event.dataTransfer;
    if (dragKind(data?.types) !== "files" || !data) {
      if (event.type === "drop") {
        depth.current = 0;
        setFileDrag(false);
        setHover(null);
      }
      return undefined;
    }
    if (event.type === "dragenter") {
      depth.current += 1;
      if (depth.current === 1) setFileDrag(true);
    } else if (event.type === "dragleave") {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) {
        setFileDrag(false);
        setHover(null);
      }
    } else if (event.type === "dragover") {
      if (event.defaultPrevented) return undefined;
      event.preventDefault();
      data.dropEffect = options.canDropHere && !options.blocked ? "copy" : "none";
      setHover(null);
    } else if (event.type === "drop") {
      depth.current = 0;
      setFileDrag(false);
      if (event.defaultPrevented) return undefined;
      event.preventDefault();
      setHover(null);
      if (options.blocked) return undefined;
      if (options.canDropHere) options.onUpload(sources(data), options.here, options.here.name);
      else options.say(`Impossible d’importer des fichiers dans « ${options.here.name} ».`);
    }
    return undefined;
  });
  useEffect(() => {
    const listener = (event: DragEvent) => onWindowDrag(event);
    const types = ["dragenter", "dragover", "dragleave", "drop", "dragend"] as const;
    for (const type of types) window.addEventListener(type, listener);
    return () => {
      for (const type of types) window.removeEventListener(type, listener);
    };
  }, []);

  const overlay = !fileDrag
    ? null
    : hover
      ? hover.valid
        ? `Déposez les fichiers pour les importer dans « ${hover.name} »`
        : "Impossible d’importer ici"
      : options.canDropHere
        ? `Déposez les fichiers pour les importer dans « ${options.here.name} »`
        : `Impossible d’importer dans « ${options.here.name} »`;
  return {
    targetProps,
    highlight,
    startDrag,
    endDrag,
    draggingIds,
    overlay,
    overlayRefused: fileDrag && !options.canDropHere && !hover?.valid,
  };
}
