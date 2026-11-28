import * as React from "react";
import { useState } from "react";
import { activeLayout, productHref } from "../origins.ts";
import { SettingsFrame } from "../shell/settings-frame.tsx";
import { Button } from "../ui/button.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { ContactsExport } from "./contacts-selection.tsx";
import { useBoundPortableClient } from "./client.ts";
import { downloadPortable } from "./download.ts";
import { MailSelection } from "./mail-selection.tsx";
// oxlint-disable-next-line import/no-unassigned-import
import "./export.css";

/** Download mail, calendars and contacts in open formats. */
export function ExportPage() {
  const portable = useBoundPortableClient();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(format: "eml" | "mbox" | "ics", ids: string[] = []) {
    setBusy(true);
    setNotice("");
    try {
      setNotice(await downloadPortable(format, ids, portable));
    } catch {
      setNotice("L’exportation a échoué. Réessayez.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <SettingsFrame
      current="/settings/export"
      title="Exporter mes données"
      subtitle="Téléchargez vos e-mails, agendas et contacts dans des formats ouverts, lisibles par d’autres services."
    >
      <output className="export-status" aria-live="polite">
        {busy ? "Préparation de l’exportation…" : notice}
      </output>
      <MailSelection
        busy={busy}
        setBusy={setBusy}
        setNotice={setNotice}
        onExport={(format, ids) => void run(format, ids)}
      />
      <section
        className="settings-card export-card"
        aria-labelledby="calendar-export-heading"
      >
        <span className="export-icon">
          <Glyph name="clock" />
        </span>
        <div>
          <h2 id="calendar-export-heading">Agenda</h2>
          <p className="settings-muted">
            Tous vos agendas au format iCalendar (.ics), fuseaux horaires et
            événements récurrents compris.
          </p>
        </div>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => void run("ics")}
        >
          <Glyph name="download" size={18} /> Télécharger (.ics)
        </Button>
      </section>
      <ContactsExport setNotice={setNotice} />
      <section
        className="settings-card export-card"
        aria-labelledby="drive-export-heading"
      >
        <span className="export-icon">
          <Glyph name="folder" />
        </span>
        <div>
          <h2 id="drive-export-heading">Drive</h2>
          <p className="settings-muted">
            Sélectionnez des fichiers ou des dossiers dans Drive, puis
            choisissez « Télécharger (ZIP) ».
          </p>
        </div>
        <Button asChild variant="secondary">
          <a href={productHref(activeLayout(), "drive")}>Ouvrir Drive</a>
        </Button>
      </section>
    </SettingsFrame>
  );
}
