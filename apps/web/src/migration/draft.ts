import { DomainName, SetupEmail } from "@opensuite/contracts";
import { checkArchive, checkCalendarFiles, labelsError } from "./limits.ts";
import { labelMapping, type MappingRow } from "./model.ts";

export type Source = "gmail" | "imap" | "archive" | "calendar";
/** Everything the assistant collects before the import is confirmed. */
export type Draft = {
  source: Source | null;
  archive: File | null;
  variant: "mboxo" | "mboxrd";
  files: File[];
  host: string;
  port: string;
  username: string;
  password: string;
  mailboxId: string;
  mappings: MappingRow[];
  calendarId: string;
};
export const emptyDraft: Draft = {
  source: null,
  archive: null,
  variant: "mboxo",
  files: [],
  host: "",
  port: "993",
  username: "",
  password: "",
  mailboxId: "",
  mappings: [],
  calendarId: "",
};
export const sources: { id: Source; title: string; description: string }[] = [
  {
    id: "gmail",
    title: "Compte Gmail",
    description:
      "Connexion avec un mot de passe d’application Google. Les messages et les libellés associés sont copiés ; votre Gmail reste inchangé.",
  },
  {
    id: "imap",
    title: "Autre serveur de messagerie (IMAP)",
    description:
      "Connexion à tout serveur IMAP via TLS avec votre nom d’utilisateur et un mot de passe d’application.",
  },
  {
    id: "archive",
    title: "Archive de messagerie",
    description:
      "Importez un fichier .mbox de Google Takeout, un autre fichier MBOX ou un message .eml.",
  },
  {
    id: "calendar",
    title: "Fichiers d’agenda",
    description:
      "Importez des fichiers .ics exportés depuis Google Agenda, Outlook, Calendrier d’Apple ou une autre application.",
  },
];
/** Host names as the contracts define them; the server refuses IP literals. */
const validHost = (host: string) =>
  DomainName.safeParse(host).success && !/^[\d.]+$/.test(host.trim());
function detailsError(draft: Draft): string | null {
  switch (draft.source) {
    case null:
      return "Choose what to import.";
    case "archive": {
      if (!draft.archive) return "Choisissez un fichier .mbox ou .eml.";
      const check = checkArchive(draft.archive.name, draft.archive.size);
      return check.ok ? null : check.reason;
    }
    case "calendar":
      return checkCalendarFiles(draft.files);
    case "imap": {
      const port = Number(draft.port);
      if (!validHost(draft.host))
        return "Saisissez le nom d’hôte complet du serveur, par exemple imap.exemple.fr.";
      if (!Number.isInteger(port) || port < 1 || port > 65535)
        return "Saisissez un port compris entre 1 et 65535.";
      break;
    }
    case "gmail":
      if (!SetupEmail.safeParse(draft.username.trim()).success)
        return "Saisissez votre adresse Gmail complète.";
      break;
  }
  if (!draft.username.trim()) return "Saisissez votre nom d’utilisateur.";
  if (!draft.password) return "Saisissez le mot de passe d’application.";
  return null;
}
/** The label mapping of the draft, or why it cannot be sent. */
export function draftLabels(
  draft: Draft,
): { labels: Record<string, string> } | { error: string } {
  const mapping = labelMapping(draft.mappings);
  if ("error" in mapping) return mapping;
  const error = labelsError(
    draft.source === "archive" ? "archive" : "direct",
    mapping.labels,
  );
  return error ? { error } : mapping;
}
/** Why the assistant cannot leave a step yet, or null when it can. */
export function stepError(step: number, draft: Draft): string | null {
  if (step === 0) return draft.source ? null : "Choose what to import.";
  if (step === 1) return detailsError(draft);
  if (draft.source === "calendar")
    return draft.calendarId ? null : "Choisissez un agenda.";
  if (!draft.mailboxId) return "Choisissez un dossier de destination.";
  const labels = draftLabels(draft);
  return "error" in labels ? labels.error : null;
}
