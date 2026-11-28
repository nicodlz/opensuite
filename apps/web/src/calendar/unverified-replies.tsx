import * as React from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { invitationsClient } from "../mail/client.ts";
import { Button } from "../ui/button.tsx";
import { Sheet } from "./sheet.tsx";
import { accountId } from "./client.ts";
import { organizerKey } from "./organizer.ts";
import {
  occurrenceLabel,
  partstatLabel,
  replyResults,
  type CheckedReply,
} from "./organizer-model.ts";

const repliesKey = [...organizerKey, "unverified"];

function ReplyText({ reply }: { reply: CheckedReply }) {
  const answer = reply.event.attendees[0]?.partstat ?? "";
  const occurrence = occurrenceLabel(reply.occurrence);
  return (
    <>
      <strong>{reply.from.join(", ") || "Expéditeur inconnu"}</strong> a répondu
      « {partstatLabel(answer)} » à « {reply.event.title || "(Sans titre)"} »
      {occurrence && ` pour le ${occurrence}`}. {replyResults[reply.result]}
      {reply.verificationPending &&
        " La vérification n’a pas pu aboutir ; Esuno réessaiera plus tard."}
    </>
  );
}

/** Each answer is checked again by the service, which counts it if it can. */
function ReplyList({ ids }: { ids: string[] }) {
  const replies = useQueries({
    queries: ids.map((messageId) => ({
      queryKey: [...repliesKey, messageId],
      queryFn: () => invitationsClient.processReply({ accountId, messageId }),
      staleTime: Infinity,
      retry: false,
    })),
  });
  return (
    <ul className="cal-replies">
      {replies.map((reply, index) => (
        <li key={ids[index]}>
          {reply.data ? (
            <ReplyText reply={reply.data} />
          ) : reply.isError ? (
            "Impossible de vérifier cette réponse. Utilisez « Vérifier à nouveau » pour réessayer."
          ) : (
            "Vérification…"
          )}
        </li>
      ))}
    </ul>
  );
}

/** Guest answers whose sender could not be verified; they are not counted. */
export function UnverifiedReplies() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const list = useQuery({
    queryKey: repliesKey,
    queryFn: () => invitationsClient.unverifiedReplies({ accountId }),
    refetchInterval: 60_000,
    retry: false,
  });
  // A failed check is not "no unverified answers": say so and offer Retry.
  if (list.isError)
    return (
      <div className="cal-banner" role="alert">
        <span>
          {
            "Agenda n’a pas pu rechercher les réponses d’invités non vérifiées. Réessayez dans un instant."
          }
        </span>
        <Button
          variant="secondary"
          size="small"
          disabled={list.isFetching}
          onClick={() => void list.refetch()}
        >
          Réessayer
        </Button>
      </div>
    );
  const ids = list.data?.messageIds ?? [];
  if (ids.length === 0) return null;
  const more = list.data?.nextCursor ? " ou plus" : "";
  const count =
    ids.length === 1
      ? "1 réponse d’invité n’a pas pu être vérifiée et n’est pas comptée."
      : `${String(ids.length)}${more} réponses d’invités n’ont pas pu être vérifiées et ne sont pas comptées.`;
  return (
    <div className="cal-banner cal-banner-info">
      <span>{count}</span>
      <Button variant="secondary" size="small" onClick={() => setOpen(true)}>
        Consulter
      </Button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Réponses d’invités non vérifiées"
        description="Esuno n’a pas pu confirmer qui a envoyé ces réponses : les listes d’invités ne les comptent donc pas. Ne vous y fiez pas."
      >
        <>
          {open && <ReplyList ids={ids} />}
          <div className="dialog-actions cal-dialog-actions">
            <Button
              variant="ghost"
              onClick={() =>
                void queryClient.invalidateQueries({ queryKey: organizerKey })
              }
            >
              Vérifier à nouveau
            </Button>
            <Button onClick={() => setOpen(false)}>Fermer</Button>
          </div>
        </>
      </Sheet>
    </div>
  );
}
