import { ORPCError } from "@orpc/client";
import { accountId, portableClient } from "./client.ts";
export function save(bytes: BlobPart, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
function errorMessage(status: number, format: "eml" | "mbox" | "ics") {
  if (status === 400)
    return format === "ics"
      ? "L’agenda dépasse une limite d’exportation. Utilisez un client CalDAV pour l’exporter en plusieurs parties."
      : "L’exportation dépasse une limite ou contient des données invalides. Essayez avec une sélection plus petite.";
  if (status === 409)
    return "L’agenda a changé pendant l’exportation. Réessayez.";
  if (status === 403) return "L’accès à ce compte a été refusé.";
  if (status === 429)
    return "Trop de demandes, ou une autre exportation est en cours. Réessayez dans un instant.";
  return "L’exportation a échoué. Réessayez.";
}
export async function downloadPortable(
  format: "eml" | "mbox" | "ics",
  ids: string[],
  client: typeof portableClient = portableClient,
) {
  let result;
  try {
    result = await client.export(
      format === "ics" ? { format, accountId } : { format, accountId, ids },
    );
  } catch (error) {
    return errorMessage(error instanceof ORPCError ? error.status : 0, format);
  }
  if (result.exported > 0 || (format === "ics" && !result.failures.length)) {
    const bytes = Uint8Array.from(atob(result.content), (character) =>
      character.charCodeAt(0),
    );
    save(bytes, result.contentType, result.filename);
  }
  return [
    `${String(result.exported)} élément(s) exporté(s).`,
    ...result.warnings,
    ...result.failures.map((failure) => `${failure.id}: ${failure.reason}`),
  ].join(" ");
}
