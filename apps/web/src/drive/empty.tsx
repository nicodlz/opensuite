import * as React from "react";
import { Button } from "../ui/button.tsx";
import { Glyph, type GlyphName } from "../ui/glyphs.tsx";
import type { Place } from "./location.ts";

type Kind = Place | "search" | "error";
const copy: Record<Kind, { icon: GlyphName; title: string; text: string }> = {
  drive: {
    icon: "folder",
    title: "Déposez vos fichiers ici",
    text: "Faites glisser des fichiers ou des dossiers, ou utilisez le bouton « Nouveau ».",
  },
  recent: {
    icon: "clock",
    title: "Aucun fichier récent",
    text: "Les fichiers que vous ajoutez à Mon Drive apparaîtront ici.",
  },
  shared: {
    icon: "people",
    title: "Rien n’a été partagé avec vous",
    text: "Les fichiers et dossiers que d’autres personnes partagent avec vous apparaîtront ici.",
  },
  trash: {
    icon: "trash",
    title: "La corbeille est vide",
    text: "Les éléments placés dans la corbeille peuvent être restaurés ou supprimés définitivement.",
  },
  search: {
    icon: "search",
    title: "Aucun résultat",
    text: "Essayez avec d’autres mots-clés ou retirez des filtres.",
  },
  error: {
    icon: "alert",
    title: "Drive est momentanément indisponible",
    text: "Impossible de charger vos fichiers. Vérifiez votre connexion, puis réessayez.",
  },
};

export function EmptyState({
  kind,
  canCreate = false,
  onUpload,
  onRetry,
}: {
  kind: Kind;
  canCreate?: boolean;
  onUpload?: () => void;
  onRetry?: () => void;
}) {
  const { icon, title, text } = copy[kind];
  const folder = kind === "drive" || (kind === "shared" && canCreate);
  return (
    <div className="mono-empty" role={kind === "error" ? "alert" : undefined}>
      <span className="mono-empty-art">
        <Glyph name={icon} size={40} />
      </span>
      <strong>{folder ? "Ce dossier est vide" : title}</strong>
      <p>{folder ? copy.drive.text : text}</p>
      {kind === "error" && onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          <Glyph name="refresh" size={18} /> Réessayer
        </Button>
      )}
      {folder && canCreate && onUpload && (
        <Button variant="secondary" onClick={onUpload}>
          <Glyph name="upload" size={18} /> Importer des fichiers
        </Button>
      )}
    </div>
  );
}

/** Placeholder rows while a folder loads. */
export function ListSkeleton({ view }: { view: "list" | "grid" }) {
  return (
    <output className={`drive-skeleton is-${view}`} aria-label="Chargement des fichiers">
      {Array.from({ length: view === "grid" ? 8 : 9 }, (_, index) => (
        <span key={index} className="drive-skeleton-item">
          <span className="mono-skeleton drive-skeleton-icon" />
          <span className="mono-skeleton drive-skeleton-line" style={{ width: `${40 + ((index * 17) % 45)}%` }} />
        </span>
      ))}
    </output>
  );
}
