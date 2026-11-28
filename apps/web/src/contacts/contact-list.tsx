import * as React from "react";
import type { Contact } from "@opensuite/contracts";
import { useRef } from "react";
import { Avatar } from "./avatar.tsx";
import { displayName, type Section } from "./model.ts";

const LONG_PRESS_MS = 450;

function useLongPress(onLongPress: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fired = useRef(false);
  const cancel = () => clearTimeout(timer.current);
  return {
    fired,
    handlers: {
      onPointerDown: (event: React.PointerEvent) => {
        if (event.pointerType === "mouse") return;
        fired.current = false;
        timer.current = setTimeout(() => {
          fired.current = true;
          if ("vibrate" in navigator) navigator.vibrate(15);
          onLongPress();
        }, LONG_PRESS_MS);
      },
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel,
      onContextMenu: (event: React.MouseEvent) => {
        if (fired.current) event.preventDefault();
      },
    },
  };
}

function Row({
  contact,
  active,
  selected,
  selecting,
  onOpen,
  onToggle,
}: {
  contact: Contact;
  active: boolean;
  selected: boolean;
  selecting: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const press = useLongPress(onToggle);
  const name = displayName(contact);
  return (
    <li
      className={`contact-row ${active ? "active" : ""} ${selected ? "selected" : ""}`}
    >
      <label className="contact-check" aria-label={`Sélectionner ${name}`}>
        <input type="checkbox" checked={selected} onChange={onToggle} />
        <span className="contact-check-avatar">
          {selected ? (
            <span className="contact-avatar contact-avatar-checked">✓</span>
          ) : (
            <Avatar name={name} />
          )}
        </span>
      </label>
      <button
        type="button"
        className="contact-row-main"
        aria-current={active ? "true" : undefined}
        {...press.handlers}
        onClick={() => {
          if (press.fired.current) return;
          if (selecting) onToggle();
          else onOpen();
        }}
      >
        <span className="contact-row-name">{name}</span>
        {contact.emails[0] && (
          <span className="contact-row-email">{contact.emails[0]}</span>
        )}
      </button>
    </li>
  );
}

export function ContactList({
  sections,
  activeId,
  selected,
  onOpen,
  onToggle,
}: {
  sections: Section[];
  activeId: string | undefined;
  selected: ReadonlySet<string>;
  onOpen: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const jump = (letter: string) =>
    listRef.current
      ?.querySelector(`[data-letter="${letter}"]`)
      ?.scrollIntoView({ block: "start" });
  return (
    <div className="contact-list-wrap">
      <div className="contact-list" ref={listRef}>
        {sections.map((section) => (
          <section
            key={section.letter}
            data-letter={section.letter}
            aria-labelledby={`contacts-letter-${section.letter}`}
          >
            <h2
              className="contact-section"
              id={`contacts-letter-${section.letter}`}
            >
              {section.letter}
            </h2>
            <ul>
              {section.contacts.map((contact) => (
                <Row
                  key={contact.id}
                  contact={contact}
                  active={contact.id === activeId}
                  selected={selected.has(contact.id)}
                  selecting={selected.size > 0}
                  onOpen={() => onOpen(contact.id)}
                  onToggle={() => onToggle(contact.id)}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {sections.length > 1 && (
        <nav className="contact-index" aria-label="Index alphabétique">
          {sections.map((section) => (
            <button
              key={section.letter}
              type="button"
              aria-label={`Aller à la lettre ${section.letter}`}
              onClick={() => jump(section.letter)}
              onPointerMove={(event) => {
                if (event.buttons === 0 && event.pointerType === "mouse")
                  return;
                const target = document.elementFromPoint(
                  event.clientX,
                  event.clientY,
                );
                const letter =
                  target instanceof HTMLElement ? target.dataset["jump"] : null;
                if (letter) jump(letter);
              }}
              data-jump={section.letter}
            >
              {section.letter}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
