import type { CalendarImportJob, MailImportReport } from "@opensuite/contracts";

export type MigrationKind = "mail" | "direct" | "calendar";
export type Phase =
  | "preview"
  | "queued"
  | "running"
  | "cancelling"
  | "paused"
  | "attention"
  | "completed"
  | "cancelled";
export type Tally = {
  total: number;
  imported: number;
  skipped: number;
  uncertain: number;
  failed: number;
  remaining: number;
};
export type Tone = "ok" | "warning" | "error" | "progress";
export type ReportRow = {
  key: string;
  item: string;
  status: string;
  tone: Tone;
  detail: string;
};
/** Report fields shared by archive and direct mail imports. */
type MailReport = Pick<
  MailImportReport,
  "status" | "cancelRequested" | "total" | "messages"
> & { abandonment: { uncertainCount: number } | null };

export const phaseLabels: Record<Phase, string> = {
  preview: "En attente de confirmation",
  queued: "En file d’attente",
  running: "Importation en cours",
  cancelling: "Annulation en cours",
  paused: "En pause",
  attention: "Action requise",
  completed: "Terminée",
  cancelled: "Annulée",
};
export const phaseTones: Record<Phase, Tone> = {
  preview: "progress",
  queued: "progress",
  running: "progress",
  cancelling: "warning",
  paused: "warning",
  attention: "error",
  completed: "ok",
  cancelled: "warning",
};
/** Phases in which the server still changes the job on its own. */
export const activePhase = (phase: Phase) =>
  phase === "queued" || phase === "running" || phase === "cancelling";

export function mailPhase(
  report: Pick<MailReport, "status" | "cancelRequested">,
): Phase {
  if (report.cancelRequested && ["queued", "running"].includes(report.status))
    return "cancelling";
  return report.status;
}
export function mailTally(report: MailReport): Tally {
  const active = activePhase(mailPhase(report));
  const count = (status: string) =>
    report.messages.filter((message) => message.status === status).length;
  const importing = count("importing");
  return {
    total: report.total,
    imported: count("imported"),
    skipped: count("duplicate"),
    uncertain: count("uncertain") + (active ? 0 : importing),
    failed: count("failed"),
    remaining:
      Math.max(report.total - report.messages.length, 0) +
      count("pending") +
      (active ? importing : 0),
  };
}
const mailStatus: Record<string, [string, Tone]> = {
  pending: ["En attente", "progress"],
  importing: ["Importation", "progress"],
  imported: ["Importé", "ok"],
  duplicate: ["Ignoré : déjà dans votre messagerie", "ok"],
  failed: ["Échec", "error"],
  uncertain: ["Incertain", "error"],
};
export function mailRows(report: MailReport): ReportRow[] {
  const active = activePhase(mailPhase(report));
  return report.messages.map((message) => {
    const status =
      message.status === "importing" && !active ? "uncertain" : message.status;
    const [label, tone] = mailStatus[status] ?? ["Inconnu", "error"];
    return {
      key: String(message.index),
      item: `Message ${String(message.index + 1)}`,
      status: label,
      tone,
      detail: message.error ?? "",
    };
  });
}

/** Server wording for an event that may have been written before abandonment. */
const inFlight = "may have completed";
export function calendarPhase(job: CalendarImportJob): Phase {
  const tally = calendarTally(job);
  if (job.abandoned) return tally.uncertain > 0 ? "attention" : "cancelled";
  if (!job.confirmed) return "preview";
  if (tally.remaining > 0) return "paused";
  return tally.failed > 0 ? "attention" : "completed";
}
export function calendarTally(job: CalendarImportJob): Tally {
  const items = job.items;
  const count = (test: (item: (typeof items)[number]) => boolean) =>
    items.filter(test).length;
  return {
    total: job.progress.total,
    imported: job.progress.imported,
    skipped: job.progress.duplicate,
    failed: job.progress.failed,
    uncertain: count(
      (item) =>
        item.state === "abandoned" && (item.error ?? "").includes(inFlight),
    ),
    remaining: count(
      (item) => item.state === "pending" || item.state === "processing",
    ),
  };
}
const calendarStatus: Record<string, [string, Tone]> = {
  pending: ["En attente", "progress"],
  processing: ["Importation", "progress"],
  imported: ["Importé", "ok"],
  duplicate: ["Ignoré : déjà dans l’agenda", "ok"],
  failed: ["Échec", "error"],
  abandoned: ["Non importé", "warning"],
};
const previewStatus: Record<string, [string, Tone]> = {
  new: ["Nouvel événement", "ok"],
  update: ["Met à jour une importation précédente", "ok"],
  duplicate: ["Déjà dans l’agenda", "ok"],
  conflict: ["Conflit : ne sera pas importé", "error"],
  invalid: ["Non valide : ne sera pas importé", "error"],
};
export function calendarRows(job: CalendarImportJob): ReportRow[] {
  return job.items.map((item) => {
    const uncertain =
      item.state === "abandoned" && (item.error ?? "").includes(inFlight);
    const [label, tone]: [string, Tone] =
      !job.confirmed && !job.abandoned
        ? (previewStatus[item.preview] ?? ["Inconnu", "error"])
        : uncertain
          ? ["Incertain", "error"]
          : (calendarStatus[item.state] ?? ["Inconnu", "error"]);
    return {
      key: String(item.index),
      item: `${item.title || "Événement sans titre"} (${item.file})`,
      status: label,
      tone,
      detail: [item.error, item.previewReason, ...item.issues]
        .filter((part): part is string => Boolean(part))
        .join(" "),
    };
  });
}

/**
 * What the server holds of a direct migration's source password. App
 * passwords are dropped as soon as a cancellation is requested; an access
 * token supplied through the API is revoked separately and the job's own
 * message says when that failed.
 */
export function credentialState(
  report: Pick<MailReport, "status" | "cancelRequested" | "abandonment">,
): string {
  if (report.status === "completed" || report.status === "cancelled")
    return "Supprimé. Le mot de passe conservé a été effacé à la fin de la migration.";
  if (report.abandonment)
    return "Supprimé. Seuls les messages incertains restent à vérifier.";
  if (report.cancelRequested && report.status === "attention")
    return "Le mot de passe d’application a été effacé lors de l’annulation. Si un message ci-dessus signale un échec de révocation, suivez ses indications.";
  if (report.cancelRequested) return "Suppression en cours pendant l’arrêt de la migration.";
  if (report.status === "attention")
    return "Conservé chiffré jusqu’à 24 heures après sa saisie. S’il a expiré ou si la source l’a refusé, reprenez avec un nouveau mot de passe d’application.";
  return "Conservé chiffré pour cette migration uniquement. Il est supprimé à la fin de la migration et expire 24 heures après sa saisie.";
}

const unitNames = { message: "message", event: "événement" } as const;
const plural = (count: number, unit: "message" | "event") =>
  `${String(count)} ${unitNames[unit]}${count === 1 ? "" : "s"}`;
/**
 * One honest sentence about the outcome. A job that is not complete is never
 * described as successful, whatever share of it succeeded.
 */
export function outcomeSentence(
  phase: Phase,
  tally: Tally,
  unit: "message" | "event",
): string {
  const processed = tally.total - tally.remaining;
  const all = plural(tally.total, unit);
  const imported = String(tally.imported);
  const skipped = tally.skipped
    ? `, ${String(tally.skipped)} ignoré(s) car déjà présent(s)`
    : "";
  const sentences: Record<Phase, string> = {
    preview: `Rien n’est encore importé. Vérifiez les ${all} ci-dessous, puis lancez l’importation.`,
    queued: `${String(processed)} sur ${all} traités pour l’instant.`,
    running: `${String(processed)} sur ${all} traités pour l’instant.`,
    cancelling: `Arrêt en cours. ${imported} importé(s) jusqu’ici ; plus rien ne sera importé.`,
    paused: `En pause après ${String(processed)} sur ${all}. Continuez pour importer le reste.`,
    attention: `Inachevée : ${imported} sur ${all} importé(s)${skipped}. ${String(tally.failed)} en échec et ${String(tally.uncertain)} incertain(s) demandent votre attention.`,
    completed: `${all} traités : ${imported} importé(s)${skipped}.`,
    cancelled: `Annulée : ${imported} sur ${all} importé(s) avant l’annulation. Le reste n’a pas été importé.`,
  };
  return sentences[phase];
}

export function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}

export type MappingRow = { id: string; label: string; mailboxId: string };
/**
 * Turns the label rows of the form into the import's mapping; name lengths
 * are checked against the contract separately.
 */
export function labelMapping(
  rows: readonly MappingRow[],
): { labels: Record<string, string> } | { error: string } {
  const labels: Record<string, string> = {};
  for (const row of rows) {
    const label = row.label.trim();
    if (!label && !row.mailboxId) continue;
    if (!label || !row.mailboxId)
      return { error: "Donnez à chaque libellé associé un nom et un dossier." };
    if (Object.hasOwn(labels, label))
      return { error: `« ${label} » est associé plusieurs fois.` };
    labels[label] = row.mailboxId;
  }
  if (Object.keys(labels).length > 100)
    return { error: "Associez 100 libellés au maximum." };
  return { labels };
}

/** Spreadsheet applications run cells that start like a formula. */
const csvCell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
};
export function reportCsv(
  heading: readonly [string, string][],
  rows: readonly ReportRow[],
) {
  return [
    ...heading.map((pair) => pair.map(csvCell).join(",")),
    "",
    ["Élément", "État", "Détails"].map(csvCell).join(","),
    ...rows.map((row) =>
      [row.item, row.status, row.detail].map(csvCell).join(","),
    ),
  ].join("\r\n");
}

/** FNV-1a, so that the browser storage key does not reveal the address. */
function fingerprint(text: string) {
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
/** The first-use offer is remembered per account in this browser. */
export const offerKey = (email: string) =>
  `esuno-migration-offer:${fingerprint(email.trim().toLowerCase())}`;
/** Offered only to an account that has no migration at all. */
export const shouldOffer = (jobCounts: readonly (number | undefined)[]) =>
  jobCounts.every((count) => count === 0);
