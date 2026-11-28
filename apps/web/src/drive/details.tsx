import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../ui/button.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { command } from "./client.ts";
import type { Place } from "./location.ts";
import {
  category,
  categoryLabel,
  count,
  formatBytes,
  longDate,
  type DriveEntry,
} from "./model.ts";
import { Thumbnail } from "./thumbs.tsx";

function useAccess(entry: DriveEntry | null, enabled: boolean) {
  return useQuery({
    queryKey: ["drive", "shares", entry?.id ?? ""],
    enabled: enabled && entry !== null && entry.state === "ready",
    queryFn: async () => {
      const result = await command({ action: "shares", id: entry?.id ?? "" });
      if (!("shares" in result)) throw new Error("Unexpected Drive response");
      return result;
    },
  });
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="drive-detail-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * What Google Drive shows in its details pane: a preview, the type, size,
 * location, dates and who has access. With nothing selected, it describes
 * the current folder.
 */
export function DetailsContent({
  entry,
  place,
  location,
  selectedCount,
  onShare,
}: {
  entry: DriveEntry | null;
  place: Place;
  location: string;
  selectedCount: number;
  onShare: (entry: DriveEntry) => void;
}) {
  const owned = place === "drive" || place === "recent";
  const access = useAccess(entry, owned);
  if (selectedCount > 1)
    return (
      <div className="drive-details-empty">
        <Glyph name="checkCircle" size={40} />
        <p>{count(selectedCount, "élément sélectionné", "éléments sélectionnés")}</p>
      </div>
    );
  if (!entry)
    return (
      <div className="drive-details-empty">
        <Glyph name="info" size={40} />
        <p>Sélectionnez un fichier ou un dossier pour afficher ses informations.</p>
      </div>
    );
  const kind = category(entry);
  const shares = access.data?.shares ?? [];
  const links = access.data?.links ?? [];
  return (
    <div className="drive-details-body">
      <div className="drive-details-preview">
        <Thumbnail entry={entry} trash={place === "trash"} />
      </div>
      {owned && (
        <section className="drive-details-access">
          <h3>Accès</h3>
          {access.isPending ? (
            <p className="drive-muted">Chargement…</p>
          ) : access.isError ? (
            <p className="drive-muted">Impossible de charger les accès.</p>
          ) : (
            <>
              <div className="drive-access-avatars">
                <span className="mono-avatar" title="Vous">
                  V
                </span>
                {shares.slice(0, 5).map((share) => (
                  <span key={share.id} className="mono-avatar is-outline" title={share.address ?? "Compte indisponible"}>
                    {(share.address ?? "?").slice(0, 1)}
                  </span>
                ))}
              </div>
              <p className="drive-muted">
                {shares.length === 0
                  ? "Privé : vous seul y avez accès."
                  : `Partagé avec ${count(shares.length, "personne")}.`}
                {links.length > 0 && ` ${count(links.length, "lien public actif", "liens publics actifs")}.`}
              </p>
            </>
          )}
          <Button variant="secondary" size="small" onClick={() => onShare(entry)} disabled={entry.state !== "ready"}>
            <Glyph name="share" size={18} /> Gérer l’accès
          </Button>
        </section>
      )}
      <section>
        <h3>Détails du {kind === "folder" ? "dossier" : "fichier"}</h3>
        <dl className="drive-detail-list">
          <Row label="Type">{categoryLabel[kind]}{entry.contentType && kind !== "folder" ? ` (${entry.contentType})` : ""}</Row>
          {kind !== "folder" && <Row label="Taille">{formatBytes(entry.size)}</Row>}
          <Row label="Emplacement">{location}</Row>
          <Row label="Propriétaire">{place === "shared" ? "Un autre compte" : "Moi"}</Row>
          <Row label="Ajouté le">{longDate(entry.createdAt)}</Row>
          {entry.trashedAt && <Row label="Supprimé le">{longDate(entry.trashedAt)}</Row>}
          {entry.state !== "ready" && <Row label="État">Importation en cours</Row>}
        </dl>
      </section>
    </div>
  );
}

/** Right-hand pane on wide screens. */
export function DetailsPane(props: React.ComponentProps<typeof DetailsContent> & { onClose: () => void }) {
  const { onClose, ...content } = props;
  return (
    <aside className="drive-details" aria-label="Informations">
      <header className="drive-details-head">
        <h2>
          {content.entry ? (
            <>
              <Glyph name="info" /> <span>{content.entry.name}</span>
            </>
          ) : (
            "Informations"
          )}
        </h2>
        <button type="button" className="mono-icon-button" aria-label="Fermer les informations" onClick={onClose}>
          <Glyph name="close" />
        </button>
      </header>
      <DetailsContent {...content} />
    </aside>
  );
}
