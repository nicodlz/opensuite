import {
  OrganizerActionSchema,
  type EventContent,
  type OrganizerAction,
  type invitationsContract,
} from "@opensuite/contracts";
import type { InferContractRouterOutputs } from "@orpc/contract";
import { failureCode } from "../mail/invitation-model.ts";
import { calendarLocale } from "./format.ts";

type Outputs = InferContractRouterOutputs<typeof invitationsContract>;
export type OrganizerStatus = Outputs["organizedStatus"];
export type OrganizerResult = Outputs["organize"];
export type CheckedReply = Outputs["processReply"];
/** The service accepts at most this many guests per event. */
export const guestLimit = 100;
const address = OrganizerActionSchema.shape.organizer;

/**
 * Guests typed or pasted into the guest field, separated by commas,
 * semicolons or spaces. Addresses already listed are skipped.
 */
export function parseGuests(text: string, current: string[], self: string) {
  const added: string[] = [];
  for (const part of text.split(/[\s,;]+/).filter(Boolean)) {
    const parsed = address.safeParse(part.replace(/^<|>$/g, "").toLowerCase());
    if (!parsed.success)
      return {
        added,
        error: `« ${part} » n’est pas une adresse e-mail valide.`,
      };
    if (parsed.data === self.toLowerCase())
      return { added, error: "Vous êtes l’organisateur, pas un invité." };
    if (!current.includes(parsed.data) && !added.includes(parsed.data))
      added.push(parsed.data);
  }
  if (current.length + added.length > guestLimit)
    return {
      added: [],
      error: `Un événement peut avoir jusqu’à ${String(guestLimit)} invités.`,
    };
  return { added, error: "" };
}

/** Who gets which message when the organizer confirms a change. */
export type InvitationPlan = {
  kind: "create" | "update" | "cancel";
  organizer: string;
  /** Guests invited for the first time (iTIP REQUEST). */
  invite: string[];
  /** Guests who stay and receive the updated event (iTIP REQUEST). */
  update: string[];
  /** Removed guests, or everyone when the event is cancelled (iTIP CANCEL). */
  cancel: string[];
  /** The time or repetition changed, so answers start over. */
  reset: boolean;
  recurring: boolean;
};

/** `before` is null for a new event; the organizer never mails itself. */
export function planInvitations(
  before: string[] | null,
  after: string[],
  options: Pick<InvitationPlan, "organizer" | "reset" | "recurring"> & {
    cancel?: boolean;
  },
): InvitationPlan {
  const { cancel = false, ...rest } = options;
  const others = (list: string[]) =>
    list.filter((item) => item !== options.organizer.toLowerCase());
  const prior = others(before ?? []);
  const next = cancel ? [] : others(after);
  return {
    ...rest,
    kind: cancel ? "cancel" : before === null ? "create" : "update",
    invite: next.filter((item) => !prior.includes(item)),
    update: next.filter((item) => prior.includes(item)),
    cancel: prior.filter((item) => !next.includes(item)),
  };
}

const guests = (count: number) =>
  count === 1 ? "1 invité" : `${String(count)} invités`;
export const recipientsOf = (plan: InvitationPlan) => [
  ...plan.invite,
  ...plan.update,
  ...plan.cancel,
];

/** The groups of messages a confirmation lists, in sending order. */
export function planGroups(plan: InvitationPlan) {
  return [
    { label: "Invitation", recipients: plan.invite },
    { label: "Invitation mise à jour", recipients: plan.update },
    { label: "Annulation", recipients: plan.cancel },
  ].filter((group) => group.recipients.length > 0);
}

/** Title, explanation and confirm button of the confirmation dialog. */
export function planWording(plan: InvitationPlan) {
  const total = guests(recipientsOf(plan).length);
  if (plan.kind === "cancel")
    return {
      title: "Annuler l’événement pour tout le monde ?",
      action: "Annuler l’événement et prévenir les invités",
      notes: [
        `Une annulation est envoyée à ${total}. L’événement est ensuite retiré de votre agenda. Cette action est irréversible.`,
      ],
    };
  const notes = [
    `Les messages sont envoyés depuis ${plan.organizer} à ${total}. Esuno les transmet à votre serveur de messagerie et ne peut pas confirmer qu’ils arrivent.`,
  ];
  if (plan.kind === "update" && plan.recurring)
    notes.push("Les modifications s’appliquent à toutes les occurrences.");
  if (plan.reset && plan.update.length > 0)
    notes.push(
      "L’horaire ou la répétition a changé : les invités devront répondre à nouveau.",
    );
  return {
    title:
      plan.kind === "create"
        ? "Envoyer les invitations ?"
        : "Envoyer les mises à jour ?",
    action:
      plan.kind === "create"
        ? "Envoyer les invitations"
        : "Enregistrer et envoyer",
    notes,
  };
}

export type Tone = "success" | "pending" | "danger";
export type Notice = { tone: Tone; text: string; details: string[] };
const reasons = {
  sender_unavailable: "votre adresse d’envoi n’est plus disponible",
  submission_rejected: "le serveur de messagerie a refusé le message",
} as const;
const messages = {
  create: { some: "Invitations", none: "Aucune invitation" },
  update: { some: "Mises à jour", none: "Aucune mise à jour" },
  cancel: { some: "Annulations", none: "Aucune annulation" },
};

/** What a send reported, without claiming that anything was delivered. */
export function resultNotice(
  plan: InvitationPlan,
  result: OrganizerResult,
): Notice {
  if (result.state === "pending" || result.state === "applied")
    return {
      tone: "pending",
      text: "L’événement est enregistré, mais l’envoi n’est pas encore terminé. Vérifiez à nouveau l’état dans un instant.",
      details: [],
    };
  const failed = result.failedRecipients ?? [];
  const handed = recipientsOf(plan).length - failed.length;
  const what = messages[plan.kind];
  const text =
    handed > 0
      ? `${what.some} transmises à votre serveur de messagerie pour ${guests(handed)}. La remise n’est pas confirmée.`
      : `${what.none} n’a pu être transmise à votre serveur de messagerie.`;
  return {
    tone: failed.length ? "danger" : "success",
    text,
    details: notSent(result),
  };
}
const notSent = (result: OrganizerResult) =>
  (result.failedRecipients ?? []).map(
    (item) => `Non envoyé à ${item.email} : ${reasons[item.reason]}.`,
  );

/** The outcome of an earlier change, checked from its event's guest list. */
export function checkNotice(result: OrganizerResult): Notice {
  if (result.state === "pending" || result.state === "applied")
    return {
      tone: "pending",
      text: "La modification précédente n’est toujours pas entièrement envoyée. Vérifiez à nouveau dans un instant.",
      details: [],
    };
  const details = notSent(result);
  return details.length
    ? {
        tone: "danger",
        text: "La modification précédente a été envoyée, sauf à ces invités :",
        details,
      }
    : {
        tone: "success",
        text: "La modification précédente a été transmise à votre serveur de messagerie. La remise n’est pas confirmée.",
        details: [],
      };
}

/** A refusal or an unknown outcome reported by the service. */
export function failureNotice(error: unknown): Notice {
  const code = failureCode(error);
  const refused = {
    CONFLICT:
      "L’événement a été modifié ailleurs, ou une modification précédente est encore en cours d’envoi. Rien n’a été envoyé. Fermez cette fenêtre et rouvrez l’événement.",
    FORBIDDEN:
      "Vous ne pouvez pas envoyer depuis cette adresse ni modifier cet agenda. Rien n’a été envoyé.",
    NOT_FOUND:
      "Cet événement n’existe plus ou n’a pas d’invitations. Rien n’a été envoyé.",
    VALIDATION:
      "Ces détails ne peuvent pas être envoyés : un événement avec des invités ne peut ni avoir de rappel ni changer d’agenda. Rien n’a été envoyé.",
    TOO_MANY_REQUESTS:
      "Trop de messages ont été envoyés récemment. Rien n’a été envoyé ; réessayez plus tard.",
  } as const;
  if (code === "UNCERTAIN")
    return {
      tone: "pending",
      text: "Esuno n’a pas pu confirmer l’envoi des messages. Vous pouvez réessayer sans risque : chaque invité reçoit cette modification au plus une fois.",
      details: [],
    };
  return { tone: "danger", text: refused[code], details: [] };
}

/** Whether a failed attempt may be repeated with the same request ID. */
export const isUncertain = (error: unknown) =>
  failureCode(error) === "UNCERTAIN";

const participation: Partial<Record<string, string>> = {
  ACCEPTED: "Accepté",
  TENTATIVE: "Peut-être",
  DECLINED: "Refusé",
  "NEEDS-ACTION": "En attente",
  DELEGATED: "Délégué",
};
export const partstatLabel = (partstat: string) =>
  participation[partstat.toUpperCase()] ?? "Réponse inconnue";

/** A readable name for an occurrence key of the service, if it is one. */
export function occurrenceLabel(occurrence: string) {
  const [kind = "", value = ""] = occurrence.split(/:(.*)/s);
  const day = { weekday: "short", month: "short", day: "numeric" } as const;
  if (kind === "instant" && /^\d+$/.test(value))
    return new Date(Number(value)).toLocaleString(calendarLocale, {
      ...day,
      hour: "numeric",
      minute: "2-digit",
    });
  if (kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return new Date(`${value}T00:00:00`).toLocaleDateString(
      calendarLocale,
      day,
    );
  if (kind === "floating" && !Number.isNaN(Date.parse(value)))
    return new Date(value).toLocaleString(calendarLocale, {
      ...day,
      hour: "numeric",
      minute: "2-digit",
    });
  return occurrence === "master" ? null : occurrence;
}

export type GuestAnswer = {
  /** Answer for the whole series; null when only occurrences were answered. */
  series: string | null;
  occurrences: { label: string; partstat: string }[];
};
/** Answers per guest address, the series first, then single occurrences. */
export function guestAnswers(status: OrganizerStatus) {
  const result = new Map<string, GuestAnswer>();
  for (const item of status.attendees) {
    const entry = result.get(item.email) ?? { series: null, occurrences: [] };
    const label = occurrenceLabel(item.occurrence);
    if (label === null) entry.series = item.partstat;
    else entry.occurrences.push({ label, partstat: item.partstat });
    result.set(item.email, entry);
  }
  return result;
}
export const guestsOf = (status: OrganizerStatus) => [
  ...new Set(status.attendees.map((item) => item.email.toLowerCase())),
];

/** A count per answer, for a short summary that screen readers announce. */
export function answerSummary(answers: Map<string, GuestAnswer>) {
  const counts = new Map<string, number>();
  for (const answer of answers.values()) {
    const label = partstatLabel(answer.series ?? "NEEDS-ACTION");
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts]
    .map(([label, count]) => `${label} : ${String(count)}`)
    .join(", ");
}

const scheduleFields = ["start", "end", "allDay", "recurrence"] as const;
/** Guests answer again when the time or repetition changes. */
export const changesSchedule = (before: EventContent, after: EventContent) =>
  scheduleFields.some((field) => before[field] !== after[field]);
const fields = [
  ...scheduleFields,
  "title",
  "description",
  "location",
  "calendarId",
  "timeZone",
] as const;
export const sameContent = (before: EventContent, after: EventContent) =>
  fields.every((field) => before[field] === after[field]);
export const sameGuests = (before: string[], after: string[]) =>
  before.length === after.length &&
  before.every((item) => after.includes(item));

/** What the dialog sends; the request ID is chosen when it is sent. */
export type InvitationRequest = {
  plan: InvitationPlan;
  input: Omit<OrganizerAction, "requestId">;
  /** Shown in the dialog: the event's title. */
  title: string;
};

/** Messages about guest replies that could not be counted. */
export const replyResults: Record<CheckedReply["result"], string> = {
  applied: "Comptée dans la liste des invités.",
  pending: "Sera comptée une fois la modification en cours envoyée.",
  unverified: "Non comptée : Esuno n’a pas pu confirmer qui l’a envoyée.",
  stale: "Non comptée : elle répond à une version précédente de l’événement.",
  duplicate: "Déjà comptée.",
  conflict:
    "Non comptée : elle ne correspond à aucun invité ni aucune occurrence actuels.",
};
