import type { Mailbox } from "@opensuite/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { accountId, mailKey, useMailClient } from "./client.ts";

const mailboxesKey = [...mailKey, "mailboxes"] as const;

/** What a failed creation tells the user; the folder may exist anyway. */
function failure(error: Error) {
  const code = "code" in error ? error.code : undefined;
  return code === "VALIDATION"
    ? "Ce nom n’est pas valide ou est déjà utilisé. Essayez un autre nom."
    : code === "FORBIDDEN"
      ? "Vous n’avez pas l’autorisation de créer ce dossier."
      : "Impossible de confirmer la création du dossier. Vérifiez la liste des dossiers avant de réessayer.";
}

/** The "New folder" dialog state and its creation request. */
export function useCreateFolder(onCreated?: (id: string) => void) {
  const queryClient = useQueryClient();
  const mailClient = useMailClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: (name: string) => mailClient.createMailbox({ accountId, name }),
    retry: false,
    onSuccess: ({ id }, name) => {
      queryClient.setQueryData<{ mailboxes: Mailbox[] }>(
        mailboxesKey,
        (previous) => ({
          mailboxes: [
            ...(previous?.mailboxes ?? []).filter((box) => box.id !== id),
            { id, name, role: "custom", total: 0, unread: 0 },
          ],
        }),
      );
      setError(null);
      setOpen(false);
      onCreated?.(id);
      void queryClient.invalidateQueries({ queryKey: mailboxesKey });
    },
    onError: (cause) => {
      setError(failure(cause));
      void queryClient.invalidateQueries({ queryKey: mailboxesKey });
    },
  });
  return {
    open,
    error,
    pending: create.isPending,
    start: () => {
      setError(null);
      setOpen(true);
    },
    close: () => setOpen(false),
    submit: (name: string) => {
      setError(null);
      create.mutate(name);
    },
  };
}
