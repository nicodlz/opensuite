import * as React from "react";
import type { ReactNode } from "react";
import { AppShell } from "./app-shell.tsx";
import { SettingsNav, type SettingsPage } from "./settings-nav.tsx";
// Vite injects the stylesheets; there is nothing to bind.
// oxlint-disable-next-line import/no-unassigned-import
import "../ui/mono.css";
// oxlint-disable-next-line import/no-unassigned-import
import "./settings.css";

/**
 * Frame of the account settings pages: the settings navigation, one title
 * with its explanation and the page's main action, in the black-and-white
 * style of Drive and Contacts.
 */
export function SettingsFrame({
  current,
  title,
  heading = title,
  subtitle,
  actions,
  className = "",
  children,
}: {
  current: SettingsPage;
  /** Browser tab title. */
  title: string;
  heading?: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <AppShell
      product="mail"
      productLabel="Paramètres"
      title={title}
      sidebar={<SettingsNav current={current} />}
    >
      <div className={`settings-page esuno-mono ${className}`}>
        <header className="settings-header">
          <div>
            <h1>{heading}</h1>
            {subtitle && <p className="settings-subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="settings-actions">{actions}</div>}
        </header>
        {children}
      </div>
    </AppShell>
  );
}
