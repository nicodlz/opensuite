import {
  DirectMigrationInputSchema,
  MAIL_ARCHIVE_LIMIT,
  MAIL_IMPORT_LIMITATIONS,
  MAIL_MESSAGE_LIMIT,
  MailImportInputSchema,
  calendarImportLimits,
} from "@opensuite/contracts";
import { formatBytes } from "../drive/model.ts";

/** Sizes are shown with the same binary units as the rest of the app. */
export const formatSize = formatBytes;
/**
 * The API accepts request bodies of at most 1,000,000 bytes. A calendar
 * preview sends every file in one request, so this binds before the
 * per-file limit; the selection must leave room for its JSON encoding.
 */
const requestLimit = 1_000_000;
const calendarSelectionLimit = 900_000;

const { files, bytes, events, jobs } = calendarImportLimits;
export const archiveHint = `Google Takeout : exportez Mail, téléchargez et décompressez l’archive, puis choisissez le fichier .mbox du dossier Mail. Jusqu’à ${formatSize(MAIL_ARCHIVE_LIMIT)} par importation.`;
export const calendarHint = `Choisissez jusqu’à ${String(files)} fichiers .ics de ${formatSize(bytes)} au maximum chacun et ${formatSize(calendarSelectionLimit)} au total.`;
export const calendarLimits = [
  `Jusqu’à ${String(files)} fichiers de ${formatSize(bytes)} au maximum chacun et ${formatSize(calendarSelectionLimit)} au total, avec ${String(events)} événements au maximum par importation.`,
  `${String(jobs)} importations d’agenda au maximum sont conservées, aperçus et rapports terminés compris ; supprimez celles qui sont terminées dans Migration pour en lancer d’autres.`,
];
/** Limits of a direct connection, as enforced by the server. */
export const directLimits = [
  `100 dossiers et 1 000 messages au maximum par migration ; chaque message peut atteindre ${formatSize(MAIL_MESSAGE_LIMIT)}.`,
  "Seuls les libellés ou dossiers que vous associez sont appliqués ; les autres libellés et les indicateurs non pris en charge ne sont pas conservés.",
  "Les messages sans Message-ID fiable ne peuvent pas être vérifiés contre les doublons ; les résultats incertains demandent votre vérification.",
  "Votre administrateur doit autoriser le serveur source ; un serveur non autorisé échoue au moment de la connexion. La source est ouverte en lecture seule et rien n’y est supprimé.",
  "Le mot de passe est conservé chiffré pour cette migration uniquement et expire au bout de 24 heures.",
];

const extension = (name: string) =>
  /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
export type ArchiveCheck =
  { ok: true; format: "eml" | "mbox" } | { ok: false; reason: string };
// French wording of the server's archive limitations, in the same order.
const archiveLimitsFr = [
  "Les archives sont limitées à 8 Mio, chaque message à 4 Mio et chaque importation à 1 000 messages.",
  "Les messages MBOX sont limités à 100 000 lignes ; les archives compressées ou découpées par Content-Length ne sont pas prises en charge.",
  "Seuls les libellés Gmail explicitement associés sont attribués à des dossiers ; les autres libellés ne le sont pas.",
  "Les libellés Gmail contenant des virgules ne peuvent pas être distingués de plusieurs libellés.",
  "Le format mboxo ne permet pas de distinguer les lignes « From » d’origine ; choisissez mboxrd uniquement pour les archives mboxrd.",
  "Les messages sans Message-ID fiable ne peuvent pas être dédoublonnés. Les identifiants en conflit et les importations incertaines demandent votre attention.",
  "La recherche de doublons parcourt au plus 1 000 000 de messages de destination et retient au plus 10 000 candidats par importation.",
  "Les dates absentes des en-têtes et les indicateurs non pris en charge de la source ne peuvent pas être conservés.",
  "Les dates d’enveloppe sans fuseau horaire clair se replient sur l’en-tête Date du message.",
];
/** The server's limitations in French; a sentence it adds later stays as sent. */
export function translateLimits(limits: readonly string[]) {
  return limits.map((limit) => {
    const index = MAIL_IMPORT_LIMITATIONS.findIndex((known) => known === limit);
    return archiveLimitsFr[index] ?? limit;
  });
}
export const archiveLimits = translateLimits(MAIL_IMPORT_LIMITATIONS);

/** Checks a mail archive against the import limits before it is uploaded. */
export function checkArchive(name: string, size: number): ArchiveCheck {
  const type = extension(name);
  if (["zip", "tgz", "gz", "tar"].includes(type))
    return {
      ok: false,
      reason:
        "Les archives compressées ne sont pas prises en charge. Extrayez le fichier .mbox de votre téléchargement Google Takeout, puis choisissez-le.",
    };
  if (type !== "eml" && type !== "mbox")
    return { ok: false, reason: "Choisissez un fichier .mbox ou .eml." };
  if (size === 0) return { ok: false, reason: "Ce fichier est vide." };
  if (size > MAIL_ARCHIVE_LIMIT)
    return {
      ok: false,
      reason: `Ce fichier fait ${formatSize(size)} ; une importation accepte ${formatSize(MAIL_ARCHIVE_LIMIT)} au maximum. Divisez l’archive en fichiers plus petits.`,
    };
  return { ok: true, format: type };
}
/** Checks calendar files against the import and request limits. */
export function checkCalendarFiles(
  chosen: readonly { name: string; size: number }[],
): string | null {
  if (!chosen.length) return "Choisissez au moins un fichier .ics.";
  if (chosen.length > files)
    return `Choisissez ${String(files)} fichiers au maximum par importation.`;
  for (const file of chosen) {
    if (extension(file.name) !== "ics")
      return `${file.name} n’est pas un fichier d’agenda .ics.`;
    if (file.size === 0) return `${file.name} est vide.`;
    if (file.size > bytes)
      return `${file.name} fait ${formatSize(file.size)} ; chaque fichier peut faire ${formatSize(bytes)} au maximum.`;
  }
  const total = chosen.reduce((sum, file) => sum + file.size, 0);
  if (total > calendarSelectionLimit)
    return `Ces fichiers font ${formatSize(total)} au total ; une importation accepte ${formatSize(calendarSelectionLimit)} au maximum. Importez-les en plusieurs fois.`;
  return null;
}
/** Whether the API would refuse this request body as too large. */
export const tooLargeForRequest = (input: unknown) =>
  new TextEncoder().encode(JSON.stringify(input)).length > requestLimit;
/** Label names checked against the import contract they are sent with. */
export function labelsError(
  source: "archive" | "direct",
  labels: Record<string, string>,
): string | null {
  const schema =
    source === "archive"
      ? MailImportInputSchema.shape.labels
      : DirectMigrationInputSchema.shape.labels;
  return schema.safeParse(labels).success
    ? null
    : "Un nom de libellé est trop long. Raccourcissez-le ou retirez-le.";
}
