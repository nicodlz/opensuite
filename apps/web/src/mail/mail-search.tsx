import * as React from "react";
import type { MailSearch } from "@opensuite/contracts";
import { useRef, useState, type RefObject } from "react";
import {
  DropdownContent,
  DropdownItem,
  DropdownMenu,
  DropdownTrigger,
} from "../ui/dropdown-menu.tsx";
import { Icon } from "../ui/icons.tsx";
import { restingFocus } from "./focus.ts";
import { SearchFilters } from "./search-filters.tsx";

const day = 24 * 60 * 60 * 1000;
const periods = [
  { days: 7, label: "7 derniers jours" },
  { days: 30, label: "30 derniers jours" },
  { days: 365, label: "Dernière année" },
] as const;

/** The active filters, counted for the filter button. */
export const filterCount = (filters: MailSearch) =>
  Object.values(filters).filter((value) => value !== undefined && value !== "")
    .length;

/** The start of the period ending today, `days` long, as an ISO date. */
export function periodStart(days: number, now = new Date()) {
  const start = new Date(now.getTime() - days * day);
  start.setUTCHours(0, 0, 0, 0);
  return start.toISOString();
}

/** The search box of the top bar, with its panel of detailed filters. */
export function MailSearchBox({
  value,
  filters,
  inputRef,
  listRef,
  onChange,
  onFilters,
  focusAfter,
}: {
  value: string;
  filters: MailSearch;
  inputRef: RefObject<HTMLInputElement | null>;
  listRef: RefObject<HTMLElement | null>;
  onChange: (value: string) => void;
  onFilters: (filters: MailSearch) => void;
  focusAfter: (target: () => HTMLElement | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const count = filterCount(filters);
  return (
    <div className="mail-search-wrap" ref={wrap}>
      <div className="shell-searchbox">
        <Icon name="search" />
        <label className="visually-hidden" htmlFor="mail-search">
          Rechercher dans les messages
        </label>
        <input
          ref={inputRef}
          id="mail-search"
          type="search"
          enterKeyHint="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            // Clearing the search also hands the keyboard back to the list.
            onChange("");
            restingFocus(listRef.current)?.focus();
          }}
          placeholder="Rechercher"
          autoComplete="off"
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
            <Icon name="close" size={18} />
          </button>
        )}
        <button
          ref={button}
          type="button"
          aria-label="Filtres de recherche"
          title="Filtres de recherche"
          aria-expanded={open}
          aria-controls={open ? "mail-search-filters" : undefined}
          aria-pressed={count > 0}
          onClick={() => setOpen(!open)}
        >
          <Icon name="filter" />
        </button>
      </div>
      {open && (
        <SearchFilters
          id="mail-search-filters"
          container={wrap}
          filters={filters}
          onChange={onFilters}
          onClose={() => {
            setOpen(false);
            // Back to the button unless focus moved somewhere useful.
            focusAfter(() => button.current);
          }}
        />
      )}
    </div>
  );
}

function Chip({
  active,
  children,
  ...props
}: React.ComponentProps<"button"> & { active: boolean }) {
  return (
    <button
      type="button"
      className="filter-chip"
      aria-pressed={active}
      {...props}
    >
      {active && <Icon name="check" size={16} />}
      {children}
    </button>
  );
}

/**
 * Quick filters under the search while searching: one tap for unread mail,
 * attachments or a recent period; the sender filter shows what it holds.
 */
export function SearchChips({
  filters,
  onFilters,
}: {
  filters: MailSearch;
  onFilters: (filters: MailSearch) => void;
}) {
  const period = periods.find(
    (item) =>
      filters.after &&
      !filters.before &&
      filters.after === periodStart(item.days),
  );
  const custom = (filters.after || filters.before) && !period;
  return (
    <fieldset className="filter-chips">
      <legend className="visually-hidden">Filtres rapides</legend>
      <Chip
        active={filters.unread === true}
        onClick={() =>
          onFilters({ ...filters, unread: filters.unread ? undefined : true })
        }
      >
        Non lus
      </Chip>
      <Chip
        active={filters.hasAttachment === true}
        onClick={() =>
          onFilters({
            ...filters,
            hasAttachment: filters.hasAttachment ? undefined : true,
          })
        }
      >
        <Icon name="paperclip" size={16} />
        Pièces jointes
      </Chip>
      <DropdownMenu>
        <DropdownTrigger asChild>
          <Chip active={Boolean(period ?? custom)}>
            {period?.label ?? (custom ? "Période choisie" : "Période")}
            <Icon name="chevronDown" size={16} />
          </Chip>
        </DropdownTrigger>
        <DropdownContent>
          {periods.map((item) => (
            <DropdownItem
              key={item.days}
              className="menu-item"
              onSelect={() =>
                onFilters({
                  ...filters,
                  after: periodStart(item.days),
                  before: undefined,
                })
              }
            >
              {item.label}
            </DropdownItem>
          ))}
          <DropdownItem
            className="menu-item"
            onSelect={() =>
              onFilters({ ...filters, after: undefined, before: undefined })
            }
          >
            Toutes les dates
          </DropdownItem>
        </DropdownContent>
      </DropdownMenu>
      {filters.from && (
        <Chip
          active
          onClick={() => onFilters({ ...filters, from: undefined })}
          aria-label={`Retirer le filtre De : ${filters.from}`}
        >
          De : {filters.from}
          <Icon name="close" size={14} />
        </Chip>
      )}
      {filters.to && (
        <Chip
          active
          onClick={() => onFilters({ ...filters, to: undefined })}
          aria-label={`Retirer le filtre À : ${filters.to}`}
        >
          À : {filters.to}
          <Icon name="close" size={14} />
        </Chip>
      )}
      {filterCount(filters) > 0 && (
        <button
          type="button"
          className="link-button"
          onClick={() => onFilters({})}
        >
          Tout effacer
        </button>
      )}
    </fieldset>
  );
}
