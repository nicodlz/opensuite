import type { MenuAction } from "../ui/action-menu.tsx";
import type { Place } from "./location.ts";
import type { DriveEntry } from "./model.ts";

export type ItemHandlers = {
  open: (entry: DriveEntry) => void;
  share: (entry: DriveEntry) => void;
  copyLink: (entry: DriveEntry) => void;
  download: (entry: DriveEntry) => void;
  zip: (entries: DriveEntry[]) => void;
  rename: (entry: DriveEntry) => void;
  move: (entries: DriveEntry[]) => void;
  details: (entry: DriveEntry) => void;
  trash: (entries: DriveEntry[]) => void;
  restore: (entries: DriveEntry[]) => void;
  destroy: (entries: DriveEntry[]) => void;
};

/**
 * The actions offered for `entries` in a place, in Google Drive's order.
 * The same list feeds the ⋮ menu, the right-click menu, the phone sheet and
 * the selection bar, so every input reaches every action.
 */
export function actionsFor(
  place: Place,
  entries: DriveEntry[],
  on: ItemHandlers,
): MenuAction[] {
  const [first] = entries;
  if (!first) return [];
  const ready = entries.every((entry) => entry.state === "ready");
  if (place === "trash")
    return [
      { id: "restore", label: "Restaurer", icon: "restore", onSelect: () => on.restore(entries) },
      {
        id: "destroy",
        label: "Supprimer définitivement",
        icon: "trash",
        danger: true,
        shortcut: "Suppr",
        onSelect: () => on.destroy(entries),
      },
    ];
  const owned = place !== "shared";
  if (entries.length > 1)
    return [
      { id: "zip", label: "Télécharger (ZIP)", icon: "download", disabled: !ready || !owned, onSelect: () => on.zip(entries) },
      { id: "move", label: "Déplacer", icon: "move", shortcut: "Z", disabled: !ready || !owned, onSelect: () => on.move(entries) },
      {
        id: "trash",
        label: "Placer dans la corbeille",
        icon: "trash",
        shortcut: "Suppr",
        separatorBefore: true,
        disabled: !owned,
        onSelect: () => on.trash(entries),
      },
    ];
  const folder = first.kind === "folder";
  const actions: MenuAction[] = [
    {
      id: "open",
      label: folder ? "Ouvrir" : "Aperçu",
      icon: folder ? "folder" : "maximize",
      disabled: !ready,
      shortcut: "Entrée",
      onSelect: () => on.open(first),
    },
    folder
      ? { id: "zip", label: "Télécharger (ZIP)", icon: "download", disabled: !ready || !owned, onSelect: () => on.zip([first]) }
      : { id: "download", label: "Télécharger", icon: "download", disabled: !ready, onSelect: () => on.download(first) },
    { id: "rename", label: "Renommer", icon: "edit", shortcut: "N", separatorBefore: true, disabled: !ready, onSelect: () => on.rename(first) },
  ];
  if (owned)
    actions.push(
      { id: "share", label: "Partager", icon: "share", shortcut: ".", disabled: !ready, onSelect: () => on.share(first) },
      ...(folder
        ? []
        : [{ id: "link", label: "Copier le lien", icon: "link" as const, disabled: !ready, onSelect: () => on.copyLink(first) }]),
      { id: "move", label: "Déplacer", icon: "move", shortcut: "Z", disabled: !ready, onSelect: () => on.move([first]) },
    );
  actions.push({
    id: "details",
    label: "Informations",
    icon: "info",
    shortcut: "D",
    separatorBefore: !owned,
    onSelect: () => on.details(first),
  });
  if (owned)
    actions.push({
      id: "trash",
      label: "Placer dans la corbeille",
      icon: "trash",
      shortcut: "Suppr",
      separatorBefore: true,
      onSelect: () => on.trash([first]),
    });
  return actions;
}
