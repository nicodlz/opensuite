import * as React from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import type { RefObject } from "react";
import { MoreMenu, type MenuAction } from "../ui/action-menu.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import type { Dnd } from "./drop.ts";
import type { Place } from "./location.ts";
import {
  dateFilters,
  sortLabels,
  typeFilters,
  type DateFilter,
  type Sort,
  type SortKey,
  type TypeFilter,
} from "./model.ts";
import type { Crumb } from "./queries.ts";

type Filters = { type: TypeFilter | null; date: DateFilter | null };

function Breadcrumbs({
  crumbs,
  place,
  canMove,
  dnd,
  folderActions,
  headingRef,
  onCrumb,
}: {
  crumbs: Crumb[];
  place: Place;
  canMove: boolean;
  dnd: Dnd;
  folderActions: MenuAction[];
  headingRef: RefObject<HTMLHeadingElement | null>;
  onCrumb: (index: number) => void;
}) {
  const ids = crumbs.map((crumb) => crumb.id);
  const last = crumbs.length - 1;
  return (
    <nav aria-label="Fil d’Ariane" className="drive-crumbs">
      <ol>
        {crumbs.map((crumb, index) => {
          const key = `crumb:${index}`;
          const accepts = place === "drive" || (place === "shared" && crumb.id !== null);
          const props = accepts
            ? dnd.targetProps({ key, id: crumb.id, name: crumb.name, path: ids.slice(0, index + 1), files: true, items: canMove })
            : {};
          return (
            <li key={crumb.id ?? "root"}>
              {index > 0 && <Glyph name="chevronRight" size={18} className="drive-crumb-sep" />}
              {index === last ? (
                <h1 ref={headingRef} tabIndex={-1} className={`drive-title${dnd.highlight(key)}`} {...props}>
                  {folderActions.length > 0 ? (
                    <MoreMenu
                      label={`Actions sur ${crumb.name}`}
                      actions={folderActions}
                      align="start"
                      className="drive-title-button"
                      trigger={
                        <>
                          <span>{crumb.name}</span>
                          <Glyph name="chevronDown" size={18} />
                        </>
                      }
                    />
                  ) : (
                    <span className="drive-title-text">{crumb.name}</span>
                  )}
                </h1>
              ) : (
                <button
                  type="button"
                  className={`drive-crumb${dnd.highlight(key)}`}
                  onClick={() => onCrumb(index)}
                  {...props}
                >
                  {crumb.name}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function ChipMenu<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: readonly { id: T; label: string }[];
  onChange: (value: T | null) => void;
}) {
  const chosen = options.find((option) => option.id === value);
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button type="button" className={`mono-chip${chosen ? " is-active" : ""}`}>
          {chosen ? chosen.label : label}
          <Glyph name="chevronDown" size={16} />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu-content" align="start" sideOffset={4} collisionPadding={8}>
          <Menu.RadioGroup value={value ?? ""} onValueChange={(next) => onChange(options.find((option) => option.id === next)?.id ?? null)}>
            {options.map((option) => (
              <Menu.RadioItem key={option.id} value={option.id} className="menu-item">
                <span className="menu-check">
                  <Menu.ItemIndicator>
                    <Glyph name="check" size={18} />
                  </Menu.ItemIndicator>
                </span>
                {option.label}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
          {chosen && (
            <>
              <Menu.Separator className="menu-separator" />
              <Menu.Item className="menu-item" onSelect={() => onChange(null)}>
                <span className="menu-check" />
                Effacer
              </Menu.Item>
            </>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

function SortMenu({ sort, onSort }: { sort: Sort; onSort: (sort: Sort) => void }) {
  const keys: SortKey[] = ["name", "created", "size"];
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button type="button" className="mono-chip drive-sort-chip" aria-label={`Trier : ${sortLabels[sort.key]}`}>
          <Glyph name="sort" size={16} />
          {sortLabels[sort.key]}
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu-content" align="end" sideOffset={4} collisionPadding={8}>
          <div className="menu-label">Trier par</div>
          <Menu.RadioGroup value={sort.key} onValueChange={(key) => onSort({ ...sort, key: keys.find((value) => value === key) ?? "name" })}>
            {keys.map((key) => (
              <Menu.RadioItem key={key} value={key} className="menu-item">
                <span className="menu-check">
                  <Menu.ItemIndicator>
                    <Glyph name="check" size={18} />
                  </Menu.ItemIndicator>
                </span>
                {sortLabels[key]}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
          <Menu.Separator className="menu-separator" />
          <div className="menu-label">Ordre</div>
          <Menu.RadioGroup value={sort.descending ? "desc" : "asc"} onValueChange={(order) => onSort({ ...sort, descending: order === "desc" })}>
            <Menu.RadioItem value="asc" className="menu-item">
              <span className="menu-check">
                <Menu.ItemIndicator>
                  <Glyph name="check" size={18} />
                </Menu.ItemIndicator>
              </span>
              {sort.key === "name" ? "De A à Z" : sort.key === "size" ? "Du plus petit au plus grand" : "Du plus ancien au plus récent"}
            </Menu.RadioItem>
            <Menu.RadioItem value="desc" className="menu-item">
              <span className="menu-check">
                <Menu.ItemIndicator>
                  <Glyph name="check" size={18} />
                </Menu.ItemIndicator>
              </span>
              {sort.key === "name" ? "De Z à A" : sort.key === "size" ? "Du plus grand au plus petit" : "Du plus récent au plus ancien"}
            </Menu.RadioItem>
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function DriveHeader(props: {
  crumbs: Crumb[];
  place: Place;
  title: string | null;
  canMove: boolean;
  dnd: Dnd;
  folderActions: MenuAction[];
  headingRef: RefObject<HTMLHeadingElement | null>;
  onCrumb: (index: number) => void;
  onUp: () => void;
  filters: Filters;
  onFilters: (filters: Filters) => void;
  sort: Sort;
  onSort: (sort: Sort) => void;
  view: "list" | "grid";
  onView: (view: "list" | "grid") => void;
  details: boolean;
  onDetails: () => void;
}) {
  const { crumbs, filters, headingRef } = props;
  const deep = crumbs.length > 1;
  const filtered = filters.type !== null || filters.date !== null;
  return (
    <div className="drive-header">
      <div className="drive-header-row">
        {deep && (
          <button type="button" className="mono-icon-button drive-up" aria-label="Dossier parent" onClick={props.onUp}>
            <Glyph name="back" />
          </button>
        )}
        {props.title === null ? (
          <Breadcrumbs
            crumbs={crumbs}
            place={props.place}
            canMove={props.canMove}
            dnd={props.dnd}
            folderActions={props.folderActions}
            headingRef={headingRef}
            onCrumb={props.onCrumb}
          />
        ) : (
          <h1 ref={headingRef} tabIndex={-1} className="drive-title">
            <span className="drive-title-text">{props.title}</span>
          </h1>
        )}
        <div className="drive-header-tools">
          <fieldset className="drive-view-toggle">
            <legend className="visually-hidden">Affichage</legend>
            <button type="button" className="mono-icon-button" aria-label="Liste" aria-pressed={props.view === "list"} onClick={() => props.onView("list")}>
              <Glyph name="list" />
            </button>
            <button type="button" className="mono-icon-button" aria-label="Grille" aria-pressed={props.view === "grid"} onClick={() => props.onView("grid")}>
              <Glyph name="grid" />
            </button>
          </fieldset>
          <button
            type="button"
            className="mono-icon-button drive-details-toggle"
            aria-label="Afficher les informations"
            aria-pressed={props.details}
            onClick={props.onDetails}
          >
            <Glyph name="info" />
          </button>
        </div>
      </div>
      <fieldset className="drive-chips">
        <legend className="visually-hidden">Filtres</legend>
        <ChipMenu label="Type" value={filters.type} options={typeFilters} onChange={(type) => props.onFilters({ ...filters, type })} />
        <ChipMenu label="Date d’ajout" value={filters.date} options={dateFilters} onChange={(date) => props.onFilters({ ...filters, date })} />
        {filtered && (
          <button type="button" className="mono-chip drive-clear-filters" onClick={() => props.onFilters({ type: null, date: null })}>
            Effacer les filtres
          </button>
        )}
        <span className="drive-chips-spacer" />
        <SortMenu sort={props.sort} onSort={props.onSort} />
      </fieldset>
    </div>
  );
}
