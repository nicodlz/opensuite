import * as React from "react";
import type { ThreadSummary } from "@opensuite/contracts";
import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "../ui/icons.tsx";
import { mailKey } from "./client.ts";
import { initials, parseAddresses } from "./model.ts";
import {
  mergeRecipients,
  useRecipientSuggest,
  type Recipient,
} from "./recipients.ts";

type Page = { threads: ThreadSummary[] };

/** Splits a recipient field into finished entries and the text being typed. */
export function splitRecipients(value: string) {
  const parts = value.split(/[,;]/);
  const text = (parts.pop() ?? "").trimStart();
  return { chips: parts.map((part) => part.trim()).filter(Boolean), text };
}
/** Recipients as the comma-separated text the composer stores. */
export const joinRecipients = (chips: string[], text: string) =>
  [...chips, text].filter(Boolean).join(", ");

const chipLabel = (chip: string) =>
  /^\s*"?([^"<]+?)"?\s*<[^>]+>\s*$/.exec(chip)?.[1] ?? chip;
const chipValid = (chip: string) => parseAddresses(chip).invalid.length === 0;
const formatRecipient = (item: Recipient) =>
  item.name && item.name !== item.email
    ? `${item.name.replaceAll(/[<>,;"]/g, "")} <${item.email}>`
    : item.email;

/** Correspondents of the conversations already loaded in this session. */
function useKnownRecipients() {
  const client = useQueryClient();
  return () =>
    client
      .getQueriesData<InfiniteData<Page> | Page>({
        queryKey: [...mailKey, "threads"],
      })
      .flatMap(([, data]) =>
        data === undefined
          ? []
          : "pages" in data
            ? data.pages.flatMap((page) => page.threads)
            : data.threads,
      )
      .flatMap((thread) => thread.participants)
      .map((person) => ({ name: person.name ?? "", email: person.email }));
}

/** Suggestions for `text`, from the address book and recent mail. */
function useSuggestions(text: string, exclude: string[]) {
  const suggest = useRecipientSuggest();
  const known = useKnownRecipients();
  const [results, setResults] = useState<Recipient[]>([]);
  const excluded = exclude.join();
  useEffect(() => {
    const query = text.trim();
    if (!query) {
      setResults([]);
      return undefined;
    }
    let current = true;
    const local = known();
    setResults(mergeRecipients(query, [local], excluded.split(",")));
    const timer = window.setTimeout(() => {
      void (suggest ? suggest(query) : Promise.resolve([]))
        .catch(() => [])
        .then((remote) => {
          if (current)
            setResults(
              mergeRecipients(query, [remote, local], excluded.split(",")),
            );
          return undefined;
        });
    }, 150);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
    // `known` reads the cache at call time.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [text, excluded, suggest]);
  return results;
}

/**
 * A recipient field: finished addresses become removable chips, the text
 * being typed gets suggestions. A comma, semicolon, Enter or Tab finishes an
 * address; Backspace in an empty field takes the last chip back for editing.
 */
export function RecipientField({
  id,
  label,
  value,
  onChange,
  after,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  after?: ReactNode;
}) {
  const [state, setState] = useState(() => ({
    chips: splitRecipients(`${value},`).chips,
    text: "",
  }));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement | null>(null);
  const suggestions = useSuggestions(
    open ? state.text : "",
    state.chips.flatMap((chip) =>
      parseAddresses(chip).addresses.map((a) => a.email),
    ),
  );
  const shown = open && suggestions.length > 0;
  function update(chips: string[], text: string) {
    setState({ chips, text });
    onChange(joinRecipients(chips, text));
  }
  function commit(text = state.text) {
    const added = splitRecipients(`${text},`).chips;
    if (added.length) update([...state.chips, ...added], "");
  }
  function choose(item: Recipient) {
    update([...state.chips, formatRecipient(item)], "");
    setActive(0);
  }
  // Escape closes suggestions without also closing the composer around it.
  useEffect(() => {
    const element = input.current;
    if (!element || !shown) return undefined;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    };
    element.addEventListener("keydown", key);
    return () => element.removeEventListener("keydown", key);
  }, [shown]);
  return (
    <div className="compose-row recipient-row">
      <label htmlFor={id}>{label}</label>
      <div className="recipient-box">
        {state.chips.map((chip, index) => (
          <span
            key={`${chip}-${String(index)}`}
            className={`recipient-chip ${chipValid(chip) ? "" : "invalid"}`}
            title={chip}
          >
            <span className="recipient-initial" aria-hidden="true">
              {chipValid(chip) ? initials(chipLabel(chip)) : "!"}
            </span>
            <span className="recipient-name">{chipLabel(chip)}</span>
            {!chipValid(chip) && (
              <span className="visually-hidden">(adresse invalide)</span>
            )}
            <button
              type="button"
              aria-label={`Retirer ${chipLabel(chip)}`}
              onClick={(event) => {
                event.stopPropagation();
                update(
                  state.chips.filter((_, other) => other !== index),
                  state.text,
                );
              }}
            >
              <Icon name="close" size={14} />
            </button>
          </span>
        ))}
        <input
          ref={input}
          id={id}
          aria-describedby={shown ? `${listId}-hint` : undefined}
          value={state.text}
          autoComplete="off"
          inputMode="email"
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            commit();
          }}
          onChange={(event) => {
            const text = event.target.value;
            setOpen(true);
            setActive(0);
            if (/[,;]/.test(text)) {
              const { chips, text: rest } = splitRecipients(text);
              update([...state.chips, ...chips], rest);
            } else update(state.chips, text);
          }}
          onKeyDown={(event) => {
            const choice = shown ? suggestions[active] : undefined;
            if (event.key === "ArrowDown" && shown) {
              event.preventDefault();
              setActive((active + 1) % suggestions.length);
            } else if (event.key === "ArrowUp" && shown) {
              event.preventDefault();
              setActive((active - 1 + suggestions.length) % suggestions.length);
            } else if (
              (event.key === "Enter" || event.key === "Tab") &&
              !event.ctrlKey &&
              !event.metaKey &&
              (choice || state.text.trim())
            ) {
              if (event.key === "Enter") event.preventDefault();
              if (choice) choose(choice);
              else commit();
            } else if (
              event.key === "Backspace" &&
              !state.text &&
              state.chips.length
            ) {
              event.preventDefault();
              const last = state.chips.at(-1) ?? "";
              update(state.chips.slice(0, -1), last);
            }
          }}
        />
      </div>
      {after}
      {shown && (
        <div className="recipient-suggestions">
          <p
            className="visually-hidden"
            id={`${listId}-hint`}
            aria-live="polite"
          >
            {suggestions.length} suggestions : flèches haut et bas pour choisir,
            Entrée pour ajouter.
          </p>
          <ul aria-label="Suggestions">
            {suggestions.map((item, index) => (
              <li key={item.email}>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-current={index === active ? "true" : undefined}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => {
                    choose(item);
                    input.current?.focus();
                  }}
                >
                  <span className="recipient-initial" aria-hidden="true">
                    {initials(item.name || item.email)}
                  </span>
                  <span>
                    <strong>{item.name || item.email}</strong>
                    {item.name && <small>{item.email}</small>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
