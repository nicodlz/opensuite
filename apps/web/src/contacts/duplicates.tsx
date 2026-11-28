import * as React from "react";
import type { Contact, ContactContent } from "@opensuite/contracts";
import { Button } from "../ui/button.tsx";
import { Avatar } from "./avatar.tsx";
import { displayName, merged } from "./model.ts";

export function DuplicatesView({
  groups,
  merging,
  onMerge,
}: {
  groups: Contact[][];
  merging: boolean;
  onMerge: (input: {
    keep: string;
    drop: string[];
    contact: ContactContent;
  }) => void;
}) {
  if (groups.length === 0)
    return (
      <div className="contact-empty">
        <h2>Aucun doublon</h2>
        <p>Vos contacts ne partagent ni nom ni adresse e-mail.</p>
      </div>
    );
  return (
    <ul className="contact-duplicates">
      {groups.map((group) => {
        const result = merged(group);
        const [keep, ...drop] = group;
        return (
          <li key={group.map((c) => c.id).join()} className="contact-card">
            <ul>
              {group.map((contact) => (
                <li key={contact.id} className="contact-duplicate-item">
                  <Avatar name={displayName(contact)} size={36} />
                  <span>
                    <span className="contact-value">
                      {displayName(contact)}
                    </span>
                    <span className="contact-muted">
                      {contact.emails.join(", ") || "Sans e-mail"}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="contact-muted">
              Résultat : {result.name}
              {result.emails.length > 0 && ` · ${result.emails.join(", ")}`}
            </p>
            <Button
              disabled={merging || keep === undefined}
              onClick={() =>
                keep &&
                onMerge({
                  keep: keep.id,
                  drop: drop.map((c) => c.id),
                  contact: result,
                })
              }
            >
              Fusionner {group.length} contacts
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
