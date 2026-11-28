import * as React from "react";
import type { MailAction, Mailbox } from "@opensuite/contracts";
import {
  DropdownContent,
  DropdownItem,
  DropdownMenu,
  DropdownTrigger,
} from "../ui/dropdown-menu.tsx";
import { Icon, type IconName } from "../ui/icons.tsx";

/** An icon button with a tooltip naming its shortcut. */
export function ToolButton({
  icon,
  label,
  title = label,
  className = "",
  filled,
  ...props
}: Omit<React.ComponentProps<"button">, "children"> & {
  icon: IconName;
  label: string;
  filled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`tool-button ${className}`}
      aria-label={label}
      title={title}
      {...props}
    >
      <Icon name={icon} {...(filled === undefined ? {} : { filled })} />
    </button>
  );
}

/** Folders a conversation can move to, other than its current folder. */
export function moveTargets(folder: Mailbox | undefined, mailboxes: Mailbox[]) {
  return mailboxes.filter(
    (item) => item.role !== "drafts" && item.id !== folder?.id,
  );
}

/** Junk, or back to the inbox from Junk, when the account has both. */
export function junkAction(
  folder: Mailbox | undefined,
  mailboxes: Mailbox[],
): { label: string; change: MailAction } | null {
  const junk = mailboxes.find((item) => item.role === "junk");
  const inbox = mailboxes.find((item) => item.role === "inbox");
  if (!junk || !inbox) return null;
  return folder?.id === junk.id
    ? { label: "Pas un spam", change: { type: "move", mailboxId: inbox.id } }
    : {
        label: "Signaler comme spam",
        change: { type: "move", mailboxId: junk.id },
      };
}

export function MoveMenu({
  folder,
  mailboxes,
  onAction,
  label = "Déplacer vers",
}: {
  folder: Mailbox | undefined;
  mailboxes: Mailbox[];
  onAction: (change: MailAction) => void;
  label?: string;
}) {
  const targets = moveTargets(folder, mailboxes);
  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        <ToolButton
          icon="move"
          label={label}
          title="Déplacer vers…"
          disabled={targets.length === 0}
        />
      </DropdownTrigger>
      <DropdownContent>
        <div className="menu-label">Déplacer vers</div>
        {targets.map((item) => (
          <DropdownItem
            key={item.id}
            className="menu-item"
            onSelect={() => onAction({ type: "move", mailboxId: item.id })}
          >
            {item.name}
          </DropdownItem>
        ))}
      </DropdownContent>
    </DropdownMenu>
  );
}

/** The labels with `id` added or removed. */
export const toggleLabel = (labels: string[], id: string) =>
  labels.includes(id)
    ? labels.filter((label) => label !== id)
    : [...labels, id];

/**
 * Labels are the account's custom mailboxes. The mail contract can list and
 * apply them but has no procedure to create one, so there is no "New label".
 */
export function LabelMenu({
  mailboxes,
  labels,
  onAction,
}: {
  mailboxes: Mailbox[];
  labels: string[];
  onAction: (change: MailAction) => void;
}) {
  const custom = mailboxes.filter((item) => item.role === "custom");
  if (custom.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        <ToolButton icon="label" label="Libellés" title="Libellés…" />
      </DropdownTrigger>
      <DropdownContent>
        <div className="menu-label">Libellés</div>
        {custom.map((item) => (
          <DropdownItem
            key={item.id}
            className="menu-item"
            onSelect={() =>
              onAction({ type: "labels", labels: toggleLabel(labels, item.id) })
            }
          >
            <span className="menu-indicator">
              {labels.includes(item.id) ? (
                <Icon name="check" size={16} />
              ) : null}
            </span>
            {item.name}
          </DropdownItem>
        ))}
      </DropdownContent>
    </DropdownMenu>
  );
}
