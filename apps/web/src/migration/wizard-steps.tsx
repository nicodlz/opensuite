import * as React from "react";
import { useId } from "react";
import { Button } from "../ui/button.tsx";
import { TextField } from "../ui/text-field.tsx";
import { sources, type Draft } from "./draft.ts";
import { archiveHint, calendarHint, formatSize } from "./limits.ts";
import { ProblemNotice, Select } from "./parts.tsx";
import { useCalendars, useMailboxes } from "./queries.ts";

type StepProps = {
  draft: Draft;
  update: (change: Partial<Draft>) => void;
};

export function SourceStep({ draft, update }: StepProps) {
  return (
    <fieldset className="migration-sources">
      <legend>Que voulez-vous importer ?</legend>
      {sources.map((source) => (
        <label className="migration-source" key={source.id}>
          <input
            type="radio"
            name="migration-source"
            value={source.id}
            checked={draft.source === source.id}
            onChange={() => update({ source: source.id })}
          />
          <strong>{source.title}</strong>
          <small>{source.description}</small>
        </label>
      ))}
    </fieldset>
  );
}

function FilePicker({
  label,
  description,
  accept,
  multiple,
  files,
  onFiles,
}: {
  label: string;
  description: string;
  accept: string;
  multiple: boolean;
  files: File[];
  onFiles: (files: File[]) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <p className="field-description" id={`${id}-description`}>
        {description}
      </p>
      <input
        id={id}
        type="file"
        className="migration-file"
        accept={accept}
        multiple={multiple}
        aria-describedby={`${id}-description`}
        onChange={(event) => onFiles([...(event.target.files ?? [])])}
      />
      {files.length > 0 && (
        <ul className="migration-files" aria-label="Fichiers choisis">
          {files.map((file) => (
            <li key={`${file.name}-${String(file.size)}`}>
              {file.name} <small>{formatSize(file.size)}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ArchiveDetails({ draft, update }: StepProps) {
  return (
    <>
      <FilePicker
        label="Archive de messagerie"
        description={archiveHint}
        accept=".mbox,.eml,application/mbox,message/rfc822"
        multiple={false}
        files={draft.archive ? [draft.archive] : []}
        onFiles={(files) => update({ archive: files[0] ?? null })}
      />
      {draft.archive?.name.toLowerCase().endsWith(".mbox") && (
        <fieldset className="migration-choice">
          <legend>Variante MBOX</legend>
          <label>
            <input
              type="radio"
              name="mbox-variant"
              checked={draft.variant === "mboxo"}
              onChange={() => update({ variant: "mboxo" })}
            />
            Standard (mboxo), utilisée par Google Takeout et la plupart des outils d’exportation
          </label>
          <label>
            <input
              type="radio"
              name="mbox-variant"
              checked={draft.variant === "mboxrd"}
              onChange={() => update({ variant: "mboxrd" })}
            />
            mboxrd, uniquement si votre outil d’exportation l’indique
          </label>
        </fieldset>
      )}
    </>
  );
}

function ConnectionDetails({ draft, update }: StepProps) {
  const gmail = draft.source === "gmail";
  return (
    <>
      {!gmail && (
        <div className="migration-row">
          <TextField
            label="Serveur"
            description="Les connexions utilisent toujours TLS (IMAPS)."
            placeholder="imap.exemple.fr"
            autoComplete="off"
            value={draft.host}
            onChange={(event) => update({ host: event.target.value })}
          />
          <TextField
            label="Port"
            inputMode="numeric"
            value={draft.port}
            onChange={(event) => update({ port: event.target.value })}
          />
        </div>
      )}
      <TextField
        label={gmail ? "Adresse Gmail" : "Nom d’utilisateur"}
        type={gmail ? "email" : "text"}
        autoComplete="off"
        spellCheck={false}
        value={draft.username}
        onChange={(event) => update({ username: event.target.value })}
      />
      <TextField
        label="Mot de passe d’application"
        type="password"
        autoComplete="new-password"
        description={
          gmail
            ? "Créez-en un dans votre compte Google (Sécurité › Validation en deux étapes › Mots de passe des applications) et vérifiez qu’IMAP est activé dans Gmail. N’utilisez jamais votre mot de passe Google principal ; la connexion avec Google n’est pas disponible ici."
            : "Utilisez un mot de passe d’application si votre fournisseur en propose, plutôt que votre mot de passe principal."
        }
        value={draft.password}
        onChange={(event) => update({ password: event.target.value })}
      />
      <p className="migration-note">
        Le mot de passe est envoyé une seule fois par une connexion protégée,
        conservé chiffré pour cette migration uniquement, puis supprimé à la fin
        ou au bout de 24 heures. Il n’est jamais réaffiché. Supprimez le mot de
        passe d’application chez votre fournisseur une fois la migration terminée.
      </p>
    </>
  );
}

export function DetailsStep({ draft, update }: StepProps) {
  if (draft.source === "archive")
    return <ArchiveDetails draft={draft} update={update} />;
  if (draft.source === "calendar")
    return (
      <FilePicker
        label="Fichiers d’agenda"
        description={calendarHint}
        accept=".ics,text/calendar"
        multiple
        files={draft.files}
        onFiles={(files) => update({ files })}
      />
    );
  return <ConnectionDetails draft={draft} update={update} />;
}

function LabelMappings({
  draft,
  update,
  mailboxes,
}: StepProps & { mailboxes: { id: string; name: string }[] }) {
  const rows = draft.mappings;
  const change = (id: string, patch: { label?: string; mailboxId?: string }) =>
    update({
      mappings: rows.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    });
  return (
    <fieldset className="migration-mappings">
      <legend>Libellés et dossiers (facultatif)</legend>
      <p className="field-description">
        {draft.source === "archive"
          ? "Les libellés Gmail d’une archive Takeout ne sont appliqués que si vous les associez à un dossier."
          : "Indiquez des dossiers source ou des libellés Gmail, par exemple Travail ou [Gmail]/Sent Mail, et choisissez leur destination."}{" "}
        Chaque message va aussi dans la destination ci-dessus ; les libellés non
        associés ne sont pas conservés.
      </p>
      {rows.map((row, index) => (
        <div className="migration-mapping" key={row.id}>
          <TextField
            label={`Libellé ${String(index + 1)}`}
            value={row.label}
            onChange={(event) => change(row.id, { label: event.target.value })}
          />
          <Select
            label={`Dossier du libellé ${String(index + 1)}`}
            value={row.mailboxId}
            options={mailboxes}
            onChange={(mailboxId) => change(row.id, { mailboxId })}
          />
          <Button
            type="button"
            variant="ghost"
            size="small"
            aria-label={`Retirer le libellé ${String(index + 1)}`}
            onClick={() =>
              update({ mappings: rows.filter((item) => item.id !== row.id) })
            }
          >
            Retirer
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        size="small"
        onClick={() =>
          update({
            mappings: [
              ...rows,
              { id: crypto.randomUUID(), label: "", mailboxId: "" },
            ],
          })
        }
      >
        Associer un libellé
      </Button>
    </fieldset>
  );
}

export function DestinationStep({ draft, update }: StepProps) {
  const calendar = draft.source === "calendar";
  const mailboxes = useMailboxes();
  const calendars = useCalendars();
  const query = calendar ? calendars : mailboxes;
  if (query.isPending) return <p>Chargement des destinations…</p>;
  if (query.isError)
    return (
      <ProblemNotice
        error={query.error}
        context="load"
        onRetry={() => void query.refetch()}
      />
    );
  if (calendar)
    return (
      <Select
        label="Importer dans l’agenda"
        value={draft.calendarId}
        options={calendars.data?.calendars ?? []}
        onChange={(calendarId) => update({ calendarId })}
      />
    );
  const options = mailboxes.data ?? [];
  return (
    <>
      <Select
        label="Importer dans le dossier"
        value={draft.mailboxId}
        options={options}
        onChange={(mailboxId) => update({ mailboxId })}
      />
      <LabelMappings draft={draft} update={update} mailboxes={options} />
    </>
  );
}
