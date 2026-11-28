import * as React from "react";
import { useState } from "react";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { category, categoryGlyph, count, type DriveEntry } from "./model.ts";
import type { Conflict, UploadItem, Uploads } from "./uploads.ts";

const statusText: Record<UploadItem["status"], string> = {
  queued: "En attente",
  uploading: "Importation",
  checking: "Vérification",
  finalizing: "Finalisation",
  done: "Importé",
  skipped: "Ignoré",
  failed: "Échec",
};
const asEntry = (item: UploadItem): DriveEntry => ({
  id: item.key,
  ownerId: "",
  parentId: null,
  name: item.name,
  kind: "file",
  state: "ready",
  size: item.size,
  contentType: null,
  trashedAt: null,
  createdAt: "",
});

function Ring({ value }: { value: number }) {
  const circumference = 2 * Math.PI * 9;
  return (
    <svg viewBox="0 0 24 24" width={24} height={24} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="var(--line-soft)" strokeWidth="3" />
      <circle
        cx="12"
        cy="12"
        r="9"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - value)}
        transform="rotate(-90 12 12)"
        style={{ transition: "stroke-dashoffset 200ms linear" }}
      />
    </svg>
  );
}

function StatusMark({ item }: { item: UploadItem }) {
  if (item.status === "done") return <Glyph name="checkCircle" size={22} />;
  if (item.status === "failed")
    return <Glyph name="alert" size={22} className="upload-failed" />;
  if (item.status === "skipped")
    return <span className="upload-skipped">Ignoré</span>;
  return <Ring value={item.status === "queued" ? 0 : item.progress} />;
}

/** Floating progress panel of the uploads of this session. */
export function UploadPanel({ uploads }: { uploads: Uploads }) {
  const [collapsed, setCollapsed] = useState(false);
  const { items, active } = uploads;
  if (items.length === 0) return null;
  const done = items.filter((item) => item.status === "done").length;
  const failed = items.filter((item) => item.status === "failed").length;
  const overall =
    items.reduce((sum, item) => sum + item.progress * Math.max(1, item.size), 0) /
    Math.max(1, items.reduce((sum, item) => sum + Math.max(1, item.size), 0));
  const title = active
    ? `Importation de ${count(items.length - done, "élément")}…`
    : failed > 0
      ? `${count(done, "importation terminée", "importations terminées")}, ${count(failed, "échec")}`
      : count(done, "importation terminée", "importations terminées");
  return (
    <section className={`upload-panel${collapsed ? " is-collapsed" : ""}`} aria-label="Importations">
      <header className="upload-panel-head">
        <output className="upload-panel-title">{title}</output>
        <button
          type="button"
          className="mono-icon-button"
          aria-label={collapsed ? "Développer le panneau" : "Réduire le panneau"}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        >
          <Glyph name={collapsed ? "arrowUp" : "chevronDown"} />
        </button>
        {!active && (
          <button
            type="button"
            className="mono-icon-button"
            aria-label="Fermer le panneau des importations"
            onClick={uploads.dismiss}
          >
            <Glyph name="close" />
          </button>
        )}
      </header>
      {active && (
        <div className="upload-panel-bar">
          <progress max={1} value={overall} aria-label="Progression de l’importation" />
          <Button variant="ghost" size="small" onClick={uploads.cancel}>
            Annuler
          </Button>
        </div>
      )}
      {!collapsed && (
        <ul className="upload-list">
          {items.slice(-100).map((item) => (
            <li key={item.key} className={`upload-row is-${item.status}`}>
              <Glyph name={categoryGlyph[category(asEntry(item))]} />
              <span className="upload-name">
                <span>{item.name}</span>
                <small>
                  {statusText[item.status]}
                  {item.destination ? ` · ${item.destination}` : ""}
                </small>
              </span>
              <span className="upload-status" aria-label={statusText[item.status]}>
                <StatusMark item={item} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "This name already exists here" for one file of an upload. */
export function ConflictDialog({ conflict }: { conflict: Conflict | null }) {
  const [all, setAll] = useState(false);
  return (
    <Dialog
      open={conflict !== null}
      onOpenChange={(open) => {
        if (!open) conflict?.resolve("skip", all);
      }}
    >
      {conflict && (
        <DialogContent
          title="Ce fichier existe déjà"
          description={
            conflict.replaceable
              ? `« ${conflict.name} » existe déjà à cet emplacement. Remplacez-le (le fichier actuel part dans la corbeille), conservez les deux ou ignorez-le.`
              : `« ${conflict.name} » existe déjà à cet emplacement. Conservez les deux ou ignorez-le.`
          }
          closeLabel="Fermer"
        >
          <label className="drive-check-line">
            <input
              type="checkbox"
              checked={all}
              onChange={(event) => setAll(event.target.checked)}
            />
            Appliquer à tous les conflits de cette importation
          </label>
          <div className="dialog-actions">
            <Button variant="secondary" onClick={() => conflict.resolve("skip", all)}>
              Ignorer
            </Button>
            <Button
              variant={conflict.replaceable ? "secondary" : "primary"}
              onClick={() => conflict.resolve("keep", all)}
            >
              Conserver les deux
            </Button>
            {conflict.replaceable && (
              <Button onClick={() => conflict.resolve("replace", all)}>
                Remplacer
              </Button>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
