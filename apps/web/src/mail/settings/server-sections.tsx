import * as React from "react";
import { useId, useState, type FormEvent } from "react";
import { Icon } from "../../ui/icons.tsx";
import { TextField } from "../../ui/text-field.tsx";
import {
  signatureLimit,
  validateSignature,
  validateVacation,
  type VacationDraft,
} from "./model.ts";
import { Group, Toggle, Unavailable } from "./parts.tsx";

// These settings live on the mail server (JMAP identities, VacationResponse
// and Sieve). The API does not expose them yet, so the forms validate input
// but never claim to have saved it.
const serverPending =
  "L'enregistrement sera disponible lorsque le serveur prendra en charge ce réglage. Rien n'est enregistré pour l'instant.";

export function SignatureSection() {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  function submit(event: FormEvent) {
    event.preventDefault();
    setError(validateSignature(text));
  }
  return (
    <form onSubmit={submit} noValidate>
      <Unavailable>{serverPending}</Unavailable>
      <Group title="Signature par défaut">
        <div className="field mset-pad">
          <label className="field-label" htmlFor={id}>
            Texte de la signature
          </label>
          <textarea
            id={id}
            className="field-input mset-textarea"
            rows={6}
            value={text}
            aria-invalid={Boolean(error)}
            aria-describedby={`${id}-count`}
            onChange={(event) => {
              setText(event.target.value);
              setError(validateSignature(event.target.value));
            }}
            placeholder={"Camille Martin\nEsuno"}
          />
          <p id={`${id}-count`} className="mset-muted">
            {text.length.toLocaleString("fr")} /{" "}
            {signatureLimit.toLocaleString("fr")}
          </p>
          {error && <p className="field-error">{error}</p>}
        </div>
      </Group>
      {text.trim() && (
        <Group title="Aperçu">
          <pre className="mset-pad mset-preview">-- {"\n" + text}</pre>
        </Group>
      )}
      <div className="mset-actions">
        <button type="submit" className="mset-button mset-primary" disabled>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

export function VacationSection() {
  const [draft, setDraft] = useState<VacationDraft>({
    enabled: false,
    subject: "Absent du bureau",
    body: "",
    from: "",
    to: "",
  });
  const errors = validateVacation(draft);
  const update = (patch: Partial<VacationDraft>) =>
    setDraft((value) => ({ ...value, ...patch }));
  const bodyId = useId();
  return (
    <form onSubmit={(event) => event.preventDefault()} noValidate>
      <Unavailable>{serverPending}</Unavailable>
      <Group title="Réponse automatique">
        <Toggle
          label="Répondre automatiquement"
          hint="Une réponse par expéditeur et par période"
          checked={draft.enabled}
          onChange={(enabled) => update({ enabled })}
        />
      </Group>
      <fieldset className="mset-plain" disabled={!draft.enabled}>
        <Group title="Période">
          <div className="mset-pad mset-dates">
            <TextField
              label="Du"
              type="date"
              value={draft.from}
              onChange={(event) => update({ from: event.target.value })}
            />
            <TextField
              label="Au"
              type="date"
              value={draft.to}
              min={draft.from || undefined}
              error={errors.to ?? ""}
              onChange={(event) => update({ to: event.target.value })}
            />
          </div>
        </Group>
        <Group title="Message">
          <div className="mset-pad">
            <TextField
              label="Objet"
              value={draft.subject}
              maxLength={200}
              error={errors.subject ?? ""}
              onChange={(event) => update({ subject: event.target.value })}
            />
            <div className="field">
              <label className="field-label" htmlFor={bodyId}>
                Message
              </label>
              <textarea
                id={bodyId}
                className="field-input mset-textarea"
                rows={6}
                value={draft.body}
                aria-invalid={Boolean(errors.body)}
                onChange={(event) => update({ body: event.target.value })}
                placeholder="Je suis absent jusqu'au… Je vous répondrai à mon retour."
              />
              {errors.body && <p className="field-error">{errors.body}</p>}
            </div>
          </div>
        </Group>
      </fieldset>
      <div className="mset-actions">
        <button type="submit" className="mset-button mset-primary" disabled>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

export function FiltersSection() {
  return (
    <>
      <Unavailable>
        Les filtres seront gérés par le serveur (règles Sieve) dès qu'il les
        proposera. Ils pourront déplacer, étiqueter, marquer comme lu ou
        transférer le courrier entrant.
      </Unavailable>
      <div className="mset-empty">
        <Icon name="filter" size={28} />
        <p>Aucun filtre</p>
        <small>
          Exemple : les messages de factures@exemple.fr vont dans « Factures ».
        </small>
        <button type="button" className="mset-button" disabled>
          <Icon name="plus" /> Créer un filtre
        </button>
      </div>
    </>
  );
}
