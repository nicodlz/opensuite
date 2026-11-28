import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Button } from "../ui/button.tsx";
import { TextField } from "../ui/text-field.tsx";
import { useToast } from "../ui/toast.tsx";
import {
  accountId,
  useMigrationClients,
  type DirectReport,
  type MailReport,
} from "./clients.tsx";
import { ConfirmAction } from "./confirm.tsx";
import { ProblemNotice, Select } from "./parts.tsx";
import { networkMode, useMailboxes, useMigrationKey } from "./queries.ts";

type Action = "cancel" | "resume" | "remap";

function useMailRequests(kind: "mail" | "direct", jobId: string) {
  const clients = useMigrationClients();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const { key } = useMigrationKey();
  const [password, setPassword] = useState("");
  const [mailboxId, setMailboxId] = useState("");
  const input = { accountId, jobId };
  const service = kind === "mail" ? clients.mail : clients.direct;
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  // The replacement password is read from state, never kept as a variable.
  const act = useMutation({
    networkMode,
    mutationFn: (action: Action): Promise<MailReport | DirectReport> => {
      if (action === "cancel") return service.cancel(input);
      if (action === "remap")
        return clients.mail.remap({ ...input, mailboxId, labels: {} });
      if (kind === "mail") return clients.mail.resume(input);
      return clients.direct.resume(password ? { ...input, password } : input);
    },
    onSuccess: (report) => {
      setPassword("");
      queryClient.setQueryData([...key, kind, jobId], report);
    },
    onSettled: refresh,
  });
  const abandon = useMutation({
    networkMode,
    mutationFn: (uncertainCount: number) =>
      service.abandon({ ...input, confirm: true, uncertainCount }),
    onSuccess: async () => {
      toast.notify({
        message: "Importation abandonnée. Les messages déjà livrés n’ont pas été supprimés.",
      });
      // Leave first, so the removed job is not requested again.
      await navigate({ to: "/settings/migration" });
      queryClient.removeQueries({ queryKey: [...key, kind, jobId] });
      await refresh();
    },
    onError: refresh,
  });
  return { act, abandon, password, setPassword, mailboxId, setMailboxId };
}

function RemapForm({
  mailboxId,
  onMailbox,
  onSubmit,
  busy,
}: {
  mailboxId: string;
  onMailbox: (id: string) => void;
  onSubmit: () => void;
  busy: boolean;
}) {
  const mailboxes = useMailboxes();
  return (
    <form
      className="migration-inline-form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (mailboxId) onSubmit();
      }}
    >
      <Select
        label="Nouveau dossier de destination"
        value={mailboxId}
        options={mailboxes.data ?? []}
        onChange={onMailbox}
      />
      <p className="field-description">
        Les libellés associés précédemment ne sont pas réappliqués ; les messages
        restants vont uniquement dans ce dossier.
      </p>
      <Button type="submit" disabled={busy || !mailboxId}>
        Reprendre avec ce dossier
      </Button>
    </form>
  );
}

type Requests = ReturnType<typeof useMailRequests>;
type Props = {
  kind: "mail" | "direct";
  report: MailReport | DirectReport;
  requests: Requests;
  busy: boolean;
};

/** The way forward for a job that needs attention, if the server offers one. */
function Recovery({ kind, report, requests, busy }: Props) {
  const action = report.recovery?.action;
  if (report.status !== "attention" || report.cancelRequested) return null;
  if (action === "cancel") return null;
  if (action === "remap")
    return (
      <RemapForm
        mailboxId={requests.mailboxId}
        onMailbox={requests.setMailboxId}
        onSubmit={() => requests.act.mutate("remap")}
        busy={busy}
      />
    );
  return (
    <form
      className="migration-inline-form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        requests.act.mutate("resume");
      }}
    >
      {kind === "direct" && (
        <p className="migration-note">
          Si la connexion échoue encore, vérifiez le serveur, le port et le mot de
          passe d’application, et demandez à votre administrateur si ce serveur
          est autorisé pour la migration.
        </p>
      )}
      {kind === "direct" && (
        <TextField
          label="Nouveau mot de passe d’application (seulement si l’ancien a expiré ou a été refusé)"
          type="password"
          autoComplete="new-password"
          value={requests.password}
          onChange={(event) => requests.setPassword(event.target.value)}
        />
      )}
      <Button type="submit" disabled={busy}>
        Reprendre l’importation
      </Button>
    </form>
  );
}

function StopButtons({ kind, report, requests, busy }: Props) {
  const canCancel =
    !report.cancelRequested &&
    ["queued", "running", "attention"].includes(report.status);
  const uncertain = report.abandonment?.uncertainCount ?? 0;
  const messages = uncertain === 1 ? "message incertain" : "messages incertains";
  return (
    <div className="migration-actions">
      {canCancel && (
        <ConfirmAction
          label="Annuler l’importation"
          title="Annuler cette importation ?"
          description={`Les messages déjà importés restent dans votre messagerie ; le reste n’est pas importé.${kind === "direct" ? " Le mot de passe d’application conservé est supprimé." : ""}`}
          confirmLabel="Annuler l’importation"
          disabled={busy}
          onConfirm={() => requests.act.mutate("cancel")}
        />
      )}
      {report.abandonment && (
        <ConfirmAction
          label="Abandonner l’importation"
          title="Abandonner cette importation ?"
          description={report.abandonment.warning}
          acknowledge={`J’ai vérifié ma messagerie pour les ${String(uncertain)} ${messages}.`}
          confirmLabel="Abandonner l’importation"
          disabled={busy}
          onConfirm={() => requests.abandon.mutate(uncertain)}
        />
      )}
    </div>
  );
}

/** Recovery, cancellation and abandonment of a server-run mail import. */
export function MailActions({
  kind,
  report,
}: {
  kind: "mail" | "direct";
  report: MailReport | DirectReport;
}) {
  const requests = useMailRequests(kind, report.id);
  const props = {
    kind,
    report,
    requests,
    busy: requests.act.isPending || requests.abandon.isPending,
  };
  const failure = requests.act.error ?? requests.abandon.error;
  return (
    <div className="migration-job-actions">
      {report.recovery && (
        <p className="migration-note">{report.recovery.message}</p>
      )}
      <Recovery {...props} />
      <StopButtons {...props} />
      {failure && <ProblemNotice error={failure} context="action" />}
    </div>
  );
}
