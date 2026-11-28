import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icons.tsx";
import { TextField } from "../ui/text-field.tsx";
import { vars } from "./css-vars.ts";
import { calendarPalette, textColorFor } from "./format.ts";

/** Name and color of a new calendar. */
export function NewCalendarForm({
  busy,
  error,
  onCreate,
}: {
  busy: boolean;
  error: string;
  onCreate: (input: { name: string; color: string }) => void;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(calendarPalette[0]?.color ?? "#6d4bd8");
  const [invalid, setInvalid] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.focus(), []);
  return (
    <form
      className="cal-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) {
          setInvalid("Saisissez un nom d’agenda, par exemple « Famille ».");
          return;
        }
        onCreate({ name: name.trim(), color });
      }}
    >
      <TextField
        ref={nameRef}
        label="Nom"
        maxLength={100}
        value={name}
        error={invalid || error}
        onChange={(event) => {
          setName(event.target.value);
          setInvalid("");
        }}
        onBlur={() => {
          if (!name.trim())
            setInvalid("Saisissez un nom d’agenda, par exemple « Famille ».");
        }}
      />
      <fieldset className="cal-palette">
        <legend className="field-label">Couleur</legend>
        {calendarPalette.map((item) => (
          <label
            key={item.color}
            className="cal-palette-item"
            title={item.name}
          >
            <input
              type="radio"
              name="calendar-color"
              value={item.color}
              checked={color === item.color}
              onChange={() => setColor(item.color)}
            />
            <span
              style={vars({
                "--chip": item.color,
                "--chip-text": textColorFor(item.color),
              })}
              aria-hidden="true"
            >
              {color === item.color && (
                <Icon name="check" size={14} strokeWidth={3} />
              )}
            </span>
            <span className="visually-hidden">{item.name}</span>
          </label>
        ))}
      </fieldset>
      <div className="dialog-actions cal-dialog-actions">
        <Button type="submit" disabled={busy}>
          {busy ? "Création…" : "Créer l’agenda"}
        </Button>
      </div>
    </form>
  );
}
