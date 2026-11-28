import * as React from "react";
import type { RefObject } from "react";
import { Icon } from "../ui/icons.tsx";

/**
 * The event search field in the top bar. On phones it replaces the title
 * while open; Back (the arrow) closes it and clears the search.
 */
export function SearchBox({
  inputRef,
  value,
  phone,
  onChange,
  onSubmit,
  onClose,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  phone: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}) {
  return (
    <div className={`shell-searchbox ${phone ? "cal-phone-search" : ""}`}>
      {phone ? (
        <button
          type="button"
          className="cal-search-back"
          aria-label="Fermer la recherche"
          onClick={onClose}
        >
          <Icon name="back" />
        </button>
      ) : (
        <Icon name="search" />
      )}
      <label className="visually-hidden" htmlFor="calendar-search">
        Rechercher des événements
      </label>
      <input
        ref={inputRef}
        id="calendar-search"
        type="search"
        placeholder="Rechercher des événements"
        autoComplete="off"
        enterKeyHint="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onSubmit();
          if (event.key === "Escape" && value) {
            event.preventDefault();
            onChange("");
          } else if (event.key === "Escape" && phone) {
            event.preventDefault();
            onClose();
          }
        }}
      />
      {value && (
        <button
          type="button"
          aria-label="Effacer la recherche"
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
        >
          <Icon name="close" size={16} />
        </button>
      )}
    </div>
  );
}
