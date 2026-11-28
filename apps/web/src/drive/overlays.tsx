import * as React from "react";
import type { MenuAction } from "../ui/action-menu.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { BottomSheet, SheetActions } from "../ui/sheet.tsx";
import type { DriveActions } from "./actions.ts";
import { DetailsContent } from "./details.tsx";
import { DeleteDialog, MoveDialog, NameDialog, ShortcutsDialog } from "./dialogs.tsx";
import type { DriveState } from "./drive-state.ts";
import { count, type DriveEntry } from "./model.ts";
import { ShareDialog } from "./share-dialog.tsx";
import { FileIcon } from "./thumbs.tsx";

export type Modal =
  | { kind: "folder" }
  | { kind: "rename"; entry: DriveEntry }
  | { kind: "move"; entries: DriveEntry[] }
  | { kind: "delete"; entries: DriveEntry[] }
  | { kind: "share"; entry: DriveEntry }
  | { kind: "shortcuts" };
export type Sheet =
  | { kind: "item"; entry: DriveEntry }
  | { kind: "new" }
  | { kind: "details"; entry: DriveEntry }
  | { kind: "selection"; entries: DriveEntry[] };

export function DriveModals({
  modal,
  state,
  actions,
  focusAfter,
  onClose,
}: {
  modal: Modal | null;
  state: DriveState;
  actions: DriveActions;
  focusAfter: (target: () => HTMLElement | null) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={modal !== null} onOpenChange={(open) => !open && onClose()}>
      {modal?.kind === "folder" && (
        <NameDialog
          mode="folder"
          initial="Dossier sans titre"
          onSubmit={async (name) => {
            await actions.createFolder(name, state.parentId);
            onClose();
          }}
        />
      )}
      {modal?.kind === "rename" && (
        <NameDialog
          mode="rename"
          initial={modal.entry.name}
          onSubmit={async (name) => {
            onClose();
            await actions.rename(modal.entry, name, ["drive", "list", state.scope, state.parentId]);
          }}
        />
      )}
      {modal?.kind === "move" && (
        <MoveDialog
          entries={modal.entries}
          onMove={(target, entries) => {
            onClose();
            void actions.moveItems(entries, target, state.all);
          }}
        />
      )}
      {modal?.kind === "delete" && (
        <DeleteDialog
          entries={modal.entries}
          onCancel={onClose}
          onDelete={async () => {
            const ok = await actions.deleteItems(modal.entries);
            if (ok) onClose();
            return ok;
          }}
        />
      )}
      {modal?.kind === "share" && <ShareDialog entry={modal.entry} focusAfter={focusAfter} />}
      {modal?.kind === "shortcuts" && <ShortcutsDialog />}
    </Dialog>
  );
}

export function DriveSheets({
  sheet,
  state,
  actions,
  newActions,
  onShare,
  onClose,
}: {
  sheet: Sheet | null;
  state: DriveState;
  actions: (entries: DriveEntry[]) => MenuAction[];
  newActions: MenuAction[];
  onShare: (entry: DriveEntry) => void;
  onClose: () => void;
}) {
  const open = sheet !== null;
  const change = (next: boolean) => !next && onClose();
  if (sheet?.kind === "new")
    return (
      <BottomSheet open={open} onOpenChange={change} title="Nouveau">
        <SheetActions actions={newActions} onDone={onClose} />
      </BottomSheet>
    );
  if (sheet?.kind === "details")
    return (
      <BottomSheet open={open} onOpenChange={change} title={`Informations sur ${sheet.entry.name}`}>
        <DetailsContent
          entry={sheet.entry}
          place={state.place}
          location={state.locationOf?.(sheet.entry) ?? state.here.name}
          selectedCount={1}
          onShare={(entry) => {
            onClose();
            onShare(entry);
          }}
        />
      </BottomSheet>
    );
  if (sheet?.kind === "item")
    return (
      <BottomSheet
        open={open}
        onOpenChange={change}
        title={sheet.entry.name}
        header={
          <span className="drive-sheet-head">
            <FileIcon entry={sheet.entry} trash={state.place === "trash"} />
            <strong>{sheet.entry.name}</strong>
          </span>
        }
      >
        <SheetActions actions={actions([sheet.entry])} onDone={onClose} />
      </BottomSheet>
    );
  if (sheet?.kind === "selection")
    return (
      <BottomSheet open={open} onOpenChange={change} title={count(sheet.entries.length, "élément sélectionné", "éléments sélectionnés")}>
        <SheetActions actions={actions(sheet.entries)} onDone={onClose} />
      </BottomSheet>
    );
  return null;
}
