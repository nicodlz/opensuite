import * as React from "react";
import { hueOf, initialsOf } from "./model.ts";

/** Round avatar with the contact's initials on a tone derived from the name. */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const initials = initialsOf(name) || "?";
  const style: React.CSSProperties & { "--avatar-hue": number } = {
    width: size,
    height: size,
    fontSize: size * 0.4,
    "--avatar-hue": hueOf(name),
  };
  return (
    <span className="contact-avatar" aria-hidden="true" style={style}>
      {initials}
    </span>
  );
}
