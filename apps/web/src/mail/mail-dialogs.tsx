import * as React from "react";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { Icon } from "../ui/icons.tsx";
import { TextField } from "../ui/text-field.tsx";
import { plural } from "./model.ts";

const shortcuts = [
  ["Navigation", ""],
  ["Conversation suivante / précédente", "J / K"],
  ["Ouvrir la conversation", "Entrée ou O"],
  ["Revenir à la liste", "U"],
  ["Aller à Boîte de réception", "G puis I"],
  ["Aller à Brouillons / Envoyés / Archives", "G puis D / T / A"],
  ["Rechercher", "/"],
  ["Actions", ""],
  ["Sélectionner la conversation", "X"],
  ["Tout sélectionner / aucune", "* puis A / N"],
  ["Sélectionner les lues / non lues", "* puis R / U"],
  ["Archiver", "E"],
  ["Supprimer", "#"],
  ["Signaler comme spam", "!"],
  ["Suivre", "S"],
  ["Marquer comme lu / non lu", "Maj+I / Maj+U"],
  ["Annuler la dernière action", "Z"],
  ["Rédaction", ""],
  ["Nouveau message", "C"],
  ["Répondre / répondre à tous / transférer", "R / A / F"],
  ["Envoyer", "Ctrl+Entrée"],
  ["Afficher les raccourcis", "?"],
] as const;

export function NewFolderDialog({
  open,
  pending,
  error,
  onClose,
  onCreate,
}: {
  open: boolean;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onCreate: (name: string) => void;
}) {
  const [name, setName] = React.useState("");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) onClose();
      }}
    >
      <DialogContent
        title="Nouveau dossier"
        description="Créez un dossier pour classer vos e-mails."
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = name.trim();
            if (trimmed && !pending) onCreate(trimmed);
          }}
        >
          <TextField
            label="Nom du dossier"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={255}
            required
            disabled={pending}
            data-autofocus
          />
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={pending}
            >
              Annuler
            </Button>
            <Button type="submit" disabled={pending || !name.trim()}>
              {pending ? "Création…" : "Créer le dossier"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Confirms the permanent deletion of `threadIds`, while it is not null. */
export function ConfirmDelete({
  threadIds,
  onCancel,
  onConfirm,
}: {
  threadIds: string[] | null;
  onCancel: () => void;
  onConfirm: (threadIds: string[]) => void;
}) {
  const subject =
    threadIds && threadIds.length > 1
      ? `Ces ${plural(threadIds.length, "conversation")} seront supprimées`
      : "Cette conversation sera supprimée";
  return (
    <Dialog
      open={threadIds !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent
        title="Supprimer définitivement ?"
        description={`${subject} pour toujours. Cette action est irréversible.`}
      >
        <div className="dialog-actions">
          <Button variant="ghost" onClick={onCancel}>
            Annuler
          </Button>
          <Button
            className="button-danger"
            onClick={() => {
              if (threadIds) onConfirm(threadIds);
              onCancel();
            }}
          >
            Supprimer définitivement
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The list of Mail keyboard shortcuts. */
export function ShortcutHelp({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Raccourcis clavier"
        description="Ils fonctionnent quand vous n’êtes pas en train d’écrire."
      >
        <div className="shortcut-grid">
          {shortcuts.map(([label, keys]) =>
            keys ? (
              <React.Fragment key={label}>
                <span>{label}</span>
                <kbd>{keys}</kbd>
              </React.Fragment>
            ) : (
              <h3 key={label}>{label}</h3>
            ),
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Opens the shortcut list from the top bar; hidden on touch screens. */
export function HelpButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="shell-icon-button shell-keyboard-help"
      aria-label="Raccourcis clavier"
      title="Raccourcis clavier (?)"
      onClick={onClick}
    >
      <Icon name="help" size={20} />
    </button>
  );
}
