import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useContactActions } from "../contacts/actions.ts";
import { useContactsClient } from "../contacts/clients.tsx";
import { contactsQuery } from "../contacts/queries.ts";
import { activeLayout, hubHref } from "../origins.ts";
import { Button } from "../ui/button.tsx";
import { Glyph } from "../ui/glyphs.tsx";

/** Every contact as one vCard file; a choice of contacts is made in Contacts. */
export function ContactsExport({ setNotice }: { setNotice: (value: string) => void }) {
  const client = useContactsClient();
  const contacts = useQuery(contactsQuery(client));
  const actions = useContactActions();
  const [busy, setBusy] = useState(false);
  const total = contacts.data?.contacts.length ?? 0;
  return (
    <section className="settings-card export-card" aria-labelledby="contacts-export-heading">
      <span className="export-icon">
        <Glyph name="person" />
      </span>
      <div>
        <h2 id="contacts-export-heading">Contacts</h2>
        <p className="settings-muted">
          {contacts.isPending
            ? "Chargement des contacts…"
            : contacts.isError
              ? "Impossible de charger vos contacts pour le moment."
              : `${total.toLocaleString("fr-FR")} contact(s) au format vCard (.vcf). Pour n’en exporter que certains, sélectionnez-les dans `}
          {contacts.isSuccess && <a href={hubHref(activeLayout(), "/contacts")}>Contacts</a>}
          {contacts.isSuccess && "."}
        </p>
      </div>
      <Button
        variant="secondary"
        disabled={busy || total === 0}
        onClick={() => {
          setBusy(true);
          void actions
            .exportContacts(contacts.data?.contacts ?? [])
            .catch(() => setNotice("Impossible d’exporter les contacts. Réessayez."))
            .finally(() => setBusy(false));
        }}
      >
        <Glyph name="download" size={18} /> Télécharger (.vcf)
      </Button>
    </section>
  );
}
