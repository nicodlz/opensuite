import * as React from "react";
import { useId, type ReactNode } from "react";
import { Icon } from "../../ui/icons.tsx";

type Option<T> = { value: T; label: string; hint?: string };

/** A radio group drawn as full-width 48px rows. */
export function Choice<T extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="mset-fieldset">
      <legend>{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="mset-option">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          <span className="mset-row-text">
            <span>{option.label}</span>
            {option.hint && <small>{option.hint}</small>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** An on/off switch row. */
export function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="mset-option mset-toggle">
      <span className="mset-row-text">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/** A titled group of settings rows. */
export function Group({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="mset-group" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      {description && <p className="mset-muted">{description}</p>}
      <div className="mset-card">{children}</div>
    </section>
  );
}

/** Says plainly that a setting cannot be saved yet, and why. */
export function Unavailable({ children }: { children: ReactNode }) {
  return (
    <p className="mset-notice" role="note">
      <Icon name="help" />
      <span>{children}</span>
    </p>
  );
}
