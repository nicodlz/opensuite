import * as React from "react";
import type { Mailbox } from "@opensuite/contracts";
import { SidebarItem } from "../shell/app-shell.tsx";
import type { IconName } from "../ui/icons.tsx";

const folderIcons: Record<string, IconName> = {
  inbox: "inbox",
  drafts: "draft",
  sent: "send",
  archive: "archive",
  trash: "trash",
  junk: "junk",
};

const count = (item: Mailbox) =>
  item.role === "drafts"
    ? item.total
    : item.role === "trash" || item.role === "junk" || item.role === "sent"
      ? 0
      : item.unread;

/**
 * Folders and labels with their counts: unread conversations, except for
 * Drafts, which counts drafts. Junk and Trash show no unread count, as in
 * Gmail, so they never call for attention.
 */
export function MailFolders({
  loading,
  system,
  labels,
  folder,
  onSelect,
  onNewFolder,
}: {
  loading: boolean;
  system: Mailbox[];
  labels: Mailbox[];
  folder: string;
  onSelect: (id: string) => void;
  onNewFolder?: () => void;
}) {
  return (
    <nav aria-label="Dossiers">
      {loading && (
        <div className="sidebar-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      )}
      {system.map((item) => (
        <SidebarItem
          key={item.id}
          icon={folderIcons[item.role] ?? "drive"}
          label={item.name}
          count={count(item)}
          active={folder === item.id}
          onClick={() => onSelect(item.id)}
        />
      ))}
      {(labels.length > 0 || onNewFolder) && (
        <p className="shell-nav-heading">Dossiers</p>
      )}
      {onNewFolder && (
        <SidebarItem
          icon="plus"
          label="Nouveau dossier"
          onClick={onNewFolder}
        />
      )}
      {labels.map((item) => (
        <SidebarItem
          key={item.id}
          icon="label"
          label={item.name}
          count={item.unread}
          active={folder === item.id}
          onClick={() => onSelect(item.id)}
        />
      ))}
    </nav>
  );
}
