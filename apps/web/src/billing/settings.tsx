import * as React from "react";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  plans,
  entitledStatuses,
  type BillingInterval,
  type BillingOverview,
  type PlanId,
} from "@opensuite/contracts";
import { SettingsFrame } from "../shell/settings-frame.tsx";
import { Button } from "../ui/button.tsx";
import { billing, billingQuery } from "./client.ts";
import {
  billingError,
  bytes,
  price,
  statusText,
  statusUrgency,
  usageState,
} from "./model.ts";
// Vite injects the stylesheet.
// oxlint-disable-next-line import/no-unassigned-import
import "./billing.css";

function StorageUsage({ storage }: { storage: BillingOverview["storage"] }) {
  if (!storage.measured) return <p>Utilisation momentanément indisponible.</p>;
  const { quotaBytes, usedBytes, driveBytes, mailBytes } = storage;
  const state = usageState(storage);
  return (
    <div className="billing-usage">
      <div className="billing-usage-heading">
        <strong>{bytes(usedBytes)} utilisés</strong>
        <span>
          {quotaBytes === null
            ? "Aucun quota de stockage"
            : `${bytes(Math.max(0, quotaBytes - usedBytes))} disponibles sur ${bytes(quotaBytes)}`}
        </span>
      </div>
      {quotaBytes !== null && quotaBytes > 0 && (
        <progress
          className={`billing-meter ${state}`}
          value={Math.min(usedBytes, quotaBytes)}
          max={quotaBytes}
          aria-label="Stockage utilisé"
        />
      )}
      <p>
        Drive {bytes(driveBytes)} · Mail {bytes(mailBytes)}
      </p>
      {state === "warning" && (
        <p className="billing-warning">
          Vous avez utilisé au moins 80 % de votre espace de stockage.
        </p>
      )}
      {state === "critical" && (
        <p className="billing-warning">
          Vous avez utilisé au moins 95 % de votre espace de stockage.
        </p>
      )}
      {state === "over" && (
        <output className="billing-warning billing-danger">
          Espace de stockage plein : les importations et la réception des
          e-mails sont suspendues. Rien n’est supprimé.
        </output>
      )}
    </div>
  );
}

function date(value: string | null) {
  if (!value || Number.isNaN(Date.parse(value))) return null;
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(
    new Date(value),
  );
}
/**
 * Price, renewal and status of a subscription. A status that needs action is
 * an alert whose button opens the billing portal.
 */
function SubscriptionSummary({
  subscription,
  busy,
  onPortal,
}: {
  subscription: NonNullable<BillingOverview["subscription"]>;
  busy: boolean;
  onPortal: () => void;
}) {
  const end = date(subscription.currentPeriodEnd);
  const ended = date(subscription.endedAt);
  const urgency = statusUrgency(subscription.status);
  return (
    <>
      <p className="billing-price">
        {price(subscription.amount, subscription.interval)}
      </p>
      {urgency === "ok" ? (
        <p>{statusText(subscription.status)}</p>
      ) : (
        <div className="billing-alert" role="alert">
          <p>{statusText(subscription.status)}</p>
          <Button disabled={busy} onClick={onPortal}>
            {urgency === "payment" ? "Mettre à jour le moyen de paiement" : "Gérer la facturation"}
          </Button>
        </div>
      )}
      {ended && !subscription.cancelAtPeriodEnd && <p>Terminé le {ended}</p>}
      {subscription.cancelAtPeriodEnd ? (
        <p>
          Résiliation programmée
          {end ? ` : votre forfait prend fin le ${end}` : " à la fin de la période de facturation"}
          .
        </p>
      ) : (
        end && !ended && <p>Prochain renouvellement : {end}</p>
      )}
      {urgency !== "attention" && (
        <Button variant="secondary" disabled={busy} onClick={onPortal}>
          Gérer la facturation
        </Button>
      )}
      <p className="billing-muted">
        Mettez à jour votre moyen de paiement, consultez vos factures ou
        résiliez depuis l’espace de facturation.
      </p>
    </>
  );
}
export function BillingSettings() {
  const overview = useQuery(billingQuery);
  const [plan, setPlan] = useState<PlanId>("plus");
  const [interval, setInterval] = useState<BillingInterval>("month");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [returned] = useState(() =>
    new URLSearchParams(window.location.search).get("billing"),
  );
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("billing")) {
      url.searchParams.delete("billing");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
  }, []);
  const refetch = overview.refetch;
  useEffect(() => {
    if (returned !== "updated") return undefined;
    const timers = [2000, 5000, 10000, 20000].map((delay) =>
      window.setTimeout(() => {
        void refetch();
      }, delay),
    );
    return () => timers.forEach(window.clearTimeout);
  }, [returned, refetch]);
  async function redirect(action: "checkout" | "change" | "portal") {
    setBusy(true);
    setError("");
    try {
      const result =
        action === "portal"
          ? await billing.portal({})
          : await billing[action]({ plan, interval });
      window.location.assign(result.url);
    } catch (failure) {
      setError(billingError(failure));
      setBusy(false);
    }
  }
  const data = overview.data;
  const subscription = data?.subscription;
  const entitled =
    subscription !== null &&
    subscription !== undefined &&
    entitledStatuses.some((status) => status === subscription.status);
  const paid = data?.plan === "plus" || data?.plan === "pro";
  const downgradeRisk =
    data?.storage.measured === true &&
    paid &&
    plans[plan].storageBytes < (data.storage.quotaBytes ?? 0) &&
    data.storage.usedBytes > plans[plan].storageBytes;
  return (
    <SettingsFrame
      current="/settings/billing"
      title="Forfait et stockage"
      subtitle="Votre abonnement et l’espace de stockage partagé par Mail et Drive."
      className="billing-page"
    >
      <div>
        {returned === "updated" && (
          <output className="billing-info">
            Votre forfait sera mis à jour dès que Stripe aura confirmé le changement.
          </output>
        )}
        {returned === "canceled" && (
          <output className="billing-info">
            Vous êtes revenu de Stripe. L’état actuel de votre forfait est indiqué
            ci-dessous.
          </output>
        )}
        {overview.isPending && <p>Chargement du forfait et du stockage…</p>}
        {overview.isError && (
          <div role="alert">
            <p>Impossible de charger le forfait et le stockage. Réessayez.</p>
            <Button variant="secondary" onClick={() => void overview.refetch()}>
              Réessayer
            </Button>
          </div>
        )}
        {data && (
          <>
            <section className="billing-card" aria-labelledby="plan-heading">
              <p className="eyebrow">Votre forfait</p>
              <h2 id="plan-heading">
                {data.mode === "self-hosted"
                  ? "Auto-hébergé"
                  : data.source === "grant"
                    ? "Forfait offert"
                    : data.exempt
                      ? "Compte opérateur"
                      : paid
                        ? data.plan === "pro"
                          ? plans.pro.name
                          : plans.plus.name
                        : "Aucun forfait"}
              </h2>
              {data.mode === "self-hosted" ? (
                <p>Auto-hébergé : pas d’abonnement ni de quota de stockage Esuno.</p>
              ) : data.source === "grant" ? (
                <p>
                  {data.exempt
                    ? "Offert, sans limite de forfait"
                    : `Forfait offert : ${plans[data.plan === "pro" ? "pro" : "plus"].name}`}
                </p>
              ) : data.exempt ? (
                <p>Compte opérateur, sans limite de forfait.</p>
              ) : (
                <>
                  {subscription ? (
                    <SubscriptionSummary
                      subscription={subscription}
                      busy={busy}
                      onPortal={() => void redirect("portal")}
                    />
                  ) : (
                    <p>Choisissez un forfait pour activer votre compte Cloud.</p>
                  )}
                </>
              )}
            </section>
            <section className="billing-card" aria-labelledby="storage-heading">
              <p className="eyebrow">Stockage partagé</p>
              <h2 id="storage-heading">Stockage</h2>
              <StorageUsage storage={data.storage} />
            </section>
            {data.mode === "cloud" &&
              !data.exempt &&
              data.source !== "grant" && (
                <section
                  className="billing-card"
                  aria-labelledby="choose-heading"
                >
                  <p className="eyebrow">Esuno Cloud</p>
                  <h2 id="choose-heading">
                    {entitled ? "Changer de forfait" : "Choisir un forfait"}
                  </h2>
                  <p>Vous vérifierez le changement sur Stripe avant de le confirmer.</p>
                  <div className="billing-fields">
                    <label className="field">
                      <span className="field-label">Forfait</span>
                      <select
                        className="field-input"
                        value={plan}
                        onChange={(event) => {
                          setPlan(
                            event.target.value === "pro" ? "pro" : "plus",
                          );
                          setConfirm(false);
                        }}
                      >
                        <option value="plus">Plus : 50 Go</option>
                        <option value="pro">Pro : 500 Go</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-label">Facturation</span>
                      <select
                        className="field-input"
                        value={interval}
                        onChange={(event) => {
                          setInterval(
                            event.target.value === "year" ? "year" : "month",
                          );
                          setConfirm(false);
                        }}
                      >
                        <option value="month">Mensuelle</option>
                        <option value="year">Annuelle</option>
                      </select>
                    </label>
                  </div>
                  <p className="billing-price">
                    {price(plans[plan].prices[interval].amount, interval)}
                  </p>
                  {confirm && (
                    <p className="billing-warning" role="alert">
                      Votre utilisation dépasse le quota de ce forfait. Rien
                      n’est supprimé, mais les importations et la réception des
                      e-mails seront suspendues jusqu’à repasser sous la limite.
                    </p>
                  )}
                  <Button
                    disabled={
                      busy ||
                      (paid &&
                        plan === data.plan &&
                        interval === subscription?.interval)
                    }
                    onClick={() => {
                      if (downgradeRisk && !confirm) {
                        setConfirm(true);
                        return;
                      }
                      void redirect(entitled ? "change" : "checkout");
                    }}
                  >
                    {busy
                      ? "Ouverture de Stripe…"
                      : confirm
                        ? "Confirmer le passage au forfait inférieur"
                        : entitled
                          ? "Continuer vers le changement de forfait"
                          : "Continuer vers le paiement"}
                  </Button>
                </section>
              )}
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </SettingsFrame>
  );
}
