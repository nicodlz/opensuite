import { ORPCError } from "@orpc/client";
import type { BillingInterval, BillingOverview } from "@opensuite/contracts";

function money(cents: number) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
  }).format(cents / 100);
}
export function price(amount: number, interval: BillingInterval) {
  return interval === "year"
    ? `${money(amount / 12)}/mois, facturé ${money(amount)} par an`
    : `${money(amount)}/mois`;
}
export function bytes(value: number) {
  if (value < 1000) return `${value}\u00a0o`;
  const units = ["Ko", "Mo", "Go", "To"];
  let amount = value / 1000;
  let index = 0;
  while (amount >= 1000 && index < units.length - 1) {
    amount /= 1000;
    index++;
  }
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(amount)}\u00a0${units[index]}`;
}
export function usageState(storage: BillingOverview["storage"]) {
  if (
    !storage.measured ||
    storage.quotaBytes === null ||
    storage.quotaBytes === 0
  )
    return "normal";
  const ratio = storage.usedBytes / storage.quotaBytes;
  return ratio >= 1
    ? "over"
    : ratio >= 0.95
      ? "critical"
      : ratio >= 0.8
        ? "warning"
        : "normal";
}
export function statusText(status: string) {
  switch (status) {
    case "active":
      return "Actif";
    case "trialing":
      return "Période d’essai en cours";
    case "past_due":
      return "Problème de paiement : mettez à jour votre moyen de paiement pour conserver votre forfait.";
    case "unpaid":
    case "canceled":
    case "expired":
    case "incomplete_expired":
      return "Abonnement terminé ou impayé : votre compte est en lecture seule. Mettez à jour la facturation pour rétablir l’accès.";
    case "incomplete":
      return "Paiement en attente : finalisez votre paiement pour activer votre forfait.";
    case "paused":
      return "Abonnement suspendu : mettez à jour la facturation pour rétablir l’accès.";
    default:
      return "État de l’abonnement indisponible : consultez la facturation pour en savoir plus.";
  }
}
/** Heading of the page reached after checkout. */
export function welcomeTitle(email: string, validLink: boolean) {
  if (email) return "Votre compte est prêt";
  return validLink ? "Bienvenue sur Esuno" : "Ce lien n’est pas valide";
}
/**
 * How urgent a subscription status is: "ok" needs nothing, "payment" asks
 * for a new payment method, "attention" for a visit to the billing portal.
 */
export function statusUrgency(status: string): "ok" | "payment" | "attention" {
  switch (status) {
    case "active":
    case "trialing":
      return "ok";
    case "past_due":
    case "unpaid":
    case "incomplete":
      return "payment";
    default:
      return "attention";
  }
}
export function billingError(error: unknown) {
  if (error instanceof ORPCError) {
    switch (error.code) {
      case "BILLING_DISABLED":
        return "La facturation n’est pas activée ici. Vous pouvez auto-héberger Esuno.";
      case "CONFLICT":
        return "Cette demande entre en conflit avec votre abonnement actuel. Actualisez puis réessayez, ou gérez la facturation.";
      case "SERVICE_UNAVAILABLE":
        return "La facturation est momentanément indisponible. Réessayez plus tard.";
      case "TOO_MANY_REQUESTS":
        return "Trop de requêtes. Patientez un instant, puis réessayez.";
    }
  }
  return "Votre demande de facturation n’a pas pu aboutir. Réessayez.";
}
