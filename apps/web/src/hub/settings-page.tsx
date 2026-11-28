import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { auth } from "../auth/client.ts";
import { AccountMenu } from "../auth/components.tsx";
import { setTheme, useTheme } from "../shell/theme.ts";
import { Icon } from "../ui/icons.tsx";
import { useDocumentTitle } from "../ui/document-title.ts";
// Vite injects the stylesheet.
// oxlint-disable-next-line import/no-unassigned-import
import "./hub.css";

type Row = { label: string; detail: string; href: string };
type Section = { title: string; rows: Row[] };

const sections = (twoFactor: boolean): Section[] => [
  {
    title: "Compte",
    rows: [
      {
        label: "Adresses",
        detail: "Adresses et alias de votre compte",
        href: "/settings/addresses",
      },
      {
        label: "Abonnement",
        detail: "Offre, facturation et paiement",
        href: "/settings/billing",
      },
    ],
  },
  {
    title: "Sécurité",
    rows: [
      {
        label: "Double authentification et clés",
        detail: twoFactor ? "Activée" : "Désactivée",
        href: "/mail?security=1",
      },
    ],
  },
  {
    title: "Notifications",
    rows: [
      {
        label: "Notifications de Mail",
        detail: "Autorisées depuis la boîte de réception",
        href: "/mail",
      },
    ],
  },
  {
    title: "Stockage",
    rows: [
      {
        label: "Espace Drive",
        detail: "Fichiers, corbeille et partages",
        href: "/drive",
      },
    ],
  },
  {
    title: "Vos données",
    rows: [
      {
        label: "Exporter",
        detail: "Mail, Agenda et Contacts dans des formats ouverts",
        href: "/settings/export",
      },
      {
        label: "Migration",
        detail: "Importer depuis Gmail, Outlook ou un autre service",
        href: "/settings/migration",
      },
    ],
  },
];

const themes = [
  { value: "system", label: "Système" },
  { value: "light", label: "Clair" },
  { value: "dark", label: "Sombre" },
] as const;

/** Account settings as one sectioned list, like a phone's settings app. */
export function SettingsPage() {
  useDocumentTitle("Paramètres · Esuno");
  const session = useQuery({
    queryKey: ["auth", "session"],
    queryFn: () => auth.session(),
    retry: false,
  });
  const theme = useTheme();
  const user = session.data?.user;
  return (
    <div className="hub id-surface">
      <header className="hub-bar">
        <a className="hub-back" href="/hub" aria-label="Retour à l’accueil">
          <Icon name="back" size={20} />
        </a>
        <span className="hub-bar-title">Paramètres</span>
        <AccountMenu />
      </header>
      <main className="hub-main" id="main">
        <section className="hub-account" aria-label="Compte">
          <span className="hub-avatar" aria-hidden="true">
            {(user?.email ?? "?").charAt(0).toUpperCase()}
          </span>
          <span className="hub-account-text">
            <strong>{user?.email ?? "Chargement…"}</strong>
            <span>Compte Esuno</span>
          </span>
        </section>
        {sections(user?.twoFactorEnabled ?? false).map((section) => (
          <section key={section.title} aria-labelledby={`s-${section.title}`}>
            <h2 className="hub-section" id={`s-${section.title}`}>
              {section.title}
            </h2>
            <ul className="id-list">
              {section.rows.map((row) => (
                <li key={row.href + row.label}>
                  <a className="id-row" href={row.href}>
                    <span className="id-row-text">
                      <span>{row.label}</span>
                      <small>{row.detail}</small>
                    </span>
                    <Icon name="chevronRight" size={18} />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <section aria-labelledby="s-apparence">
          <h2 className="hub-section" id="s-apparence">
            Apparence
          </h2>
          <fieldset className="id-segmented">
            <legend className="id-visually-hidden">Thème</legend>
            {themes.map((option) => (
              <label key={option.value}>
                <input
                  type="radio"
                  name="theme"
                  value={option.value}
                  checked={theme === option.value}
                  onChange={() => setTheme(option.value)}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </fieldset>
        </section>
      </main>
    </div>
  );
}
