import * as React from "react";
import { MoreMenu, type MenuAction } from "./action-menu.tsx";
import { Glyph, type GlyphName } from "./glyphs.tsx";

const count = (value: number, one: string, many: string) =>
  `${value.toLocaleString("fr-FR")}\u00a0${value === 1 ? one : many}`;

export type BarAction = { id: string; label: string; icon: GlyphName; onSelect: () => void; disabled?: boolean | undefined };

/** Replaces the header while items are selected, as in Google Drive. */
export function SelectionBar({
  total,
  primary,
  more,
  onClear,
  onAll,
}: {
  total: number;
  primary: BarAction[];
  more: MenuAction[];
  onClear: () => void;
  onAll: () => void;
}) {
  return (
    <div className="selection-bar" role="toolbar" aria-label={`Actions pour ${count(total, "élément sélectionné", "éléments sélectionnés")}`}>
      <button type="button" className="mono-icon-button" aria-label="Désélectionner" onClick={onClear}>
        <Glyph name="close" />
      </button>
      <span className="selection-bar-count" aria-live="polite">
        {count(total, "sélectionné", "sélectionnés")}
      </span>
      <div className="selection-bar-actions">
        {primary.map((action) => (
          <button
            key={action.id}
            type="button"
            className="mono-icon-button"
            aria-label={action.label}
            title={action.label}
            disabled={action.disabled}
            onClick={action.onSelect}
          >
            <Glyph name={action.icon} />
          </button>
        ))}
        <MoreMenu
          label="Plus d’actions"
          actions={[{ id: "all", label: "Tout sélectionner", icon: "checkCircle", shortcut: "Ctrl+A", onSelect: onAll }, ...more]}
        />
      </div>
    </div>
  );
}
