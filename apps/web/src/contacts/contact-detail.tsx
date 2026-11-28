import * as React from "react";
import type { Contact } from "@opensuite/contracts";
import { Icon } from "../ui/icons.tsx";
import { useToast } from "../ui/toast.tsx";
import { Avatar } from "./avatar.tsx";
import { displayName } from "./model.ts";

export function ContactDetail({
  contact,
  bookNames,
  onBack,
  onEdit,
  onDelete,
  onExport,
}: {
  contact: Contact;
  bookNames: string[];
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onExport: () => void;
}) {
  const { notify } = useToast();
  const name = displayName(contact);
  const primary = contact.emails[0];
  async function copy(email: string) {
    try {
      await navigator.clipboard.writeText(email);
      notify({ message: "Adresse copiée" });
    } catch {
      notify({ message: "Impossible de copier l’adresse" });
    }
  }
  return (
    <article className="contact-detail" aria-labelledby="contact-detail-name">
      <header className="contact-detail-bar">
        <button
          type="button"
          className="contact-icon-button contact-back"
          aria-label="Retour à la liste"
          onClick={onBack}
        >
          <Icon name="back" size={22} />
        </button>
        <span className="contact-detail-spacer" />
        <button
          type="button"
          className="contact-icon-button"
          aria-label="Modifier"
          onClick={onEdit}
        >
          <Icon name="edit" size={20} />
        </button>
        <button
          type="button"
          className="contact-icon-button"
          aria-label="Exporter en vCard"
          onClick={onExport}
        >
          <Icon name="download" size={20} />
        </button>
        <button
          type="button"
          className="contact-icon-button"
          aria-label="Supprimer"
          onClick={onDelete}
        >
          <Icon name="trash" size={20} />
        </button>
      </header>
      <div className="contact-hero">
        <Avatar name={name} size={112} />
        <h1 id="contact-detail-name">{name}</h1>
        {bookNames.length > 0 && (
          <p className="contact-books">
            {bookNames.map((book) => (
              <span key={book} className="contact-chip">
                {book}
              </span>
            ))}
          </p>
        )}
      </div>
      {primary && (
        <div className="contact-actions">
          <a className="contact-action" href={`mailto:${primary}`}>
            <span className="contact-action-icon">
              <Icon name="mail" size={22} />
            </span>
            E-mail
          </a>
          <button
            type="button"
            className="contact-action"
            onClick={() => void copy(primary)}
          >
            <span className="contact-action-icon">
              <Icon name="text" size={22} />
            </span>
            Copier
          </button>
        </div>
      )}
      <section className="contact-card" aria-label="Coordonnées">
        <h2>Coordonnées</h2>
        {contact.emails.length === 0 ? (
          <p className="contact-muted">Aucune adresse e-mail.</p>
        ) : (
          <ul>
            {contact.emails.map((email, index) => (
              <li key={email}>
                <Icon name="mail" />
                <a href={`mailto:${email}`}>
                  <span className="contact-value">{email}</span>
                  <span className="contact-muted">
                    {index === 0 ? "Principale" : "E-mail"}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
