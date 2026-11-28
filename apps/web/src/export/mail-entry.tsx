import * as React from "react";
import { lazy, useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { MailPage } from "../mail/mail-page.tsx";
import { SidebarLink } from "../shell/app-shell.tsx";

export const ExportPage = lazy(() =>
  import("./page.tsx").then((module) => ({ default: module.ExportPage })),
);

/** Add export navigation to the existing Mail sidebar without changing its frame. */
export function MailWithExport() {
  const [sidebar, setSidebar] = useState<Element | null>(null);
  const frameRef = useCallback((frame: HTMLDivElement | null) => {
    if (frame) setSidebar(frame.querySelector(".shell-sidebar-scroll"));
  }, []);
  return (
    <div ref={frameRef}>
      <MailPage />
      {sidebar &&
        createPortal(
          <nav aria-label="Exportation des données">
            <SidebarLink
              to="/settings/export"
              icon="download"
              label="Exporter mes données"
            />
          </nav>,
          sidebar,
        )}
    </div>
  );
}
