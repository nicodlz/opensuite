import type { ManagedDomain, SetupStatus } from "@opensuite/contracts";
export type StepStatus = "Complete" | "Attention" | "Pending" | "Unknown";
/** What each step status says to the administrator. */
export const statusLabel: Record<StepStatus, string> = {
  Complete: "Terminé",
  Attention: "Action requise",
  Pending: "À faire",
  Unknown: "Inconnu",
};
export function dkimStatus(domain: ManagedDomain | undefined): StepStatus {
  if (!domain || !domain.checkedAt) return "Pending";
  const records = domain.records.filter((record) =>
    record.name.includes("._domainkey."),
  );
  if (
    !records.some((record) => record.type === "TXT") ||
    !records.some((record) => record.type === "CNAME")
  )
    return "Unknown";
  return records.every((record) => record.status === "verified")
    ? "Complete"
    : "Attention";
}
export function stepStatuses(
  status: SetupStatus | undefined,
  domain: ManagedDomain | undefined,
  userCount: number | undefined,
  sent: boolean,
): StepStatus[] {
  const checks = status && [
    status.database,
    status.stalwart,
    status.drive,
    status.objectStorage,
    status.relay,
    status.backup,
  ];
  const steps: StepStatus[] = [
    !checks
      ? "Unknown"
      : checks.includes("attention")
        ? "Attention"
        : checks.includes("unknown")
          ? "Unknown"
          : "Complete",
    !domain
      ? "Pending"
      : domain.status === "verified"
        ? "Complete"
        : "Attention",
    !status
      ? "Unknown"
      : status.relay === "attention" || dkimStatus(domain) === "Attention"
        ? "Attention"
        : status.relay === "ready" && dkimStatus(domain) === "Complete" && sent
          ? "Complete"
          : "Pending",
    userCount === undefined
      ? "Unknown"
      : userCount > 0
        ? "Complete"
        : "Pending",
  ];
  return [
    ...steps,
    steps.every((step) => step === "Complete") ? "Complete" : "Pending",
  ];
}

/** "2 hours ago": the age of a marker, in the largest whole unit. */
export function formatAge(seconds: number) {
  if (seconds < 60) return "il y a moins d’une minute";
  const format = new Intl.RelativeTimeFormat("fr", { numeric: "always" });
  if (seconds < 3600) return format.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86_400)
    return format.format(-Math.floor(seconds / 3600), "hour");
  return format.format(-Math.floor(seconds / 86_400), "day");
}
