import { command, driveTransport } from "./client.ts";
import type { DriveEntry } from "./model.ts";

/**
 * Saves through a plain anchor download, which the Android app's WebView
 * hands to the system download manager.
 */
function startDownload(url: string, name: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  if (url.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export async function download(entry: DriveEntry, notice: (text: string) => void) {
  try {
    const result = await command({ action: "download", id: entry.id });
    if (!("url" in result) || !result.url) throw new Error("Missing download URL");
    startDownload(result.url, entry.name);
    notice(`Téléchargement de « ${entry.name} » lancé.`);
  } catch {
    notice("Impossible de télécharger ce fichier. Réessayez.");
  }
}
/** Folders and selections download as one ZIP streamed by the service. */
export async function downloadZip(items: DriveEntry[], notice: (text: string) => void) {
  const [first] = items;
  try {
    notice("Préparation du fichier ZIP…");
    const url = await driveTransport.zip(items.map((item) => item.id));
    startDownload(url, items.length === 1 && first ? `${first.name}.zip` : "Drive.zip");
    notice("Téléchargement du fichier ZIP lancé.");
  } catch (error) {
    notice(error instanceof Error ? error.message : "Impossible de préparer le fichier ZIP.");
  }
}
