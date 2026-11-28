import * as React from "react";
import { Sheet } from "./sheet.tsx";

const shortcuts: [string, string][] = [
  ["T", "Aller à aujourd’hui"],
  ["D / W / M / A", "Jour, semaine, mois ou planning"],
  ["J ou N", "Période suivante"],
  ["K ou P", "Période précédente"],
  ["C", "Créer un événement"],
  ["E", "Modifier l’événement ouvert"],
  ["Suppr", "Supprimer l’événement ouvert"],
  ["/", "Rechercher des événements"],
  ["Entrée", "Dans la recherche, chercher dans les mois voisins"],
  ["Échap", "Fermer une fenêtre ou annuler un glisser"],
  ["F8", "Aller à la dernière notification, comme Annuler"],
  ["?", "Afficher les raccourcis clavier"],
];

/** The Calendar keyboard shortcuts, as `?` shows them. */
export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Raccourcis clavier"
      description="Les raccourcis fonctionnent hors des champs de saisie."
    >
      <dl className="cal-shortcuts">
        {shortcuts.map(([keys, label]) => (
          <div key={keys}>
            <dt>
              {keys
                .split(" ")
                .map((part) =>
                  ["/", "ou"].includes(part) && keys !== "/" ? (
                    <span key={part}> {part} </span>
                  ) : (
                    <kbd key={part}>{part}</kbd>
                  ),
                )}
            </dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}
