import * as React from "react";
import type { Contact } from "@opensuite/contracts";
import { ContactContentSchema } from "@opensuite/contracts";
import { useState } from "react";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { Icon } from "../ui/icons.tsx";

type Book = { id: string; name: string; mayWrite: boolean; isDefault: boolean };

export function ContactEditor({
  open,
  contact,
  books,
  saving,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  contact: Contact | null;
  books: Book[];
  saving: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (input: { bookId: string; name: string; emails: string[] }) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent
          title={contact ? "Modifier le contact" : "Créer un contact"}
          description="Nom et adresses e-mail, synchronisés avec vos appareils."
        >
          <EditorForm
            key={contact?.id ?? "new"}
            contact={contact}
            books={books}
            saving={saving}
            onCancel={() => onOpenChange(false)}
            onSave={onSave}
          />
        </DialogContent>
      )}
    </Dialog>
  );
}

function EditorForm({
  contact,
  books,
  saving,
  onCancel,
  onSave,
}: {
  contact: Contact | null;
  books: Book[];
  saving: boolean;
  onCancel: () => void;
  onSave: (input: { bookId: string; name: string; emails: string[] }) => void;
}) {
  const writable = books.filter((book) => book.mayWrite);
  const [name, setName] = useState(contact?.name ?? "");
  const [rows, setRows] = useState(() =>
    (contact?.emails.length ? contact.emails : [""]).map((value, key) => ({
      key,
      value,
    })),
  );
  const [nextKey, setNextKey] = useState(rows.length);
  const emails = rows.map((row) => row.value);
  const setEmails = (values: string[], added = false) => {
    setRows(
      values.map((value, at) => ({
        key:
          added && at === values.length - 1 ? nextKey : (rows[at]?.key ?? at),
        value,
      })),
    );
    if (added) setNextKey(nextKey + 1);
  };
  const [bookId, setBookId] = useState(
    (writable.find((book) => book.isDefault) ?? writable[0])?.id ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  function submit(event: React.FormEvent) {
    event.preventDefault();
    const content = {
      name: name.trim(),
      emails: emails.map((email) => email.trim()).filter(Boolean),
    };
    const parsed = ContactContentSchema.safeParse(content);
    if (!parsed.success) {
      setError(
        content.name
          ? "Une adresse e-mail n’est pas valide."
          : "Le nom est obligatoire.",
      );
      return;
    }
    if (!contact && !bookId) {
      setError("Aucun carnet d’adresses modifiable.");
      return;
    }
    setError(null);
    onSave({ bookId, ...parsed.data });
  }
  return (
    <form className="contact-editor" onSubmit={submit} noValidate>
      <div className="field">
        <label className="field-label" htmlFor="contact-name">
          Nom
        </label>
        <input
          id="contact-name"
          className="field-input"
          value={name}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
          required
        />
      </div>
      <fieldset className="contact-fieldset">
        <legend className="field-label">Adresses e-mail</legend>
        {rows.map(({ key, value: email }, index) => (
          <div className="contact-editor-row" key={key}>
            <input
              className="field-input"
              type="email"
              inputMode="email"
              aria-label={`E-mail ${index + 1}`}
              value={email}
              onChange={(event) =>
                setEmails(
                  emails.map((value, at) =>
                    at === index ? event.target.value : value,
                  ),
                )
              }
            />
            <button
              type="button"
              className="contact-icon-button"
              aria-label={`Retirer l’e-mail ${index + 1}`}
              onClick={() =>
                emails.length > 1
                  ? setRows(rows.filter((_, at) => at !== index))
                  : setEmails([""])
              }
            >
              <Icon name="close" />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="contact-add-field"
          onClick={() => setEmails([...emails, ""], true)}
        >
          <Icon name="plus" /> Ajouter une adresse e-mail
        </button>
      </fieldset>
      {!contact && writable.length > 1 && (
        <div className="field">
          <label className="field-label" htmlFor="contact-book">
            Carnet d’adresses
          </label>
          <select
            id="contact-book"
            className="field-input"
            value={bookId}
            onChange={(event) => setBookId(event.target.value)}
          >
            {writable.map((book) => (
              <option key={book.id} value={book.id}>
                {book.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Annuler
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </div>
    </form>
  );
}
