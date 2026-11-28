import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import type { MailAction, Mailbox } from "@opensuite/contracts";
import {
  DropdownContent,
  DropdownItem,
  DropdownItemIndicator,
  DropdownMenu,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownTrigger,
} from "../ui/dropdown-menu.tsx";
import { Icon } from "../ui/icons.tsx";
import { LabelMenu, MoveMenu, ToolButton, junkAction } from "./menus.tsx";
import {
  setPrefs,
  swipeChoices,
  swipeLabels,
  undoSendChoices,
  useMailPrefs,
  type MailPrefs,
} from "./prefs.ts";
import { setPref, useDevicePrefs } from "./settings/model.ts";

function Choice<T extends string | number>({
  label,
  value,
  choices,
  names,
  onChange,
}: {
  label: string;
  value: T;
  choices: readonly T[];
  names: (choice: T) => string;
  onChange: (value: T) => void;
}) {
  return (
    <>
      <div className="menu-label">{label}</div>
      <DropdownRadioGroup
        value={String(value)}
        onValueChange={(next) => {
          const choice = choices.find((item) => String(item) === next);
          if (choice !== undefined) onChange(choice);
        }}
      >
        {choices.map((choice) => (
          <DropdownRadioItem
            key={String(choice)}
            className="menu-item"
            value={String(choice)}
          >
            <span className="menu-indicator">
              <DropdownItemIndicator>
                <Icon name="check" size={16} />
              </DropdownItemIndicator>
            </span>
            {names(choice)}
          </DropdownRadioItem>
        ))}
      </DropdownRadioGroup>
    </>
  );
}

const set =
  <K extends keyof MailPrefs>(key: K) =>
  (value: MailPrefs[K]) =>
    setPrefs({ [key]: value });

/** Density, reading pane, swipe actions and the recall delay of sending. */
function DisplayMenu() {
  const prefs = useMailPrefs();
  // Density is a per-device setting shared with Mail settings.
  const device = useDevicePrefs();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        <ToolButton icon="settings" label="Paramètres d’affichage" />
      </DropdownTrigger>
      <DropdownContent>
        <div className="menu-scroll">
          <Choice
            label="Densité"
            value={device.density}
            choices={["comfortable", "compact"] as const}
            names={(choice) =>
              choice === "compact" ? "Compacte" : "Confortable"
            }
            onChange={(value) => setPref("density", value)}
          />
          <Choice
            label="Volet de lecture"
            value={prefs.readingPane}
            choices={["right", "off"] as const}
            names={(choice) =>
              choice === "right"
                ? "À droite de la liste"
                : "Sans volet (plein écran)"
            }
            onChange={set("readingPane")}
          />
          <Choice
            label="Balayer vers la droite"
            value={prefs.swipeRight}
            choices={swipeChoices}
            names={(choice) => swipeLabels[choice]}
            onChange={set("swipeRight")}
          />
          <Choice
            label="Balayer vers la gauche"
            value={prefs.swipeLeft}
            choices={swipeChoices}
            names={(choice) => swipeLabels[choice]}
            onChange={set("swipeLeft")}
          />
          <Choice
            label="Annuler l’envoi pendant"
            value={prefs.undoSend}
            choices={undoSendChoices}
            names={(choice) =>
              choice === 0 ? "Désactivé" : `${String(choice)} secondes`
            }
            onChange={set("undoSend")}
          />
        </div>
        <DropdownItem
          className="menu-item"
          onSelect={() => void navigate({ to: "/mail/settings" })}
        >
          <Icon name="settings" size={16} />
          Tous les paramètres
        </DropdownItem>
      </DropdownContent>
    </DropdownMenu>
  );
}

type Props = {
  title: string;
  subtitle: string;
  count: number;
  checkedCount: number;
  allChecked: boolean;
  selectable: boolean;
  folder: Mailbox | undefined;
  mailboxes: Mailbox[];
  /** Labels shared by every ticked conversation. */
  checkedLabels: string[];
  refreshing: boolean;
  sort: "newest" | "oldest";
  onSort: (sort: "newest" | "oldest") => void;
  onToggleAll: () => void;
  onClear: () => void;
  onRefresh: () => void;
  onMarkAllRead: () => void;
  onAction: (change: MailAction) => void;
};

function BulkActions({ folder, mailboxes, checkedLabels, onAction }: Props) {
  const inTrash = folder?.role === "trash";
  const junk = junkAction(folder, mailboxes);
  return (
    <div
      className="bulk-actions"
      role="toolbar"
      aria-label="Actions sur la sélection"
    >
      {folder?.role !== "archive" && (
        <ToolButton
          icon="archive"
          label="Archiver la sélection"
          title="Archiver (E)"
          onClick={() => onAction({ type: "archive" })}
        />
      )}
      {junk && (
        <ToolButton
          icon="junk"
          label={junk.label}
          className="bulk-wide"
          onClick={() => onAction(junk.change)}
        />
      )}
      <ToolButton
        icon="trash"
        label={
          inTrash
            ? "Supprimer définitivement la sélection"
            : "Supprimer la sélection"
        }
        title={inTrash ? "Supprimer définitivement" : "Supprimer (#)"}
        onClick={() => onAction({ type: inTrash ? "delete" : "trash" })}
      />
      <ToolButton
        icon="check"
        label="Marquer la sélection comme lue"
        title="Marquer comme lu (Maj+I)"
        onClick={() => onAction({ type: "read", value: true })}
      />
      <ToolButton
        icon="unread"
        label="Marquer la sélection comme non lue"
        title="Marquer comme non lu (Maj+U)"
        onClick={() => onAction({ type: "read", value: false })}
      />
      <span className="bulk-wide toolbar-group">
        <MoveMenu folder={folder} mailboxes={mailboxes} onAction={onAction} />
        <LabelMenu
          mailboxes={mailboxes}
          labels={checkedLabels}
          onAction={onAction}
        />
      </span>
    </div>
  );
}

/**
 * Above the list: select all, refresh, sort and display settings; with
 * conversations ticked, the actions on them. On phones the bar for ticked
 * conversations covers the top bar, like a mail app's selection mode.
 */
export function ListToolbar(props: Props) {
  const {
    title,
    subtitle,
    checkedCount,
    allChecked,
    selectable,
    refreshing,
    sort,
  } = props;
  const selecting = checkedCount > 0;
  return (
    <div className={`list-heading ${selecting ? "selecting" : ""}`}>
      {selecting && (
        <ToolButton
          icon="close"
          label="Annuler la sélection"
          title="Annuler la sélection (Échap)"
          className="bulk-close"
          onClick={props.onClear}
        />
      )}
      {selectable && (
        <label
          className="list-check-target"
          title="Tout sélectionner (* puis A)"
        >
          <input
            type="checkbox"
            className="list-check"
            aria-label="Sélectionner toutes les conversations"
            checked={allChecked}
            ref={(element) => {
              if (element) element.indeterminate = selecting && !allChecked;
            }}
            onChange={props.onToggleAll}
          />
        </label>
      )}
      {selecting ? (
        <>
          <span className="bulk-count" aria-live="polite">
            {checkedCount} {checkedCount > 1 ? "sélectionnées" : "sélectionnée"}
          </span>
          <BulkActions {...props} />
        </>
      ) : (
        <>
          <div className="list-title">
            <h1 tabIndex={-1}>{title}</h1>
            <span>{subtitle}</span>
          </div>
          <div className="list-tools">
            <ToolButton
              icon="repeat"
              label="Actualiser"
              className={refreshing ? "spinning" : ""}
              onClick={props.onRefresh}
            />
            <DropdownMenu>
              <DropdownTrigger asChild>
                <ToolButton icon="more" label="Plus d’options de liste" />
              </DropdownTrigger>
              <DropdownContent>
                <DropdownItem
                  className="menu-item"
                  onSelect={props.onMarkAllRead}
                >
                  Tout marquer comme lu
                </DropdownItem>
                <div className="menu-label">Trier</div>
                <DropdownRadioGroup
                  value={sort}
                  onValueChange={(value) =>
                    props.onSort(value === "oldest" ? "oldest" : "newest")
                  }
                >
                  <DropdownRadioItem className="menu-item" value="newest">
                    <span className="menu-indicator">
                      <DropdownItemIndicator>
                        <Icon name="check" size={16} />
                      </DropdownItemIndicator>
                    </span>
                    Plus récentes d’abord
                  </DropdownRadioItem>
                  <DropdownRadioItem className="menu-item" value="oldest">
                    <span className="menu-indicator">
                      <DropdownItemIndicator>
                        <Icon name="check" size={16} />
                      </DropdownItemIndicator>
                    </span>
                    Plus anciennes d’abord
                  </DropdownRadioItem>
                </DropdownRadioGroup>
              </DropdownContent>
            </DropdownMenu>
            <DisplayMenu />
          </div>
        </>
      )}
    </div>
  );
}
