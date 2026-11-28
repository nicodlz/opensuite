import * as React from "react";
import { SidebarLink } from "./app-shell.tsx";

const pages = [
  { to: "/settings/addresses", icon: "mail", label: "Adresses" },
  { to: "/settings/billing", icon: "settings", label: "Forfait et stockage" },
  { to: "/settings/migration", icon: "upload", label: "Migration" },
  { to: "/settings/export", icon: "download", label: "Exporter mes données" },
] as const;
export type SettingsPage = (typeof pages)[number]["to"];

/** Sidebar shared by the account settings pages. */
export function SettingsNav({ current }: { current: SettingsPage }) {
  return (
    <nav aria-label="Paramètres">
      <p className="shell-nav-heading">Paramètres du compte</p>
      {pages.map((page) => (
        <SidebarLink
          key={page.to}
          to={page.to}
          icon={page.icon}
          label={page.label}
          active={page.to === current}
        />
      ))}
    </nav>
  );
}
