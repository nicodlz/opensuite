import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { auth } from "../auth/client.ts";
import { AccountMenu } from "../auth/components.tsx";
import { activeLayout, hubHref, productHref } from "../origins.ts";
import { Icon } from "../ui/icons.tsx";
import { useDocumentTitle } from "../ui/document-title.ts";
import { openNative, type NativeApp } from "./native.ts";
// Vite injects the stylesheet.
// oxlint-disable-next-line import/no-unassigned-import
import "./hub.css";

type Tile = {
  app: NativeApp;
  name: string;
  hint: string;
  icon: "mail" | "drive" | "calendar" | "contacts";
  href: () => string;
};
const tiles: Tile[] = [
  {
    app: "mail",
    name: "Mail",
    hint: "Messages et adresses",
    icon: "mail",
    href: () => productHref(activeLayout(), "mail"),
  },
  {
    app: "drive",
    name: "Drive",
    hint: "Fichiers et partages",
    icon: "drive",
    href: () => productHref(activeLayout(), "drive"),
  },
  {
    app: "agenda",
    name: "Agenda",
    hint: "Événements et invitations",
    icon: "calendar",
    href: () => productHref(activeLayout(), "calendar"),
  },
  {
    app: "contacts",
    name: "Contacts",
    hint: "Carnet d’adresses",
    icon: "contacts",
    href: () => hubHref(activeLayout(), "/contacts"),
  },
];

/** A tile opens the native app inside the Android shell, the route otherwise. */
function AppTile({ tile }: { tile: Tile }) {
  return (
    <li>
      <a
        className="hub-tile"
        href={tile.href()}
        onClick={(event) => {
          if (openNative(tile.app, tile.href())) event.preventDefault();
        }}
      >
        <span className="hub-tile-icon" aria-hidden="true">
          <Icon name={tile.icon} size={28} />
        </span>
        <span className="hub-tile-name">{tile.name}</span>
        <span className="hub-tile-hint">{tile.hint}</span>
      </a>
    </li>
  );
}

const settingsLinks = [
  { to: "/settings", label: "Paramètres du compte" },
  { to: "/settings/migration", label: "Importer depuis un autre service" },
  { to: "/settings/export", label: "Exporter mes données" },
];

/** The Esuno launcher: every application and the account at a glance. */
export function HubPage() {
  useDocumentTitle("Esuno");
  const session = useQuery({
    queryKey: ["auth", "session"],
    queryFn: () => auth.session(),
    retry: false,
  });
  const user = session.data?.user;
  return (
    <div className="hub id-surface">
      <header className="hub-bar">
        <span className="hub-brand">
          <img src="/mark.svg" alt="" width={24} height={24} />
          Esuno
        </span>
        <AccountMenu />
      </header>
      <main className="hub-main" id="main">
        <h1 className="hub-title">Bonjour</h1>
        <section className="hub-account" aria-label="État du compte">
          <span className="hub-avatar" aria-hidden="true">
            {(user?.email ?? "?").charAt(0).toUpperCase()}
          </span>
          <span className="hub-account-text">
            <strong>{user?.email ?? "Chargement…"}</strong>
            <span>
              {user?.twoFactorEnabled
                ? "Double authentification activée"
                : "Double authentification désactivée"}
            </span>
          </span>
          <a className="hub-chip" href="/settings">
            Gérer
          </a>
        </section>
        <h2 className="hub-section">Applications</h2>
        <ul className="hub-grid">
          {tiles.map((tile) => (
            <AppTile key={tile.app} tile={tile} />
          ))}
        </ul>
        <h2 className="hub-section">Compte</h2>
        <ul className="id-list">
          {settingsLinks.map((link) => (
            <li key={link.to}>
              <a className="id-row" href={link.to}>
                <span>{link.label}</span>
                <Icon name="chevronRight" size={18} />
              </a>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
