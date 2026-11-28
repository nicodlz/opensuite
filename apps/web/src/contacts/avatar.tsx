import * as React from "react";
import type { Contact } from "@opensuite/contracts";
import { initials } from "./model.ts";

/** Monochrome initials; the shade varies a little so neighbours differ. */
export function Avatar({ contact, size = 40 }: { contact: Pick<Contact, "name" | "emails">; size?: number }) {
  const source = contact.name || contact.emails[0] || "?";
  let seed = 0;
  for (let index = 0; index < source.length; index += 1) seed += source.charCodeAt(index);
  return (
    <span
      className={`mono-avatar contact-avatar shade-${seed % 4}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
      aria-hidden="true"
    >
      {initials(contact)}
    </span>
  );
}
