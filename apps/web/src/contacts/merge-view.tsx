import * as React from "react";
import type { Contact } from "@opensuite/contracts";
import { useState } from "react";
import { Button } from "../ui/button.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { Avatar } from "./avatar.tsx";
import { displayName, merge } from "./model.ts";

/** "Merge & fix": probable duplicates, each mergeable in one tap. */
export function MergeView({
  groups,
  onBack,
  onMerge,
}: {
  groups: Contact[][];
  onBack: () => void;
  onMerge: (group: Contact[]) => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const shown = groups.filter((group) => !dismissed.includes(group[0]?.id ?? ""));
  async function run(group: Contact[]) {
    setBusy(group[0]?.id ?? null);
    try {
      await onMerge(group);
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="contact-merge" aria-labelledby="merge-title">
      <header className="contact-detail-bar">
        <button type="button" className="mono-icon-button" aria-label="Retour à la liste" onClick={onBack}>
          <Glyph name="back" />
        </button>
        <h1 id="merge-title" className="contact-editor-title">
          Fusionner et corriger
        </h1>
        {shown.length > 1 && (
          <Button
            disabled={busy !== null}
            onClick={() => {
              setBusy("all");
              void shown
                .reduce<Promise<void>>(async (previous, group) => {
                  await previous;
                  await onMerge(group);
                }, Promise.resolve())
                .finally(() => setBusy(null));
            }}
          >
            Tout fusionner
          </Button>
        )}
      </header>
      {shown.length === 0 ? (
        <div className="mono-empty">
          <span className="mono-empty-art">
            <Glyph name="checkCircle" size={40} />
          </span>
          <strong>Aucun doublon</strong>
          <p>Vos contacts sont en ordre. Les contacts qui partagent un nom ou une adresse e-mail apparaîtront ici.</p>
        </div>
      ) : (
        <ul className="merge-groups">
          {shown.map((group) => {
            const result = merge(group);
            const key = group[0]?.id ?? "";
            return (
              <li key={key} className="merge-card">
                <p className="merge-title">
                  {group.length} contacts semblent concerner {result.name || displayName(group[0] ?? { name: "", emails: [] })}
                </p>
                <ul className="merge-members">
                  {group.map((contact) => (
                    <li key={contact.id}>
                      <Avatar contact={contact} size={36} />
                      <span>
                        <strong>{displayName(contact)}</strong>
                        <small>{contact.emails.join(", ") || "Aucune adresse e-mail"}</small>
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="merge-actions">
                  <Button variant="ghost" onClick={() => setDismissed((current) => [...current, key])}>
                    Ignorer
                  </Button>
                  <Button disabled={busy !== null} onClick={() => void run(group)}>
                    {busy === key ? "Fusion…" : "Fusionner"}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
