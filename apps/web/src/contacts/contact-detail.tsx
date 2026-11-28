import * as React from "react";
import type { Contact } from "@opensuite/contracts";
import { MoreMenu, type MenuAction } from "../ui/action-menu.tsx";
import { Button } from "../ui/button.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { useToast } from "../ui/toast.tsx";
import { Avatar } from "./avatar.tsx";
import { displayName } from "./model.ts";
import type { AddressBook } from "./queries.ts";

/** One contact, as Google Contacts shows it: identity, quick actions, details. */
export function ContactDetail({
  contact,
  books,
  actions,
  onBack,
  onEdit,
}: {
  contact: Contact;
  books: AddressBook[];
  actions: MenuAction[];
  onBack: () => void;
  onEdit: () => void;
}) {
  const { notify } = useToast();
  const name = displayName(contact);
  const [email] = contact.emails;
  // Phone numbers come from the contract's JSContact map (read-only here).
  const phones = Object.entries(contact.phoneDetails ?? {}).map(
    ([id, phone]) => ({
      id,
      number: phone.number,
      label: typeof phone["label"] === "string" ? phone["label"] : undefined,
    }),
  );
  const labels = books.filter((book) =>
    contact.addressBookIds.includes(book.id),
  );
  function copy(value: string) {
    void navigator.clipboard.writeText(value).then(
      () => notify({ message: "Adresse copiée." }),
      () =>
        notify({
          message: "Copie impossible. Sélectionnez l’adresse pour la copier.",
        }),
    );
  }
  return (
    <article className="contact-detail" aria-labelledby="contact-detail-name">
      <header className="contact-detail-bar">
        <button
          type="button"
          className="mono-icon-button"
          aria-label="Retour à la liste"
          onClick={onBack}
        >
          <Glyph name="back" />
        </button>
        <span className="contact-detail-spacer" />
        <Button variant="secondary" size="small" onClick={onEdit}>
          <Glyph name="edit" size={18} /> Modifier
        </Button>
        <MoreMenu label="Plus d’actions" actions={actions} />
      </header>
      <div className="contact-hero">
        <Avatar contact={contact} size={112} />
        <div>
          <h1 id="contact-detail-name" className="selectable">
            {name}
          </h1>
          {labels.length > 0 && (
            <ul className="contact-labels" aria-label="Libellés">
              {labels.map((book) => (
                <li key={book.id}>
                  <Glyph name="label" size={16} /> {book.name}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="contact-quick">
        {email ? (
          <a className="contact-quick-action" href={`mailto:${email}`}>
            <span>
              <Glyph name="mail" />
            </span>
            E-mail
          </a>
        ) : (
          <span className="contact-quick-action is-disabled">
            <span>
              <Glyph name="mail" />
            </span>
            E-mail
          </span>
        )}
        <button type="button" className="contact-quick-action" onClick={onEdit}>
          <span>
            <Glyph name="edit" />
          </span>
          Modifier
        </button>
      </div>
      <section className="contact-card">
        <h2>Coordonnées</h2>
        {contact.emails.length === 0 ? (
          <p className="contact-muted">
            Aucune adresse e-mail.{" "}
            <button type="button" className="contact-link" onClick={onEdit}>
              Ajouter une adresse
            </button>
          </p>
        ) : (
          <ul className="contact-emails">
            {contact.emails.map((address) => (
              <li key={address}>
                <Glyph name="mail" />
                <a href={`mailto:${address}`} className="selectable">
                  {address}
                </a>
                <button
                  type="button"
                  className="mono-icon-button"
                  aria-label={`Copier ${address}`}
                  title="Copier"
                  onClick={() => copy(address)}
                >
                  <Glyph name="copy" size={18} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {phones.length > 0 && (
          <ul className="contact-emails" aria-label="Téléphones">
            {phones.map(({ id, number, label }) => (
              <li key={id}>
                <Glyph name="person" />
                <a
                  href={`tel:${number.replaceAll(/[^\d+]/g, "")}`}
                  className="selectable"
                >
                  {number}
                  {label ? (
                    <span className="contact-muted"> · {label}</span>
                  ) : null}
                </a>
                <button
                  type="button"
                  className="mono-icon-button"
                  aria-label={`Copier ${number}`}
                  title="Copier"
                  onClick={() => copy(number)}
                >
                  <Glyph name="copy" size={18} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
