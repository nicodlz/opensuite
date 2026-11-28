import * as React from "react";
import type { MailAction, Mailbox } from "@opensuite/contracts";
import { useState } from "react";
import { Icon } from "../ui/icons.tsx";
import { BottomSheet, SheetItem } from "./bottom-sheet.tsx";
import {
  LabelMenu,
  MoveMenu,
  ToolButton,
  junkAction,
  moveTargets,
  toggleLabel,
} from "./menus.tsx";

type Position = { index: number; total: number };
type Step = (direction: "next" | "previous") => void;

/** Newer and older conversations of the list, with the current position. */
function Pager({ position, onStep }: { position: Position; onStep: Step }) {
  if (position.total === 0 || position.index < 0) return null;
  return (
    <div className="toolbar-group toolbar-pager">
      <span>
        {position.index + 1} sur {position.total}
      </span>
      <ToolButton
        icon="chevronLeft"
        label="Conversation plus récente"
        title="Plus récente (K)"
        disabled={position.index <= 0}
        onClick={() => onStep("previous")}
      />
      <ToolButton
        icon="chevronRight"
        label="Conversation plus ancienne"
        title="Plus ancienne (J)"
        disabled={position.index >= position.total - 1}
        onClick={() => onStep("next")}
      />
    </div>
  );
}

type Props = {
  folder: Mailbox | undefined;
  mailboxes: Mailbox[];
  labels: string[];
  starred: boolean;
  position: Position;
  onBack: () => void;
  onAction: (change: MailAction) => void;
  onStep: Step;
};

/** On phones, the actions that do not fit in the bar, in a bottom sheet. */
function MoreSheet({
  folder,
  mailboxes,
  labels,
  starred,
  position,
  onAction,
  onStep,
}: Props) {
  const [open, setOpen] = useState(false);
  const junk = junkAction(folder, mailboxes);
  const custom = mailboxes.filter((item) => item.role === "custom");
  return (
    <>
      <ToolButton
        icon="more"
        label="Plus d’actions"
        className="reading-more"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      />
      <BottomSheet open={open} onOpenChange={setOpen} title="Actions">
        <SheetItem
          icon={<Icon name="star" filled={starred} />}
          onSelect={() => onAction({ type: "star", value: !starred })}
        >
          {starred ? "Ne plus suivre" : "Suivre"}
        </SheetItem>
        {junk && (
          <SheetItem
            icon={<Icon name="junk" />}
            onSelect={() => onAction(junk.change)}
          >
            {junk.label}
          </SheetItem>
        )}
        <SheetItem
          icon={<Icon name="chevronLeft" />}
          disabled={position.index <= 0}
          onSelect={() => onStep("previous")}
        >
          Conversation plus récente
        </SheetItem>
        <SheetItem
          icon={<Icon name="chevronRight" />}
          disabled={position.index >= position.total - 1}
          onSelect={() => onStep("next")}
        >
          Conversation plus ancienne
        </SheetItem>
        <p className="sheet-section">Déplacer vers</p>
        {moveTargets(folder, mailboxes).map((item) => (
          <SheetItem
            key={item.id}
            icon={<Icon name="move" />}
            onSelect={() => onAction({ type: "move", mailboxId: item.id })}
          >
            {item.name}
          </SheetItem>
        ))}
        {custom.length > 0 && <p className="sheet-section">Libellés</p>}
        {custom.map((item) => (
          <SheetItem
            key={item.id}
            icon={<Icon name="label" />}
            pressed={labels.includes(item.id)}
            onSelect={() =>
              onAction({ type: "labels", labels: toggleLabel(labels, item.id) })
            }
          >
            {item.name}
          </SheetItem>
        ))}
      </BottomSheet>
    </>
  );
}

/**
 * The open conversation's actions. It stays mounted while the reader moves
 * between conversations or waits for one to load, so a focused button keeps
 * focus. Back appears where the reader covers the list.
 */
export function ReadingToolbar(props: Props) {
  const {
    folder,
    mailboxes,
    labels,
    starred,
    position,
    onBack,
    onAction,
    onStep,
  } = props;
  const inTrash = folder?.role === "trash";
  const inArchive = folder?.role === "archive";
  const junk = junkAction(folder, mailboxes);
  return (
    <div className="reading-toolbar">
      <ToolButton
        icon="back"
        label="Retour"
        title="Retour à la liste (U)"
        className="reading-back"
        onClick={onBack}
      />
      <div className="toolbar-group">
        {!inArchive && (
          <ToolButton
            icon="archive"
            label="Archiver"
            title="Archiver (E)"
            onClick={() => onAction({ type: "archive" })}
          />
        )}
        {junk && (
          <ToolButton
            icon="junk"
            label={junk.label}
            title={`${junk.label} (!)`}
            className="reading-wide"
            onClick={() => onAction(junk.change)}
          />
        )}
        <ToolButton
          icon="trash"
          label={inTrash ? "Supprimer définitivement" : "Supprimer"}
          title={inTrash ? "Supprimer définitivement" : "Supprimer (#)"}
          onClick={() => onAction({ type: inTrash ? "delete" : "trash" })}
        />
      </div>
      <div className="toolbar-group">
        <ToolButton
          icon="unread"
          label="Marquer comme non lu"
          title="Marquer comme non lu (Maj+U)"
          onClick={() => onAction({ type: "read", value: false })}
        />
        <span className="reading-wide toolbar-group">
          <MoveMenu folder={folder} mailboxes={mailboxes} onAction={onAction} />
          <LabelMenu
            mailboxes={mailboxes}
            labels={labels}
            onAction={onAction}
          />
          <ToolButton
            icon="star"
            label={starred ? "Ne plus suivre" : "Suivre"}
            title="Suivre (S)"
            className={starred ? "starred" : ""}
            filled={starred}
            aria-pressed={starred}
            onClick={() => onAction({ type: "star", value: !starred })}
          />
        </span>
      </div>
      <Pager position={position} onStep={onStep} />
      <MoreSheet {...props} />
    </div>
  );
}
