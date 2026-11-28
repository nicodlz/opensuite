import * as React from "react";
import type { Contact } from "@opensuite/contracts";
import { useRef, type RefObject } from "react";
import { MoreMenu, type MenuAction } from "../ui/action-menu.tsx";
import { useLongPressSelect } from "../ui/gestures/long-press.ts";
import { SwipeRow } from "../ui/gestures/swipe-row.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import type { Selection } from "../ui/selection.ts";
import { useVirtualWindow } from "../ui/virtual.ts";
import { Avatar } from "./avatar.tsx";
import { displayName, letterOf } from "./model.ts";
import type { AddressBook } from "./queries.ts";

type Props = {
  contacts: Contact[];
  books: AddressBook[];
  selection: Selection;
  phone: boolean;
  scroller: RefObject<HTMLElement | null>;
  actions: (contact: Contact) => MenuAction[];
  onOpen: (contact: Contact) => void;
  onEdit: (contact: Contact) => void;
  onDelete: (contact: Contact) => void;
  onSheet: (contact: Contact) => void;
};

function Row({
  contact,
  index,
  letter,
  props,
}: {
  contact: Contact;
  index: number;
  letter: string | null;
  props: Props;
}) {
  const { selection, phone } = props;
  const selected = selection.has(contact.id);
  const selecting = selection.ids.length > 0;
  const touch = useRef(false);
  const name = displayName(contact);
  const [email] = contact.emails;
  const book = props.books.find((item) => contact.addressBookIds.includes(item.id));
  return (
    <SwipeRow
      className={`contact-row${selected ? " selected" : ""}`}
      data-index={index}
      data-contact-id={contact.id}
      disabled={!phone || selecting}
      start={
        email
          ? { label: "Écrire", icon: "mail", onCommit: () => window.location.assign(`mailto:${encodeURIComponent(email)}`) }
          : undefined
      }
      end={{ label: "Supprimer", icon: "trash", danger: true, onCommit: () => props.onDelete(contact) }}
    >
      <div className="contact-row-inner">
        <span className="contact-letter" aria-hidden="true">
          {letter}
        </span>
        <input
          type="checkbox"
          className="contact-check"
          checked={selected}
          aria-label={`Sélectionner ${name}`}
          data-no-long-press
          onChange={() => selection.toggle(contact.id)}
        />
        <button
          type="button"
          className="contact-main"
          aria-label={`${name}${email ? `, ${email}` : ""}`}
          aria-pressed={selecting ? selected : undefined}
          onPointerDown={(event) => {
            touch.current = event.pointerType !== "mouse";
          }}
          onClick={(event) => {
            if (selecting && (touch.current || event.ctrlKey || event.metaKey || event.shiftKey))
              return event.shiftKey
                ? selection.choose(contact.id, event)
                : selection.toggle(contact.id);
            return props.onOpen(contact);
          }}
        >
          <span className="contact-avatar-slot">
            {/* The avatar under the finger stays mounted; the mark covers it. */}
            <Avatar contact={contact} />
            {selected && phone && (
              <span className="drive-selected-mark contact-selected-mark">
                <Glyph name="check" size={20} />
              </span>
            )}
          </span>
          <span className="contact-name">
            <span className="contact-name-text">{name}</span>
            <small>{email ?? "Aucune adresse e-mail"}</small>
          </span>
          <span className="contact-cell contact-email">{email ?? ""}</span>
          <span className="contact-cell contact-book">{book?.name ?? ""}</span>
        </button>
        <span className="contact-tools">
          {!phone && (
            <>
              {email && (
                <a className="mono-icon-button" href={`mailto:${email}`} aria-label={`Écrire à ${name}`} title="Écrire">
                  <Glyph name="mail" />
                </a>
              )}
              <button type="button" className="mono-icon-button" aria-label={`Modifier ${name}`} title="Modifier" onClick={() => props.onEdit(contact)}>
                <Glyph name="edit" />
              </button>
            </>
          )}
          {phone ? (
            <button type="button" className="mono-icon-button" aria-label={`Plus d’actions pour ${name}`} data-no-long-press onClick={() => props.onSheet(contact)}>
              <Glyph name="moreVert" />
            </button>
          ) : (
            <MoreMenu label={`Plus d’actions pour ${name}`} actions={props.actions(contact)} />
          )}
        </span>
      </div>
    </SwipeRow>
  );
}

/**
 * The contact list as in Google Contacts on Android: rows with avatars and
 * the initial in the margin of the first contact of each letter. Long lists
 * render only what is on screen.
 */
export function ContactList(props: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const { contacts, selection } = props;
  const slice = useVirtualWindow(props.scroller, listRef, {
    count: contacts.length,
    columns: 1,
    rowHeight: props.phone ? 72 : 56,
  });
  useLongPressSelect(listRef, props.scroller, {
    onLongPress: (index) => {
      const contact = contacts[index];
      if (contact) selection.press(contact.id);
    },
    onRange: (_anchor, index) => {
      const contact = contacts[index];
      if (contact) selection.drag(contact.id);
    },
  });
  return (
    <div className={`contact-list${selection.ids.length > 0 ? " is-selecting" : ""}`}>
      <div className="contact-list-head" aria-hidden="true">
        <span />
        <span />
        <span>Nom</span>
        <span className="contact-cell">E-mail</span>
        <span className="contact-cell">Libellé</span>
        <span />
      </div>
      <div ref={listRef} style={{ paddingTop: slice.before, paddingBottom: slice.after }}>
        {contacts.slice(slice.start, slice.end).map((contact, offset) => {
          const index = slice.start + offset;
          const previous = contacts[index - 1];
          const letter = letterOf(contact);
          return (
            <Row
              key={contact.id}
              contact={contact}
              index={index}
              letter={!previous || letterOf(previous) !== letter ? letter : null}
              props={props}
            />
          );
        })}
      </div>
    </div>
  );
}
