import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import domainDoc from "../../../../docs/operations/domains.md?url";
import outboundDoc from "../../../../docs/operations/outbound.md?url";
import backupDoc from "../../../../docs/operations/backup.md?url";
import developmentDoc from "../../../../docs/development.md?url";
import { domainsClient } from "../domains/client.ts";
import { accountId, mailClient } from "../mail/client.ts";
import { Button } from "../ui/button.tsx";
import { meQuery, setupClient } from "./client.ts";
import { dkimStatus, formatAge, statusLabel, stepStatuses } from "./model.ts";
import {
  CreateUserForm,
  DomainForm,
  TestMessageForm,
  emptyUser,
} from "./setup-forms.tsx";
// Vite injects the stylesheet.
// oxlint-disable-next-line import/no-unassigned-import
import "./setup.css";
// oxlint-disable-next-line import/no-unassigned-import
import "../shell/settings.css";
// oxlint-disable-next-line import/no-unassigned-import
import "../ui/mono.css";

const titles = [
  "Vérification du système",
  "Domaine de messagerie",
  "Relais sortant",
  "Création des utilisateurs",
  "Terminer",
];
const labels = {
  ready: "Prêt",
  attention: "Action requise",
  unknown: "Indisponible",
};
function initialStep() {
  const value = Number(sessionStorage.getItem("opensuite-setup-step"));
  return Number.isInteger(value) && value >= 0 && value < titles.length
    ? value
    : 0;
}
/** Why accounts cannot be created yet: they need the system check. */
function createUserBlocker(loaded: boolean, failed: boolean) {
  if (loaded) return null;
  return failed
    ? "Indisponible tant que la vérification du système ne peut pas être chargée."
    : "Disponible une fois la vérification du système chargée.";
}
export function SetupPage() {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(initialStep);
  const [domainName, setDomainName] = useState("");
  const [testRecipient, setTestRecipient] = useState("");
  const [newUser, setNewUser] = useState(emptyUser);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const me = useQuery(meQuery);
  const authorized = me.data?.role === "admin";
  const status = useQuery({
    queryKey: ["setup-status"],
    queryFn: () => setupClient.status({}),
    enabled: authorized,
  });
  const domains = useQuery({
    queryKey: ["domains"],
    queryFn: () => domainsClient.list({}),
    enabled: authorized,
  });
  const users = useQuery({
    queryKey: ["setup-users"],
    queryFn: () => setupClient.users({}),
    enabled: authorized,
  });
  const domain =
    domains.data?.find((item) => item.name === status.data?.mailDomain) ??
    domains.data?.[0];
  const managedDomains = domains.data?.map((item) => item.name) ?? [];
  const steps = stepStatuses(
    status.data,
    domain,
    users.data?.filter((user) => user.role === "user").length,
    sent,
  );
  function changeStep(next: number) {
    setStep(next);
    setMessage("");
    sessionStorage.setItem("opensuite-setup-step", String(next));
  }
  const refreshDomains = () =>
    queryClient.invalidateQueries({ queryKey: ["domains"] });
  const add = useMutation({
    mutationFn: (value: string) => domainsClient.add({ name: value }),
    onSuccess: async () => {
      setMessage("Domaine ajouté. Publiez les enregistrements ci-dessous.");
      await refreshDomains();
    },
    onError: async () => {
      setMessage(
        "La configuration du domaine n’a pas abouti. Corrigez toute configuration partielle avant de réessayer.",
      );
      await refreshDomains();
    },
  });
  const recheck = useMutation({
    mutationFn: (id: string) => domainsClient.recheck({ domainId: id }),
    onSuccess: async () => {
      setMessage("Vérification DNS terminée.");
      await refreshDomains();
    },
    onError: () =>
      setMessage("La vérification DNS a échoué. Réessayez après analyse."),
  });
  const linkAdmin = useMutation({
    mutationFn: async () => {
      if (!domain || !me.data) throw new Error("Domain unavailable");
      const localPart = me.data.email.split("@")[0];
      if (!localPart) throw new Error("Invalid address");
      return domainsClient.addAddress({
        domainId: domain.id,
        userId: me.data.id,
        localPart,
        isAlias: false,
      });
    },
    onSuccess: async () => {
      setMessage("Adresse de l’administrateur enregistrée pour la réception.");
      await refreshDomains();
    },
    onError: async () => {
      setMessage(
        "L’enregistrement de l’adresse a échoué. Corrigez toute configuration partielle avant de réessayer.",
      );
      await refreshDomains();
    },
  });
  const create = useMutation({
    mutationFn: (user: { email: string; name: string; password: string }) =>
      setupClient.createUser(user),
    onSuccess: async () => {
      setMessage("Utilisateur créé. Transmettez le mot de passe initial de façon sécurisée.");
      await queryClient.invalidateQueries({ queryKey: ["setup-users"] });
    },
    onError: () => {
      setMessage(
        "La création de l’utilisateur n’a pas abouti. Vérifiez s’il existe un compte déjà créé ou partiellement configuré avant de réessayer.",
      );
    },
  });
  const send = useMutation({
    mutationFn: async (recipient: string) => {
      const draft = await mailClient.createDraft({
        accountId,
        draft: {
          to: [{ email: recipient }],
          cc: [],
          bcc: [],
          subject: "Test d’envoi Esuno",
          textBody: "Ceci est un message de test envoyé depuis la configuration d’Esuno.",
          htmlBody: "<p>Ceci est un message de test envoyé depuis la configuration d’Esuno.</p>",
          attachmentBlobIds: [],
          references: [],
        },
      });
      await mailClient.send({ accountId, draftId: draft.id });
    },
    onSuccess: () => {
      setSent(true);
      setMessage(
        "Message de test placé dans la file d’envoi. Confirmez sa remise séparément.",
      );
    },
    onError: () =>
      setMessage(
        "L’envoi du test a échoué ou son résultat est inconnu. Vérifiez vos brouillons et la file d’envoi avant de réessayer.",
      ),
  });
  if (me.isPending)
    return (
      <div className="settings-page esuno-mono">
        <h1>Assistant de configuration</h1>
        <p>Vérification de l’accès administrateur…</p>
      </div>
    );
  if (!authorized)
    return (
      <div className="settings-page esuno-mono">
        <h1>Assistant de configuration</h1>
        <p role="alert">
          Un accès administrateur est nécessaire. Connectez-vous avec un compte
          administrateur pour continuer.
        </p>
      </div>
    );
  return (
    <div className="settings-page esuno-mono setup-page">
      <header className="settings-header">
        <div>
          <h1>Assistant de configuration</h1>
          <p className="settings-subtitle">
            Mettez votre installation en service, une étape à la fois.
          </p>
        </div>
      </header>
      <nav aria-label="Étapes de la configuration" className="setup-steps">
        <ol>
          {titles.map((title, index) => (
            <li key={title}>
              <button
                type="button"
                aria-current={step === index ? "step" : undefined}
                onClick={() => changeStep(index)}
              >
                <span>
                  {index + 1}. {title}
                </span>
                <small>{statusLabel[steps[index] ?? "Unknown"]}</small>
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <section
        className="dependency-card setup-panel"
        aria-labelledby="setup-title"
      >
        <p className="eyebrow">Étape {step + 1} sur 5</p>
        <h2 id="setup-title">{titles[step]}</h2>
        {step === 0 && (
          <>
            <p>
              Les vérifications utilisent les sondes de disponibilité de l’API et
              de Drive. Un signal absent est indiqué comme indisponible.
            </p>
            <ul className="setup-checks">
              <li>
                <span>API</span>
                <strong>
                  {status.isError
                    ? "Indisponible"
                    : status.isPending
                      ? "Vérification"
                      : "Prêt"}
                </strong>
              </li>
              {status.data &&
                (
                  [
                    ["Base de données", status.data.database],
                    ["Stalwart", status.data.stalwart],
                    ["Drive", status.data.drive],
                    ["Stockage objet de Drive", status.data.objectStorage],
                    ["Configuration du relais SES", status.data.relay],
                    ["Marqueur de sauvegarde", status.data.backup],
                  ] satisfies [string, keyof typeof labels][]
                ).map(([label, state]) => (
                  <li key={label}>
                    <span>{label}</span>
                    <strong>{labels[state]}</strong>
                  </li>
                ))}
            </ul>
            {status.isPending && <p>Vérification des dépendances…</p>}
            {status.isError && (
              <p role="alert">Les vérifications des dépendances sont indisponibles.</p>
            )}
            {status.data?.backupAgeSeconds !== null &&
              status.data?.backupAgeSeconds !== undefined && (
                <p>
                  Dernier marqueur de réussite :{" "}
                  {formatAge(status.data.backupAgeSeconds)}. Un marqueur ne
                  prouve pas qu’une restauration fonctionne.
                </p>
              )}
            <p>
              Le stockage objet reflète la vérification du compartiment de Drive ;
              vérifiez séparément le stockage des e-mails.{" "}
              <a href={backupDoc}>Sauvegarde et restauration</a>
            </p>
            {status.data?.backup === "unknown" && (
              <p>
                La fraîcheur des sauvegardes nécessite que le répertoire de
                marqueurs de l’observateur soit monté en lecture seule dans l’API
                et que SETUP_BACKUP_MARKER désigne le fichier marqueur.
              </p>
            )}
            <Button
              variant="secondary"
              onClick={() => void status.refetch()}
              disabled={status.isFetching}
            >
              Relancer les vérifications
            </Button>
          </>
        )}
        {step === 1 && (
          <>
            <p>
              Ajoutez un domaine et recopiez ses enregistrements DNS chez votre
              fournisseur DNS. Cet assistant ne modifie jamais le DNS. Fusionnez
              SPF avec votre politique existante.
            </p>
            <p>
              <strong>
                Le basculement des MX est une opération manuelle validée par le
                propriétaire.
              </strong>{" "}
              Notez les routes actuelles et validez le flux de messagerie avant de
              basculer. Voir{" "}
              <a href={`${domainDoc}#removal-and-recovery`}>
                retour arrière et restauration du domaine
              </a>
              .
            </p>
            {domains.isPending && <p>Chargement des domaines…</p>}
            {domains.isError && <p role="alert">Impossible de charger les domaines.</p>}
            {!domain && !domains.isPending && !domains.isError && (
              <DomainForm
                busy={add.isPending}
                name={domainName}
                onName={setDomainName}
                onAdd={(name) =>
                  add.mutateAsync(name).then(
                    () => true,
                    () => false,
                  )
                }
              />
            )}
            {domain && (
              <>
                <h3>{domain.name}</h3>
                {me.data?.email.toLowerCase().endsWith(`@${domain.name}`) &&
                  (domain.addresses.some(
                    (address) =>
                      address.userId === me.data.id && !address.isAlias,
                  ) ? (
                    <p>
                      L’adresse de l’administrateur est enregistrée pour la
                      réception.
                    </p>
                  ) : (
                    <>
                      <p>
                        Enregistrez l’adresse de votre boîte d’administrateur pour
                        la réception.
                      </p>
                      <Button
                        variant="secondary"
                        disabled={linkAdmin.isPending}
                        onClick={() => linkAdmin.mutate()}
                      >
                        Enregistrer l’adresse de l’administrateur
                      </Button>
                    </>
                  ))}
                <p>
                  État : {domain.status} ·{" "}
                  {domain.checkedAt
                    ? `Vérifié le ${new Date(domain.checkedAt).toLocaleString("fr-FR")}`
                    : "Pas encore vérifié"}
                </p>
                <div className="domain-records">
                  {domain.records.map((record) => (
                    <article
                      className="domain-record"
                      key={`${record.type}-${record.name}-${record.value}`}
                    >
                      <strong>
                        {record.type} · {record.status}
                        {record.priority === undefined
                          ? ""
                          : ` · Priorité ${record.priority}`}
                      </strong>
                      <div>
                        Nom : <code className="selectable">{record.name}</code>
                      </div>
                      <div>
                        Valeur : <code className="selectable">{record.value}</code>
                      </div>
                      <Button
                        variant="ghost"
                        size="small"
                        onClick={() =>
                          void navigator.clipboard.writeText(record.name).then(
                            () => setMessage("Nom de l’enregistrement copié."),
                            () =>
                              setMessage(
                                "Copie impossible. Sélectionnez le nom pour le copier.",
                              ),
                          )
                        }
                      >
                        Copier le nom de {record.name}
                      </Button>
                      <Button
                        variant="ghost"
                        size="small"
                        onClick={() =>
                          void navigator.clipboard.writeText(record.value).then(
                            () => setMessage("Valeur de l’enregistrement copiée."),
                            () =>
                              setMessage(
                                "Copie impossible. Sélectionnez la valeur pour la copier.",
                              ),
                          )
                        }
                      >
                        Copier la valeur de {record.name}
                      </Button>
                    </article>
                  ))}
                </div>
                <div className="dialog-actions">
                  <Button
                    variant="secondary"
                    onClick={() => recheck.mutate(domain.id)}
                    disabled={recheck.isPending}
                  >
                    Revérifier le DNS
                  </Button>
                </div>
              </>
            )}
          </>
        )}
        {step === 2 && (
          <>
            <p>
              Relais SES :{" "}
              <strong>
                {status.data ? labels[status.data.relay] : "Indisponible"}
              </strong>
              . DNS DKIM : <strong>{statusLabel[dkimStatus(domain)]}</strong>.
            </p>
            <p>
              L’état du relais utilise la connexion de gestion du fournisseur et
              contrôle les réglages enregistrés ; il ne prouve ni les
              identifiants, ni la remise effective, ni l’alignement DKIM.{" "}
              <a href={outboundDoc}>Configuration de l’envoi et retour arrière</a>
            </p>
            <TestMessageForm
              busy={send.isPending}
              recipient={testRecipient}
              onRecipient={setTestRecipient}
              onSend={(recipient) => send.mutate(recipient)}
            />
            <p>
              L’envoi place un message de votre propre boîte dans la file
              d’attente ; confirmez sa réception et examinez séparément les échecs
              de remise.
            </p>
          </>
        )}
        {step === 3 && (
          <>
            <p>
              Créez un compte avec un mot de passe initial. L’adresse doit
              appartenir à un domaine géré :{" "}
              <strong>
                {managedDomains.length > 0
                  ? managedDomains.join(", ")
                  : (status.data?.mailDomain ?? "le MAIL_DOMAIN configuré")}
              </strong>
              . Ajoutez d’abord un domaine pour l’utiliser. L’inscription publique
              reste désactivée.
            </p>
            <CreateUserForm
              managedDomains={managedDomains}
              blocker={createUserBlocker(
                status.data !== undefined,
                status.isError,
              )}
              busy={create.isPending}
              user={newUser}
              onUser={setNewUser}
              onCreate={(user) =>
                create.mutateAsync(user).then(
                  () => true,
                  () => false,
                )
              }
            />
            {users.data && (
              <p>
                {users.data.length} compte{users.data.length === 1 ? "" : "s"}{" "}
                actif{users.data.length === 1 ? "" : "s"}, administrateurs compris.
              </p>
            )}
            {users.isError && <p role="alert">Impossible de charger les comptes.</p>}
          </>
        )}
        {step === 4 && (
          <>
            <p>
              Vérifiez l’état actuel avant d’utiliser la suite. Les vérifications
              inconnues ou à faire demandent encore votre attention.
            </p>
            <ul className="setup-checks">
              {titles.slice(0, 4).map((title, index) => (
                <li key={title}>
                  <span>{title}</span>
                  <strong>{statusLabel[steps[index] ?? "Unknown"]}</strong>
                </li>
              ))}
            </ul>
            <p>
              Testez la réception et validez votre plan de sauvegarde et de
              restauration avant la mise en production.
            </p>
            <div className="setup-links">
              <a href="/mail">Ouvrir Mail</a>
              <a href="/drive">Ouvrir Drive</a>
              <a href={developmentDoc}>Documentation d’installation</a>
              <a href={domainDoc}>Gestion des domaines</a>
              <a href={backupDoc}>Sauvegarde et restauration</a>
            </div>
          </>
        )}
        <output aria-live="polite">{message}</output>
        <div className="setup-navigation">
          {step > 0 && (
            <Button variant="secondary" onClick={() => changeStep(step - 1)}>
              Précédent
            </Button>
          )}
          {step < 4 && (
            <Button onClick={() => changeStep(step + 1)}>Continuer</Button>
          )}
        </div>
      </section>
    </div>
  );
}
