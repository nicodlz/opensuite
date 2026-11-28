import * as React from "react";
import { useState, type FormEvent } from "react";
import { Button } from "../ui/button.tsx";
import { DialogContent } from "../ui/dialog.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { TextField } from "../ui/text-field.tsx";
import { failure } from "./actions.ts";
import { checkMove, moveRefusal } from "./dnd.ts";
import { count, validName, type DriveEntry } from "./model.ts";
import { FolderTree } from "./sidebar.tsx";
import type { Crumb } from "./queries.ts";

const nameError =
  "Saisissez un nom de 255 caractères au maximum, sans barre oblique ni caractère de contrôle.";

/** New folder or rename: one field, validated when submitted. */
export function NameDialog({
  mode,
  initial,
  onSubmit,
}: {
  mode: "folder" | "rename";
  initial: string;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = name.trim();
    if (!validName(value)) return setError(nameError);
    setBusy(true);
    setError("");
    try {
      await onSubmit(value);
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
    return undefined;
  }
  return (
    <DialogContent
      title={mode === "folder" ? "Nouveau dossier" : "Renommer"}
      description={mode === "folder" ? "Le dossier est créé à l’emplacement actuel." : "Choisissez un nouveau nom."}
      closeLabel="Fermer"
    >
      <form onSubmit={(event) => void submit(event)} noValidate>
        <TextField
          label="Nom"
          value={name}
          maxLength={255}
          error={error}
          autoComplete="off"
          onFocus={(event) => {
            // Like Google Drive, the extension stays out of the selection.
            const dot = event.currentTarget.value.lastIndexOf(".");
            if (mode === "rename" && dot > 0) event.currentTarget.setSelectionRange(0, dot);
            else event.currentTarget.select();
          }}
          onChange={(event) => setName(event.target.value)}
        />
        <div className="dialog-actions">
          <Button type="submit" disabled={busy}>
            {mode === "folder" ? "Créer" : "Renommer"}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

type Destination = Crumb & { path: (string | null)[] };
const root: Destination = { id: null, name: "Mon Drive", path: [null] };

export function MoveDialog({
  entries,
  onMove,
}: {
  entries: DriveEntry[];
  onMove: (target: Crumb, entries: DriveEntry[]) => void;
}) {
  const [destination, setDestination] = useState<Destination>(root);
  const [error, setError] = useState("");
  const [first] = entries;
  return (
    <DialogContent
      title={entries.length === 1 && first ? `Déplacer « ${first.name} »` : `Déplacer ${count(entries.length, "élément")}`}
      description="Choisissez un dossier de destination dans Mon Drive."
      closeLabel="Fermer"
      className="drive-move-dialog"
    >
      <div className="drive-move-tree">
        <button
          type="button"
          className={`drive-tree-row drive-move-root${destination.id === null ? " active" : ""}`}
          aria-current={destination.id === null ? "location" : undefined}
          onClick={() => setDestination(root)}
        >
          <Glyph name="folder" /> Mon Drive
        </button>
        <FolderTree
          parentId={null}
          depth={0}
          chain={[]}
          selected={destination.id}
          onOpen={(entry, chain) =>
            setDestination({ id: entry.id, name: entry.name, path: [null, ...chain.map((crumb) => crumb.id)] })
          }
          excluded={new Set(entries.map((entry) => entry.id))}
        />
      </div>
      <p className="drive-move-target">
        Destination : <strong>{destination.name}</strong>
      </p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button
          onClick={() => {
            const check = checkMove(entries, destination.id, destination.path);
            if (!check.ok) return setError(moveRefusal(check.reason));
            onMove(destination, entries.filter((entry) => check.items.some((item) => item.id === entry.id)));
            return undefined;
          }}
        >
          Déplacer ici
        </Button>
      </div>
    </DialogContent>
  );
}

export function DeleteDialog({
  entries,
  onCancel,
  onDelete,
}: {
  entries: DriveEntry[];
  onCancel: () => void;
  onDelete: () => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [first] = entries;
  const folder = entries.some((entry) => entry.kind === "folder");
  return (
    <DialogContent
      title="Supprimer définitivement ?"
      description={`${entries.length === 1 && first ? `« ${first.name} »` : count(entries.length, "élément")}${folder ? " et tout son contenu" : ""} sera supprimé définitivement. Cette action est irréversible.`}
      closeLabel="Fermer"
    >
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button variant="secondary" onClick={onCancel}>
          Annuler
        </Button>
        <Button
          className="button-danger"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onDelete()
              .then((ok) => {
                if (!ok) setError(failure);
                return null;
              })
              .finally(() => setBusy(false));
          }}
        >
          Supprimer définitivement
        </Button>
      </div>
    </DialogContent>
  );
}

const shortcuts: [string, string][] = [
  ["/", "Rechercher dans Drive"],
  ["Maj + F", "Nouveau dossier"],
  ["Maj + U", "Importer des fichiers"],
  ["Entrée", "Ouvrir ou prévisualiser"],
  ["N", "Renommer"],
  [".", "Partager"],
  ["Z", "Déplacer"],
  ["D", "Afficher ou masquer les informations"],
  ["V", "Basculer entre liste et grille"],
  ["Suppr", "Placer dans la corbeille"],
  ["Ctrl + A", "Tout sélectionner"],
  ["Échap", "Désélectionner"],
  ["↑ ↓ ← →", "Parcourir les éléments (Maj pour étendre la sélection)"],
  ["Retour arrière", "Dossier parent"],
  ["?", "Afficher ces raccourcis"],
];
export function ShortcutsDialog() {
  return (
    <DialogContent title="Raccourcis clavier" description="Disponibles quand le focus n’est pas dans un champ." closeLabel="Fermer">
      <dl className="drive-shortcuts">
        {shortcuts.map(([keys, label]) => (
          <div key={keys}>
            <dt>
              {keys.split(" + ").map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>
    </DialogContent>
  );
}
