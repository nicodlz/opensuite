import * as React from "react";
import type { ReactNode } from "react";
import { SettingsFrame } from "../shell/settings-frame.tsx";
// Vite injects the stylesheet.
// oxlint-disable-next-line import/no-unassigned-import
import "./migration.css";

/** Account settings frame shared by the migration pages. */
export function MigrationLayout({
  title,
  heading,
  subtitle,
  actions,
  children,
}: {
  title: string;
  heading: string;
  subtitle: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsFrame
      current="/settings/migration"
      title={title}
      heading={heading}
      subtitle={subtitle}
      actions={actions}
      className="migration-page"
    >
      {children}
    </SettingsFrame>
  );
}
