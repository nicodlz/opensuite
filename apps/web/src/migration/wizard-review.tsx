import * as React from "react";
import { MAIL_ARCHIVE_LIMIT, type CalendarImportJob } from "@opensuite/contracts";
import { draftLabels, sources, type Draft } from "./draft.ts";
import { archiveLimits, calendarLimits, directLimits, formatSize } from "./limits.ts";
import { calendarRows } from "./model.ts";
import { CountList } from "./parts.tsx";
import { ReportTable } from "./report.tsx";
import { useCalendars, useMailboxes } from "./queries.ts";

function Summary({ draft }: { draft: Draft }) {
  const mailboxes = useMailboxes().data ?? [];
  const calendars = useCalendars().data?.calendars ?? [];
  const name = (id: string) =>
    [...mailboxes, ...calendars].find((item) => item.id === id)?.name ?? id;
  const mapping = draftLabels(draft);
  const labels = Object.entries("labels" in mapping ? mapping.labels : {});
  const source = sources.find((item) => item.id === draft.source)?.title ?? "";
  const files =
    draft.source === "archive" && draft.archive ? [draft.archive] : draft.files;
  return (
    <dl className="migration-summary">
      <dt>Source</dt>
      <dd>{source}</dd>
      {draft.source === "gmail" || draft.source === "imap" ? (
        <>
          <dt>Compte</dt>
          <dd>
            {draft.username.trim()}
            {draft.source === "imap" &&
              ` sur ${draft.host.trim()}:${draft.port.trim()}`}
          </dd>
        </>
      ) : (
        <>
          <dt>{files.length === 1 ? "Fichier" : "Fichiers"}</dt>
          <dd>
            {files
              .map((file) => `${file.name} (${formatSize(file.size)})`)
              .join(", ")}
          </dd>
        </>
      )}
      <dt>Destination</dt>
      <dd>
        {name(draft.source === "calendar" ? draft.calendarId : draft.mailboxId)}
      </dd>
      {labels.length > 0 && (
        <>
          <dt>Libellés associés</dt>
          <dd>
            {labels
              .map(([label, mailboxId]) => `${label} → ${name(mailboxId)}`)
              .join(", ")}
          </dd>
        </>
      )}
    </dl>
  );
}

function SizeMeter({ size }: { size: number }) {
  return (
    <div className="migration-meter">
      <label>
        Taille de l’archive : {formatSize(size)} sur {formatSize(MAIL_ARCHIVE_LIMIT)}
        <meter min={0} max={MAIL_ARCHIVE_LIMIT} value={size} />
      </label>
    </div>
  );
}

function PreviewCounts({ preview }: { preview: CalendarImportJob }) {
  const counts = preview.previewCounts;
  return (
    <CountList
      label="Aperçu"
      entries={[
        ["nouveaux", counts.new],
        ["mises à jour", counts.update],
        ["déjà présents", counts.duplicate],
        ["conflits", counts.conflict],
        ["non valides", counts.invalid],
      ]}
    />
  );
}

/** Everything that will happen, and its limits, before anything is imported. */
export function ReviewStep({
  draft,
  preview,
}: {
  draft: Draft;
  preview: CalendarImportJob | null;
}) {
  const limits =
    draft.source === "archive"
      ? archiveLimits
      : draft.source === "calendar"
        ? calendarLimits
        : directLimits;
  return (
    <>
      <Summary draft={draft} />
      {draft.source === "archive" && draft.archive && (
        <SizeMeter size={draft.archive.size} />
      )}
      {preview && (
        <>
          <h3>Ce que fera l’importation</h3>
          <PreviewCounts preview={preview} />
          {preview.previewCounts.conflict + preview.previewCounts.invalid >
            0 && (
            <p className="migration-note">
              Les événements en conflit ou non valides ne seront pas importés ;
              ils figurent dans le rapport.
            </p>
          )}
          <ReportTable rows={calendarRows(preview)} label="Aperçu" />
        </>
      )}
      <h3>Limites</h3>
      <ul className="migration-limits">
        {limits.map((limit) => (
          <li key={limit}>{limit}</li>
        ))}
      </ul>
      <p className="migration-note">
        Rien n’est supprimé ni modifié à la source. Les éléments déjà importés
        restent dans Esuno si vous annulez ensuite.
      </p>
    </>
  );
}
