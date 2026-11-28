import * as React from "react";
import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ORPCError } from "@orpc/client";
import { SettingsFrame } from "../shell/settings-frame.tsx";
import { Button } from "../ui/button.tsx";
import { TextField } from "../ui/text-field.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { addressesClient } from "./client.ts";
// oxlint-disable-next-line import/no-unassigned-import
import "../aliases/aliases.css";
// oxlint-disable-next-line import/no-unassigned-import
import "../vault/vault.css";

const limitReached = "Nombre maximal d’adresses atteint.";
function errorText(error: unknown) {
  if (error instanceof ORPCError) {
    if (error.code === "CONFLICT") return "Cette adresse est déjà utilisée.";
    if (error.code === "RESERVED") return "Ce nom d’adresse est réservé.";
    if (error.code === "ADDRESS_LIMIT_REACHED") return limitReached;
    if (error.code === "BAD_REQUEST")
      return "Vérifiez le nom de l’adresse et le domaine.";
    if (error.code === "TOO_MANY_REQUESTS")
      return "Trop de requêtes. Réessayez plus tard.";
  }
  return "Impossible de modifier les adresses. Réessayez.";
}
export function AddressesPage() {
  const cache = useQueryClient();
  const list = useQuery({
    queryKey: ["addresses"],
    queryFn: () => addressesClient.list({}),
    refetchInterval: (query) =>
      query.state.data?.addresses.some((row) => row.pending || row.removing)
        ? 5000
        : false,
  });
  const domains = useQuery({
    queryKey: ["addresses", "domains"],
    queryFn: () => addressesClient.domains({}),
  });
  const [part, setPart] = useState("");
  const [domainId, setDomainId] = useState("");
  const [deleting, setDeleting] = useState<{
    id: string;
    address: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(message);
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    } finally {
      await cache.invalidateQueries({ queryKey: ["addresses"] });
      setBusy(false);
    }
  }
  function create(event: FormEvent) {
    event.preventDefault();
    void run(
      () =>
        addressesClient.create({
          localPart: part,
          domainId: domainId || domains.data?.[0]?.id || "",
        }),
      "Adresse ajoutée.",
    ).then((success) => {
      if (success) setPart("");
      return undefined;
    });
  }
  const data = list.data;
  return (
    <SettingsFrame
      current="/settings/addresses"
      title="Adresses"
      subtitle="Recevez des e-mails et connectez-vous avec n’importe laquelle de vos adresses."
    >
      <div className="vault-content">
        {notice && <output className="alias-notice">{notice}</output>}
        {error && (
          <p className="field-error" role="alert">
            {error}{" "}
            {error === limitReached && (
              <a href="/settings/billing">Forfait et stockage</a>
            )}
          </p>
        )}
        {(list.isError || domains.isError) && (
          <p role="alert">
            Impossible de charger les adresses ou les domaines. Actualisez la page, puis réessayez.
          </p>
        )}
        <section className="vault-card">
          <h2>Vos adresses</h2>
          {!data ? (
            <p>Chargement des adresses…</p>
          ) : (
            <>
              <p aria-live="polite">
                {data.addresses.length} sur {data.limit ?? "illimité"} utilisées
              </p>
              <ul className="alias-list">
                {data.addresses.map((item) => (
                  <li className="alias-row" key={item.id}>
                    <div className="alias-details">
                      <strong>{item.address}</strong>
                      <div className="alias-badges">
                        {item.primary && (
                          <span className="status-badge">Principale</span>
                        )}
                        <span className="status-badge">
                          {item.removing
                            ? "Suppression en cours"
                            : item.ready
                              ? "Active"
                              : item.pending
                                ? "En préparation"
                                : "Indisponible"}
                        </span>
                      </div>
                    </div>
                    {!item.primary && !item.removing && (
                      <Button
                        variant="secondary"
                        size="small"
                        disabled={busy}
                        onClick={() => setDeleting(item)}
                      >
                        Retirer
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <section className="vault-card">
          <h2>Ajouter une adresse</h2>
          <p className="settings-muted">Choisissez un nom et un domaine disponible.</p>
          <form className="alias-form" onSubmit={create}>
            <TextField
              label="Nom de l’adresse"
              value={part}
              onChange={(event) => setPart(event.target.value)}
              required
              maxLength={39}
            />
            <label className="field">
              <span className="field-label">Domaine</span>
              <select
                className="field-input"
                value={domainId || domains.data?.[0]?.id || ""}
                onChange={(event) => setDomainId(event.target.value)}
                required
              >
                <option value="" disabled>
                  Choisir un domaine
                </option>
                {domains.data?.map((domain) => (
                  <option key={domain.id} value={domain.id}>
                    {domain.name}
                  </option>
                ))}
              </select>
            </label>
            {data?.remaining === 0 && (
              <p>
                {limitReached}{" "}
                <a href="/settings/billing">Forfait et stockage</a>
              </p>
            )}
            <div>
              <Button
                type="submit"
                disabled={
                  busy || !domains.data?.length || data?.remaining === 0
                }
              >
                Ajouter l’adresse
              </Button>
            </div>
          </form>
        </section>
        <Dialog
          open={deleting !== null}
          onOpenChange={(open) => {
            if (!open && !busy) setDeleting(null);
          }}
        >
          <DialogContent
            title="Retirer l’adresse ?"
            description="Les e-mails envoyés à cette adresse ne seront plus reçus. Les messages existants ne sont pas supprimés."
            closeLabel="Fermer"
          >
            <p className="alias-confirm-address">{deleting?.address}</p>
            <div className="dialog-actions">
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setDeleting(null)}
              >
                Annuler
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  if (deleting)
                    void run(
                      () => addressesClient.remove({ id: deleting.id }),
                      "Adresse retirée.",
                    ).then((success) => {
                      if (success) setDeleting(null);
                      return undefined;
                    });
                }}
              >
                Retirer l’adresse
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </SettingsFrame>
  );
}
