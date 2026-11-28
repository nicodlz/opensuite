import * as React from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useDocumentTitle } from "../../ui/document-title.ts";
import { Icon, type IconName } from "../../ui/icons.tsx";
import { DisplaySection } from "./display-section.tsx";
import { FoldersSection } from "./folders-section.tsx";
import { NotificationsSection } from "./notifications-section.tsx";
import {
  FiltersSection,
  SignatureSection,
  VacationSection,
} from "./server-sections.tsx";
// Vite injects the stylesheet.
// oxlint-disable-next-line import/no-unassigned-import
import "./settings.css";

const sections = [
  {
    id: "display",
    label: "Affichage et lecture",
    hint: "Densité, volet de lecture, thème",
    icon: "text",
  },
  {
    id: "folders",
    label: "Dossiers et libellés",
    hint: "Créer, renommer, colorer, supprimer",
    icon: "label",
  },
  {
    id: "signature",
    label: "Signature",
    hint: "Ajoutée à vos nouveaux messages",
    icon: "edit",
  },
  {
    id: "vacation",
    label: "Réponse automatique",
    hint: "Message d'absence",
    icon: "clock",
  },
  {
    id: "filters",
    label: "Filtres et règles",
    hint: "Trier le courrier entrant",
    icon: "filter",
  },
  {
    id: "notifications",
    label: "Notifications",
    hint: "Alertes sur cet appareil",
    icon: "send",
  },
] as const satisfies readonly {
  id: string;
  label: string;
  hint: string;
  icon: IconName;
}[];
type SectionId = (typeof sections)[number]["id"];
const isSection = (value: string | undefined): value is SectionId =>
  sections.some((section) => section.id === value);

const bodies: Record<SectionId, () => React.JSX.Element> = {
  display: DisplaySection,
  folders: FoldersSection,
  signature: SignatureSection,
  vacation: VacationSection,
  filters: FiltersSection,
  notifications: NotificationsSection,
};
function SectionBody({ id }: { id: SectionId }) {
  const Body = bodies[id];
  return <Body />;
}

/**
 * Mail settings: a list of sections, then one section at a time. On a phone
 * the list and the section are separate screens with a back button; from
 * 900px wide both sit side by side.
 */
export function MailSettingsPage({ section }: { section?: string }) {
  const navigate = useNavigate();
  const active = isSection(section) ? section : undefined;
  const current = sections.find((item) => item.id === active);
  useDocumentTitle(`${current?.label ?? "Paramètres"} · Courrier · Esuno`);
  return (
    <div className="mset" data-open={active ? "section" : "list"}>
      <nav className="mset-list" aria-label="Paramètres du courrier">
        <header className="mset-bar">
          <Link
            to="/mail"
            className="mset-icon-button"
            aria-label="Retour au courrier"
          >
            <Icon name="back" />
          </Link>
          <h1>Paramètres</h1>
        </header>
        <ul>
          {sections.map((item) => (
            <li key={item.id}>
              <Link
                to="/mail/settings/$section"
                params={{ section: item.id }}
                className="mset-row"
                aria-current={item.id === active ? "page" : undefined}
              >
                <Icon name={item.icon} />
                <span className="mset-row-text">
                  <span>{item.label}</span>
                  <small>{item.hint}</small>
                </span>
                <Icon name="chevronRight" className="mset-chevron" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <main className="mset-main" aria-labelledby="mset-title">
        {current ? (
          <>
            <header className="mset-bar">
              <button
                type="button"
                className="mset-icon-button mset-back"
                aria-label="Retour aux paramètres"
                onClick={() => void navigate({ to: "/mail/settings" })}
              >
                <Icon name="back" />
              </button>
              <h2 id="mset-title">{current.label}</h2>
            </header>
            <div className="mset-content">
              <SectionBody id={current.id} />
            </div>
          </>
        ) : (
          <div className="mset-placeholder">
            <h2 id="mset-title">Paramètres du courrier</h2>
            <p>Choisissez une rubrique.</p>
          </div>
        )}
      </main>
    </div>
  );
}
