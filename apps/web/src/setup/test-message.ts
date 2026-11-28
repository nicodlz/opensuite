import { useMutation } from "@tanstack/react-query";
import type { Dispatch, SetStateAction } from "react";
import { accountId, useMailClient } from "../mail/client.ts";

export function useTestMessage(
  setSent: Dispatch<SetStateAction<boolean>>,
  setMessage: Dispatch<SetStateAction<string>>,
) {
  const mailClient = useMailClient();
  return useMutation({
    mutationFn: async (recipient: string) => {
      const draft = await mailClient.createDraft({
        accountId,
        draft: {
          to: [{ email: recipient }],
          cc: [],
          bcc: [],
          subject: "Test d’envoi Esuno",
          textBody:
            "Ceci est un message de test envoyé depuis la configuration d’Esuno.",
          htmlBody:
            "<p>Ceci est un message de test envoyé depuis la configuration d’Esuno.</p>",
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
}
