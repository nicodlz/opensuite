import type { DraftContent, mailContract } from "@opensuite/contracts";
import type { ContractRouterClient } from "@orpc/contract";
import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { Attachment } from "./composer-parts.tsx";
import { parseAddresses } from "./model.ts";

export type ComposerFields = {
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  bodyEdited: boolean;
  attachments: Attachment[];
};

export const joinAddresses = (list: { email: string }[]) =>
  list.map((address) => address.email).join(", ");

// The editor displays addresses without names. Keep the original structured
// values when a recipient field itself was not edited.
function recipients(value: string, original: DraftContent["to"]) {
  return value === joinAddresses(original)
    ? original
    : parseAddresses(value).addresses;
}

type RecipientField = "to" | "cc" | "bcc";

export function invalidRecipientFields(
  fields: ComposerFields,
): RecipientField[] {
  const names: RecipientField[] = ["to", "cc", "bcc"];
  return names.filter(
    (name) => parseAddresses(fields[name]).invalid.length > 0,
  );
}

export function closingError(
  fields: ComposerFields,
  pending: number,
  failures: number,
) {
  if (invalidRecipientFields(fields).length)
    return "Complétez ou retirez les adresses invalides avant de fermer. Les adresses incomplètes ne sont pas enregistrées.";
  if (pending) return "Attendez la fin de l’envoi des pièces jointes.";
  if (failures)
    return "Réessayez ou retirez les pièces jointes en échec avant de fermer.";
  return "";
}

export function toContent(
  base: DraftContent,
  fields: ComposerFields,
): DraftContent {
  return {
    ...base,
    from: fields.from || undefined,
    to: recipients(fields.to, base.to),
    cc: recipients(fields.cc, base.cc),
    bcc: recipients(fields.bcc, base.bcc),
    subject: fields.subject,
    textBody: fields.bodyEdited ? fields.textBody : base.textBody,
    htmlBody: fields.bodyEdited ? fields.htmlBody : base.htmlBody,
    attachmentBlobIds: fields.attachments.map((item) => item.blobId),
  };
}

export const isEmpty = (fields: ComposerFields) =>
  !fields.to.trim() &&
  !fields.cc.trim() &&
  !fields.bcc.trim() &&
  !fields.subject.trim() &&
  !fields.textBody.trim() &&
  fields.attachments.length === 0;

type PersistenceOptions = {
  client: ContractRouterClient<typeof mailContract>;
  accountId: string;
  draftId: string | null;
  content: DraftContent;
  initial: ComposerFields;
  fields: ComposerFields;
  busy: boolean;
  discarded: boolean;
  onDraftId: ((id: string) => void) | undefined;
  setError: Dispatch<SetStateAction<string>>;
  setStatus: Dispatch<SetStateAction<string>>;
};

export function useDraftPersistence(options: PersistenceOptions) {
  const {
    client,
    accountId,
    content,
    fields,
    busy,
    discarded,
    setError,
    setStatus,
  } = options;
  const initialContent = toContent(content, options.initial);
  const saved = useRef({
    id: options.draftId,
    snapshot: JSON.stringify(initialContent),
    content: initialContent,
  });
  const listener = useRef(options.onDraftId);
  useEffect(() => {
    listener.current = options.onDraftId;
  });
  const queue = useRef<Promise<void>>(Promise.resolve());
  const persist = useCallback(
    (value: DraftContent, unresolved: RecipientField[] = []) => {
      const run = queue.current.then(async () => {
        // Resolve against the latest completed save, inside the queue: an
        // earlier pending save may have updated the recipients meanwhile.
        const draft = { ...value };
        for (const name of unresolved)
          draft[name] = saved.current.content[name];
        const snapshot = JSON.stringify(draft);
        if (saved.current.id && snapshot === saved.current.snapshot)
          return undefined;
        setStatus("Enregistrement…");
        const result = saved.current.id
          ? await client.updateDraft({
              accountId,
              draftId: saved.current.id,
              draft,
            })
          : await client.createDraft({ accountId, draft });
        saved.current = { id: result.id, snapshot, content: draft };
        listener.current?.(result.id);
        setStatus("Brouillon enregistré");
        setError((current) =>
          current.startsWith("Impossible d’enregistrer") ? "" : current,
        );
        return undefined;
      });
      queue.current = run.catch(() => undefined);
      return run;
    },
    [client, accountId, setError, setStatus],
  );
  useEffect(() => {
    if (busy || discarded) return undefined;
    const value = toContent(content, fields);
    if (JSON.stringify(value) === saved.current.snapshot) return undefined;
    if (!saved.current.id && isEmpty(fields)) return undefined;
    const timer = window.setTimeout(() => {
      persist(value, invalidRecipientFields(fields)).catch(() => {
        setStatus("");
        setError("Impossible d’enregistrer ce brouillon. Réessayez.");
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [fields, busy, discarded, content, persist, setError, setStatus]);
  const resetSaved = () => {
    saved.current = { ...saved.current, id: null, snapshot: "" };
  };
  return { saved, queue, persist, resetSaved };
}
