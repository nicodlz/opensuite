import * as React from "react";
import type { Contact, ContactContent } from "@opensuite/contracts";
import { useId, useState, type FormEvent } from "react";
import { Button } from "../ui/button.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { Avatar } from "./avatar.tsx";
import { validEmail } from "./model.ts";
import type { AddressBook } from "./queries.ts";

type Row = { key: string; value: string; touched: boolean };
const row = (value = ""): Row => ({ key: crypto.randomUUID(), value, touched: false });

const emailError = (value: string) =>
  value.trim() && !validEmail(value)
    ? "Saisissez une adresse e-mail valide, par exemple prenom@exemple.fr."
    : "";

/**
 * Create or edit a contact. Each field is checked when it is left and every
 * problem is shown on save, with focus on the first one.
 */
export function ContactEditor({
  contact,
  books,
  onCancel,
  onSave,
}: {
  contact: Contact | null;
  books: AddressBook[];
  onCancel: () => void;
  onSave: (content: ContactContent, bookId: string) => Promise<void>;
}) {
  const ids = useId();
  const writable = books.filter((book) => book.mayWrite);
  const [name, setName] = useState(contact?.name ?? "");
  const [nameTouched, setNameTouched] = useState(false);
  const [emails, setEmails] = useState<Row[]>(() =>
    contact && contact.emails.length > 0 ? contact.emails.map((email) => row(email)) : [row()],
  );
  const [bookId, setBookId] = useState(
    () => (writable.find((book) => book.isDefault) ?? writable[0])?.id ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const nameError = name.trim() ? "" : "Saisissez un nom.";
  const update = (key: string, patch: Partial<Row>) =>
    setEmails((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNameTouched(true);
    setEmails((current) => current.map((item) => ({ ...item, touched: true })));
    const invalid = emails.find((item) => emailError(item.value));
    if (nameError || invalid) {
      const target = nameError ? `${ids}-name` : `${ids}-email-${invalid?.key ?? ""}`;
      document.getElementById(target)?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave(
        { name: name.trim(), emails: emails.map((item) => item.value.trim()).filter(Boolean) },
        bookId,
      );
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : "Enregistrement impossible. Réessayez.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="contact-editor" noValidate onSubmit={(event) => void submit(event)}>
      <header className="contact-detail-bar">
        <button type="button" className="mono-icon-button" aria-label="Annuler" onClick={onCancel}>
          <Glyph name="close" />
        </button>
        <h1 className="contact-editor-title">{contact ? "Modifier le contact" : "Nouveau contact"}</h1>
        <Button type="submit" disabled={busy}>
          {busy ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </header>
      <div className="contact-editor-body">
        <div className="contact-editor-avatar">
          <Avatar contact={{ name, emails: emails.map((item) => item.value) }} size={96} />
        </div>
        <div className="contact-field">
          <Glyph name="person" />
          <div className="field">
            <label className="field-label" htmlFor={`${ids}-name`}>
              Nom
            </label>
            <input
              id={`${ids}-name`}
              className="field-input"
              value={name}
              autoComplete="off"
              maxLength={500}
              aria-invalid={nameTouched && Boolean(nameError)}
              aria-describedby={nameTouched && nameError ? `${ids}-name-error` : undefined}
              onBlur={() => setNameTouched(true)}
              onChange={(event) => setName(event.target.value)}
            />
            {nameTouched && nameError && (
              <p className="field-error" id={`${ids}-name-error`}>
                {nameError}
              </p>
            )}
          </div>
        </div>
        {emails.map((item, index) => {
          const problem = item.touched ? emailError(item.value) : "";
          const id = `${ids}-email-${item.key}`;
          return (
            <div className="contact-field" key={item.key}>
              {index === 0 ? <Glyph name="mail" /> : <span />}
              <div className="field">
                <label className="field-label" htmlFor={id}>
                  {emails.length > 1 ? `Adresse e-mail ${index + 1}` : "Adresse e-mail"}
                </label>
                <div className="contact-email-input">
                  <input
                    id={id}
                    className="field-input"
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    spellCheck={false}
                    value={item.value}
                    aria-invalid={Boolean(problem)}
                    aria-describedby={problem ? `${id}-error` : undefined}
                    onBlur={() => update(item.key, { touched: true })}
                    onChange={(event) => update(item.key, { value: event.target.value })}
                  />
                  {emails.length > 1 && (
                    <button
                      type="button"
                      className="mono-icon-button"
                      aria-label={`Retirer l’adresse ${index + 1}`}
                      onClick={() => setEmails((current) => current.filter((value) => value.key !== item.key))}
                    >
                      <Glyph name="close" size={18} />
                    </button>
                  )}
                </div>
                {problem && (
                  <p className="field-error" id={`${id}-error`}>
                    {problem}
                  </p>
                )}
              </div>
            </div>
          );
        })}
        <div className="contact-field">
          <span />
          <button type="button" className="contact-link" onClick={() => setEmails((current) => [...current, row()])}>
            <Glyph name="plus" size={18} /> Ajouter une adresse e-mail
          </button>
        </div>
        {!contact && writable.length > 1 && (
          <div className="contact-field">
            <Glyph name="label" />
            <div className="field">
              <label className="field-label" htmlFor={`${ids}-book`}>
                Carnet d’adresses
              </label>
              <select id={`${ids}-book`} className="field-input" value={bookId} onChange={(event) => setBookId(event.target.value)}>
                {writable.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
        <p className="contact-muted contact-editor-note">
          Seuls le nom et les adresses e-mail sont enregistrés pour le moment.
        </p>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
