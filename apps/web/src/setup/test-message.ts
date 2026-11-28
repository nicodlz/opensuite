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
          subject: "Esuno outbound test",
          textBody: "This is a test message from Esuno setup.",
          htmlBody: "<p>This is a test message from Esuno setup.</p>",
          attachmentBlobIds: [],
          references: [],
        },
      });
      await mailClient.send({ accountId, draftId: draft.id });
    },
    onSuccess: () => {
      setSent(true);
      setMessage(
        "Test message submitted to the mail queue. Confirm delivery separately.",
      );
    },
    onError: () =>
      setMessage(
        "Test submission failed or its result is unknown. Check your drafts and queue before retrying.",
      ),
  });
}
