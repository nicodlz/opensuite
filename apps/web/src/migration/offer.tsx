import * as React from "react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { offerKey, shouldOffer } from "./model.ts";
import { useMigrationLists, useSessionEmail } from "./queries.ts";
// Vite injects the stylesheet.
// oxlint-disable-next-line import/no-unassigned-import
import "./migration.css";

function dismissed(email: string) {
  try {
    return localStorage.getItem(offerKey(email)) !== null;
  } catch {
    // Without storage the offer cannot be remembered: do not repeat it.
    return true;
  }
}
function remember(email: string) {
  try {
    localStorage.setItem(offerKey(email), "dismissed");
  } catch {
    /* The offer stays closed for this page. */
  }
}

/**
 * Optional first-use offer: shown once per account in this browser, only
 * when the account has no migration yet. It never shows when that cannot be
 * checked.
 */
export function MigrationOffer() {
  const email = useSessionEmail();
  const [closed, setClosed] = useState(false);
  const hidden = closed || email === undefined || dismissed(email);
  // Once dismissed, the offer neither asks for nor polls the migrations.
  const lists = useMigrationLists({ enabled: !hidden, poll: false });
  const open =
    !hidden &&
    shouldOffer([
      lists.mail.data?.jobs.length,
      lists.direct.data?.jobs.length,
      lists.calendar.data?.jobs.length,
    ]);
  const close = () => {
    if (email !== undefined) remember(email);
    setClosed(true);
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        title="Vous venez d’un autre service ?"
        description="Importez vos e-mails et vos agendas dans Esuno. C’est facultatif, et vous pouvez commencer à tout moment depuis les paramètres de votre compte."
        closeLabel="Fermer"
      >
        <ul className="migration-offer-list">
          <li>Gmail ou un autre serveur de messagerie, avec un mot de passe d’application</li>
          <li>Archives Google Takeout, MBOX ou EML</li>
          <li>Fichiers d’agenda au format ICS</li>
        </ul>
        <div className="dialog-actions migration-actions">
          <Button variant="secondary" onClick={close} data-autofocus>
            Plus tard
          </Button>
          <Button asChild>
            <Link to="/settings/migration/new" onClick={close}>
              Commencer une migration
            </Link>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
