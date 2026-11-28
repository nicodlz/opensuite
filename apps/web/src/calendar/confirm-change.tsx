import * as React from "react";
import type { CalendarEvent } from "@opensuite/contracts";
import { Button } from "../ui/button.tsx";
import { Sheet } from "./sheet.tsx";
import { titleOf } from "./events.ts";
import { isRecurring, type EventTiming } from "./model.ts";

export type Confirm =
  | { kind: "change"; event: CalendarEvent; timing: EventTiming }
  | { kind: "delete"; event: CalendarEvent };

function wording(confirm: Confirm) {
  const title = titleOf(confirm.event);
  if (confirm.kind === "change")
    return {
      heading: "Modifier l’événement périodique ?",
      description: `Toutes les occurrences de « ${title} » seront modifiées.`,
      action: "Modifier toutes les occurrences",
    };
  if (isRecurring(confirm.event))
    return {
      heading: "Supprimer l’événement périodique ?",
      description: `Toutes les occurrences de « ${title} » seront supprimées.`,
      action: "Supprimer toutes les occurrences",
    };
  return {
    heading: "Supprimer l’événement ?",
    description: `« ${title} » sera retiré de votre agenda.`,
    action: "Supprimer",
  };
}

/** Asks before deleting an event or changing every occurrence of a series. */
export function ConfirmChange({
  confirm,
  onCancel,
  onConfirm,
}: {
  confirm: Confirm | null;
  onCancel: () => void;
  onConfirm: (confirm: Confirm) => void;
}) {
  const text = confirm && wording(confirm);
  return (
    <Sheet
      open={confirm !== null}
      onOpenChange={(open) => !open && onCancel()}
      title={text?.heading ?? ""}
      description={text?.description ?? ""}
    >
      {confirm && text && (
        <div className="dialog-actions cal-dialog-actions">
          <Button variant="ghost" onClick={onCancel}>
            Annuler
          </Button>
          <Button
            data-autofocus
            className={confirm.kind === "delete" ? "cal-danger" : undefined}
            onClick={() => onConfirm(confirm)}
          >
            {text.action}
          </Button>
        </div>
      )}
    </Sheet>
  );
}
