import { ORPCError } from "@orpc/client";

export type Problem =
  | "offline"
  | "session"
  | "denied"
  | "missing"
  | "target"
  | "conflict"
  | "busy"
  | "invalid"
  | "tooLarge"
  | "unavailable"
  | "unknown";
/** A request the client does not send because the API would refuse its size. */
export class RequestTooLarge extends Error {}
const problemCodes: Record<string, Problem> = {
  UNAUTHORIZED: "session",
  FORBIDDEN: "denied",
  NOT_FOUND: "missing",
  TARGET_NOT_FOUND: "target",
  CONFLICT: "conflict",
  TOO_MANY_REQUESTS: "busy",
  VALIDATION: "invalid",
  BAD_REQUEST: "invalid",
  PAYLOAD_TOO_LARGE: "tooLarge",
  UPSTREAM_UNAVAILABLE: "unavailable",
  SERVICE_UNAVAILABLE: "unavailable",
};
const problemStatuses: Record<number, Problem> = {
  401: "session",
  413: "tooLarge",
};
/** A request that never got an answer is a lost connection, not a refusal. */
export function problemOf(error: unknown, online: boolean): Problem {
  if (error instanceof RequestTooLarge) return "tooLarge";
  if (!online || error instanceof TypeError) return "offline";
  if (!(error instanceof ORPCError)) return "unknown";
  const code: unknown = error.code;
  const known = typeof code === "string" ? problemCodes[code] : undefined;
  return known ?? problemStatuses[error.status] ?? "unknown";
}
/** Where the problem happened, which changes what the user should do. */
export type ProblemContext =
  "load" | "start" | "preview" | "action" | "calendar";
const shared: Record<Problem, string> = {
  offline:
    "Vous êtes hors ligne. Les migrations déjà lancées continuent sur le serveur ; reconnectez-vous, puis réessayez.",
  session: "Votre session a expiré. Reconnectez-vous pour continuer.",
  denied: "Vous n’avez pas accès aux migrations de ce compte.",
  missing: "Cette migration n’existe pas ou n’est pas accessible à votre compte.",
  target:
    "L’agenda de destination n’existe plus. Choisissez un autre agenda ou annulez l’importation.",
  conflict:
    "Cette migration a changé entre-temps. Son dernier état est affiché.",
  busy: "Trop de requêtes. Patientez une minute, puis réessayez.",
  invalid: "Cette action n’est pas possible dans l’état actuel de la migration.",
  tooLarge:
    "Cette demande est trop volumineuse pour le serveur. Choisissez moins de fichiers ou des fichiers plus petits.",
  unavailable: "Le service de migration est indisponible. Réessayez plus tard.",
  unknown: "Une erreur est survenue. Réessayez.",
};
const unconfirmed =
  "Vérifiez vos migrations avant de réessayer : elle a peut-être été créée.";
const specific: Record<ProblemContext, Partial<Record<Problem, string>>> = {
  load: {},
  action: {},
  start: {
    offline: `Vous êtes hors ligne : le lancement de cette migration n’a pas pu être confirmé. ${unconfirmed}`,
    conflict:
      "Une autre importation est déjà en cours. Attendez qu’elle se termine ou annulez-la d’abord.",
    invalid:
      "Le serveur a refusé ces réglages. Vérifiez le dossier de destination, les libellés associés et les limites.",
    unavailable: `Le service de migration est indisponible : le lancement n’a pas pu être confirmé. ${unconfirmed}`,
    unknown: `Le lancement de cette migration n’a pas pu être confirmé. ${unconfirmed}`,
  },
  preview: {
    offline: `Vous êtes hors ligne : l’aperçu n’a pas pu être confirmé. ${unconfirmed}`,
    busy: "Le serveur a refusé un nouvel aperçu d’agenda : plusieurs ont été demandés en moins d’une minute, ou le nombre maximal d’importations d’agenda est atteint. Patientez une minute, ou supprimez des importations d’agenda terminées dans Migration.",
    invalid:
      "Le serveur a refusé ces fichiers. Vérifiez qu’il s’agit d’agendas ICS valides et dans les limites.",
    tooLarge:
      "Ces fichiers sont trop volumineux pour un aperçu commun. Importez-les en plusieurs fois.",
    unknown: `L’aperçu n’a pas pu être confirmé. ${unconfirmed}`,
  },
  calendar: {
    offline:
      "Vous êtes hors ligne. Cette importation d’agenda est en pause ; reprenez-la une fois reconnecté.",
  },
};
export function problemMessage(problem: Problem, context: ProblemContext) {
  return specific[context][problem] ?? shared[problem];
}
