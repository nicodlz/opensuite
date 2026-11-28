import * as React from "react";
import type { CalendarEvent, EventContent } from "@opensuite/contracts";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { invitationsClient } from "../mail/client.ts";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icons.tsx";
import { accountId } from "./client.ts";
import { formatTime } from "./format.ts";
import { isRecurring } from "./model.ts";
import { useGuestStatus, useSenders } from "./organizer.ts";
import { NoticeText } from "./invitation-dialog.tsx";
import {
  answerSummary,
  changesSchedule,
  checkNotice,
  guestAnswers,
  guestsOf,
  parseGuests,
  partstatLabel,
  planInvitations,
  sameContent,
  sameGuests,
  type GuestAnswer,
  type InvitationRequest,
} from "./organizer-model.ts";

/**
 * The editor's guest state. A new event may get guests; an existing one keeps
 * the guests the service knows, and one without guests stays without, since
 * invitations start when an event is created.
 */
export function useGuests(event: CalendarEvent | undefined) {
  const status = useGuestStatus(event);
  const senders = useSenders();
  const [edited, setEdited] = useState<string[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const check = useMutation({
    mutationFn: (operationId: string) =>
      invitationsClient.reconcileOrganized({ accountId, operationId }),
    onSettled: () => status.refetch(),
  });
  const data = status.data;
  const known = data ? guestsOf(data) : [];
  const mode =
    event === undefined
      ? "new"
      : data === undefined
        ? status.isError
          ? "error"
          : "loading"
        : data === null
          ? "plain"
          : data.cancelled
            ? "cancelled"
            : data.pendingOperationId
              ? "pending"
              : "organized";
  const sender = data
    ? data.organizer
    : picked !== null && senders.options.includes(picked)
      ? picked
      : (senders.options[0] ?? "");
  return {
    mode,
    status,
    senders,
    sender,
    known,
    list: edited ?? known,
    answers: data ? guestAnswers(data) : new Map<string, GuestAnswer>(),
    check,
    setList: setEdited,
    pick: setPicked,
  };
}
export type Guests = ReturnType<typeof useGuests>;

/** Why the editor cannot save right now, if it cannot. */
export function saveBlock(guests: Guests) {
  const { mode, list, sender, senders } = guests;
  if (mode === "loading") return "Chargement des invités…";
  if (mode === "error") return "Impossible de charger les invités.";
  if (mode === "cancelled") return "Cet événement a été annulé.";
  if (mode === "pending")
    return "Une modification précédente est encore en cours d’envoi.";
  if (mode === "new" && list.length > 0 && !sender)
    return senders.failed
      ? "Impossible de charger vos adresses d’envoi."
      : "Chargement de vos adresses d’envoi…";
  return "";
}

/**
 * The confirmation an edited event needs: "plain" when it has no guests,
 * "unchanged" when nothing would be sent.
 */
export function invitationFor(
  guests: Guests,
  event: CalendarEvent | undefined,
  before: EventContent,
  after: EventContent,
): InvitationRequest | "plain" | "unchanged" {
  const { mode, list, known, sender } = guests;
  if (mode === "plain" || (mode === "new" && list.length === 0)) return "plain";
  if (mode !== "new" && sameContent(before, after) && sameGuests(known, list))
    return "unchanged";
  const options = {
    organizer: sender,
    reset: mode !== "new" && changesSchedule(before, after),
    recurring:
      after.recurrence !== "none" || (event ? isRecurring(event) : false),
  };
  return {
    title: after.title || "(Sans titre)",
    plan: planInvitations(mode === "new" ? null : known, list, options),
    input: {
      accountId,
      eventId: event?.id ?? null,
      organizer: sender,
      attendees: list,
      // Events with guests have no reminders yet; the service refuses them.
      event: { ...after, reminder: mode === "new" ? "none" : before.reminder },
      cancel: false,
    },
  };
}

function GuestRow({
  email,
  answer,
  isNew,
  onRemove,
}: {
  email: string;
  answer: GuestAnswer | undefined;
  isNew: boolean;
  onRemove: (() => void) | null;
}) {
  const label = isNew
    ? "À inviter"
    : answer
      ? partstatLabel(answer.series ?? "NEEDS-ACTION")
      : null;
  return (
    <li className="cal-guest">
      <span className="cal-guest-address">{email}</span>
      {label && (
        <span className="cal-guest-answer" data-answer={answer?.series ?? ""}>
          {label}
        </span>
      )}
      {answer?.occurrences.map((item) => (
        <span key={item.label} className="cal-guest-occurrence">
          {partstatLabel(item.partstat)} le {item.label}
        </span>
      ))}
      {onRemove && (
        <button
          type="button"
          className="cal-icon-button cal-guest-remove"
          aria-label={`Retirer ${email}`}
          title="Retirer"
          onClick={onRemove}
        >
          <Icon name="close" size={16} />
        </button>
      )}
    </li>
  );
}

function AddGuests({
  guests,
  input,
}: {
  guests: Guests;
  input: RefObject<HTMLInputElement | null>;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  function add() {
    const parsed = parseGuests(text, guests.list, guests.sender);
    setError(parsed.error);
    if (parsed.added.length) guests.setList([...guests.list, ...parsed.added]);
    if (!parsed.error) setText("");
  }
  function key(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    add();
  }
  return (
    <>
      <div className="cal-guest-add">
        <input
          ref={input}
          type="text"
          inputMode="email"
          autoComplete="email"
          className="field-input"
          aria-label="Ajouter des invités"
          placeholder="Ajouter des invités par e-mail"
          aria-invalid={Boolean(error)}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setError("");
          }}
          onKeyDown={key}
        />
        <Button type="button" variant="secondary" onClick={add}>
          Ajouter
        </Button>
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

function Sender({ guests }: { guests: Guests }) {
  const { mode, senders, sender } = guests;
  if (mode !== "new")
    return (
      <p className="cal-guests-note">
        Organisateur : {sender}
        {!senders.loading && !senders.options.includes(sender) && (
          <>
            {" "}
            (vous ne pouvez plus envoyer depuis cette adresse, les modifications
            seront donc refusées)
          </>
        )}
      </p>
    );
  return (
    <>
      <label className="field">
        <span className="field-label">Envoyer les invitations depuis</span>
        <select
          className="field-input"
          value={sender}
          disabled={senders.options.length === 0}
          onChange={(event) => guests.pick(event.target.value)}
        >
          {senders.options.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      {senders.failed && (
        <div className="cal-guests-status" role="alert">
          <p>{"Impossible de charger vos adresses d’envoi."}</p>
          <Button type="button" size="small" onClick={senders.retry}>
            Réessayer
          </Button>
        </div>
      )}
    </>
  );
}

function StatusLine({ guests }: { guests: Guests }) {
  const { status, answers, mode, check } = guests;
  const pending = status.data?.pendingOperationId;
  const checked = formatTime(new Date(status.dataUpdatedAt));
  return (
    <div className="cal-guests-status">
      {mode === "cancelled" && (
        <p>
          {
            "Cet événement a été annulé et une annulation a été envoyée à ses invités. Il ne peut plus être modifié."
          }
        </p>
      )}
      {pending && (
        <output>
          Une modification précédente est encore en cours d’envoi aux invités.{" "}
          {check.isError &&
            "Impossible de vérifier son état. Réessayez dans un instant."}
        </output>
      )}
      {check.data && <NoticeText notice={checkNotice(check.data)} />}
      <output className="cal-guests-summary">{answerSummary(answers)}</output>
      <p className="cal-guests-note">
        {status.isError
          ? "Impossible d’actualiser les réponses. Réessayez dans un instant."
          : `Réponses vérifiées à ${checked}.`}
      </p>
      <div className="cal-guests-tools">
        {pending && (
          <Button
            type="button"
            size="small"
            disabled={check.isPending}
            onClick={() => check.mutate(pending)}
          >
            Vérifier l’état
          </Button>
        )}
        <Button
          type="button"
          size="small"
          variant="ghost"
          disabled={status.isFetching}
          onClick={() => void status.refetch()}
        >
          {status.isFetching ? "Actualisation…" : "Actualiser les réponses"}
        </Button>
      </div>
    </div>
  );
}

/** Guests of the event being edited, with their answers. */
export function GuestsField({ guests }: { guests: Guests }) {
  const { mode, list, known, answers } = guests;
  const editable = mode === "new" || mode === "organized";
  const removed = known.filter((item) => !list.includes(item));
  const input = useRef<HTMLInputElement>(null);
  // The removed row takes its button along; typing continues in the field.
  const remove = (email: string) => {
    guests.setList(list.filter((item) => item !== email));
    input.current?.focus();
  };
  return (
    <fieldset className="cal-guests">
      <legend className="field-label">Invités</legend>
      {mode === "plain" && (
        <p className="cal-guests-note">
          Les invités ne peuvent être ajoutés qu’à la création d’un événement.
          Pour inviter des personnes, créez un nouvel événement avec elles.
        </p>
      )}
      {mode === "loading" && (
        <p className="cal-guests-note">Chargement des invités…</p>
      )}
      {mode === "error" && (
        <div className="cal-guests-status" role="alert">
          <p>
            {
              "Impossible de charger les invités de cet événement : il ne peut pas encore être enregistré."
            }
          </p>
          <Button
            type="button"
            size="small"
            onClick={() => void guests.status.refetch()}
          >
            Réessayer
          </Button>
        </div>
      )}
      {!["plain", "loading", "error"].includes(mode) && (
        <Sender guests={guests} />
      )}
      {editable && <AddGuests guests={guests} input={input} />}
      {list.length > 0 && (
        <ul className="cal-guest-list" aria-label="Liste des invités">
          {list.map((email) => (
            <GuestRow
              key={email}
              email={email}
              answer={answers.get(email)}
              isNew={mode === "organized" && !known.includes(email)}
              onRemove={editable ? () => remove(email) : null}
            />
          ))}
        </ul>
      )}
      {removed.length > 0 && (
        <p className="cal-guests-note">
          {removed.length === 1
            ? "Retiré, recevra une annulation : "
            : "Retirés, recevront une annulation : "}
          {removed.join(", ")}
        </p>
      )}
      {mode !== "new" && guests.status.data && <StatusLine guests={guests} />}
    </fieldset>
  );
}
