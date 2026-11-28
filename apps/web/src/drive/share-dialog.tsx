import { ORPCError } from "@orpc/client";
import * as React from "react";
import { DriveCommandSchema, type DriveShare } from "@opensuite/contracts";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { Button } from "../ui/button.tsx";
import { DialogContent } from "../ui/dialog.tsx";
import { TextField } from "../ui/text-field.tsx";
import { useToast } from "../ui/toast.tsx";
import { command } from "./client.ts";
import type { DriveEntry } from "./model.ts";
import { Links } from "./share-links.tsx";
import {
  attempt,
  nextRevoke,
  type Access,
  type AccessQuery,
  type FocusAfter,
  type Tools,
} from "./share-shared.ts";

const accessLabel: Record<Access, string> = {
  read: "Lecteur",
  write: "Éditeur",
};

function sharesQuery(id: string) {
  return queryOptions({
    queryKey: ["drive", "shares", id],
    queryFn: async () => {
      const result = await command({ action: "shares", id });
      if (!("shares" in result)) throw new Error("Unexpected Drive response");
      return result;
    },
  });
}
function shareError(error: unknown) {
  if (!(error instanceof ORPCError))
    return "Impossible de partager cet élément. Réessayez.";
  switch (error.code) {
    case "RECIPIENT_NOT_FOUND":
      return "Aucun compte de ce serveur n’utilise cette adresse.";
    case "TOO_MANY_REQUESTS":
      return "Trop de tentatives de partage. Réessayez plus tard.";
    case "SERVICE_UNAVAILABLE":
      return "Le partage est momentanément indisponible. Réessayez plus tard.";
    case "BAD_REQUEST":
      return error.message;
    default:
      return "Impossible de partager cet élément. Vérifiez l’accès et réessayez.";
  }
}
/**
 * People and public links with access to `entry`. Each row has its own Copy
 * and Revoke buttons, so nothing has to be typed again to manage access.
 */
export function ShareDialog({
  entry,
  focusAfter,
}: {
  entry: DriveEntry;
  focusAfter: FocusAfter;
}) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const query = useQuery(sharesQuery(entry.id));
  const addressRef = useRef<HTMLInputElement>(null);
  const tools: Tools = {
    entry,
    focusAfter,
    notify: (message) => notify({ message }),
    refresh: () =>
      queryClient.invalidateQueries({
        queryKey: sharesQuery(entry.id).queryKey,
      }),
    copy: (value, message) => {
      void Promise.resolve()
        .then(() => navigator.clipboard.writeText(value))
        .then(
          () => notify({ message }),
          () =>
            notify({
              message: "Copie impossible. Sélectionnez le texte et copiez-le manuellement.",
            }),
        );
    },
  };
  return (
    <DialogContent
      title={`Partager « ${entry.name} »`}
      description="L’accès concerne cet élément uniquement, pas ce qu’il contient déjà."
      closeLabel="Fermer"
      className="drive-share-dialog"
    >
      <ShareForm tools={tools} addressRef={addressRef} />
      <People tools={tools} query={query} addressRef={addressRef} />
      {entry.kind === "file" && <Links tools={tools} query={query} />}
    </DialogContent>
  );
}

function ShareForm({
  tools,
  addressRef,
}: {
  tools: Tools;
  addressRef: RefObject<HTMLInputElement | null>;
}) {
  const [address, setAddress] = useState("");
  const [access, setAccess] = useState<Access>("read");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const accessId = useId();
  async function share(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const recipient = address.trim();
    const input = DriveCommandSchema.safeParse({
      action: "share",
      id: tools.entry.id,
      address: recipient,
      access,
    });
    setError(
      input.success ? "" : "Saisissez une adresse e-mail, par exemple nom@exemple.fr.",
    );
    if (input.success)
      await attempt(
        setBusy,
        async () => {
          await command(input.data);
          await tools.refresh();
          setAddress("");
          tools.notify(`Partagé avec ${recipient}.`);
        },
        (failure) => setError(shareError(failure)),
      );
    addressRef.current?.focus();
  }
  return (
    <form
      className="drive-share-form"
      noValidate
      onSubmit={(event) => {
        void share(event);
      }}
    >
      <TextField
        ref={addressRef}
        label="Ajouter une personne"
        placeholder="Adresse e-mail"
        type="email"
        autoComplete="off"
        spellCheck={false}
        value={address}
        error={error}
        onChange={(event) => setAddress(event.target.value)}
      />
      <div className="field">
        <label className="field-label" htmlFor={accessId}>
          Rôle
        </label>
        <select
          id={accessId}
          className="field-input"
          value={access}
          onChange={(event) =>
            setAccess(event.target.value === "write" ? "write" : "read")
          }
        >
          <option value="read">{accessLabel.read}</option>
          <option value="write">{accessLabel.write}</option>
        </select>
      </div>
      <Button type="submit" disabled={busy}>
        Partager
      </Button>
    </form>
  );
}

function People({
  tools,
  query,
  addressRef,
}: {
  tools: Tools;
  query: AccessQuery;
  addressRef: RefObject<HTMLInputElement | null>;
}) {
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const headingId = useId();
  const shares = query.data?.shares ?? [];
  async function revoke(share: DriveShare) {
    tools.focusAfter(
      nextRevoke(listRef.current, share.id, () => addressRef.current),
    );
    await attempt(
      setBusy,
      async () => {
        await command({
          action: "unshare",
          id: tools.entry.id,
          shareId: share.id,
        });
        await tools.refresh();
        tools.notify(
          share.address
            ? `Accès retiré à ${share.address}.`
            : "Accès retiré.",
        );
      },
      () => tools.notify("Impossible de retirer l’accès. Réessayez."),
    );
  }
  return (
    <section className="drive-share-section" aria-labelledby={headingId}>
      <h3 id={headingId}>Personnes ayant accès</h3>
      {query.isPending ? (
        <p className="drive-share-empty">Chargement des accès…</p>
      ) : query.isError ? (
        <div className="drive-share-empty" role="alert">
          <p>Impossible de charger les personnes ayant accès.</p>
          <Button
            variant="secondary"
            size="small"
            onClick={() => {
              void query.refetch();
            }}
          >
            Réessayer
          </Button>
        </div>
      ) : shares.length === 0 ? (
        <ul className="drive-share-list">
          <OwnerRow />
        </ul>
      ) : (
        <ul className="drive-share-list" ref={listRef}>
          <OwnerRow />
          {shares.map((share) => (
            <PersonRow
              key={share.id}
              share={share}
              busy={busy}
              tools={tools}
              onRevoke={() => {
                void revoke(share);
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function OwnerRow() {
  return (
    <li>
      <span className="mono-avatar" aria-hidden="true">
        V
      </span>
      <span className="drive-share-who">
        <strong>Vous</strong>
        <small>Propriétaire</small>
      </span>
    </li>
  );
}

function PersonRow({
  share,
  busy,
  tools,
  onRevoke,
}: {
  share: DriveShare;
  busy: boolean;
  tools: Tools;
  onRevoke: () => void;
}) {
  const who = share.address;
  return (
    <li data-id={share.id}>
      <span className="mono-avatar is-outline" aria-hidden="true">
        {(who ?? "?").slice(0, 1)}
      </span>
      <span className="drive-share-who">
        <strong>{who ?? "Compte indisponible"}</strong>
        <small>{accessLabel[share.access]}</small>
      </span>
      {who !== null && (
        <Button
          variant="ghost"
          size="small"
          className="drive-copy"
          aria-label={`Copier ${who}`}
          onClick={() => tools.copy(who, "Adresse copiée.")}
        >
          Copier
        </Button>
      )}
      <Button
        variant="secondary"
        size="small"
        className="drive-revoke"
        aria-label={`Retirer l’accès à ${who ?? "un compte indisponible"}`}
        disabled={busy}
        onClick={onRevoke}
      >
        Retirer
      </Button>
    </li>
  );
}
