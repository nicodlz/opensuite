import * as React from "react";
import type { MailAction, Mailbox, Message } from "@opensuite/contracts";
import type { RefObject } from "react";
import type { Alias } from "../aliases/client.ts";
import { Button } from "../ui/button.tsx";
import { Conversation } from "./conversation.tsx";
import { plural } from "./model.ts";
import { ReadingPane } from "./reading-pane.tsx";
import { useReaderGestures } from "./reader-gestures.ts";

type Step = (direction: "next" | "previous") => void;

/**
 * The reading pane: the open conversation with its toolbar, or a resting
 * message. Where it covers the list, touch gestures go Back from the left
 * edge and page through conversations elsewhere.
 */
export function MailReader({
  paneRef,
  panesRef,
  singlePane,
  reading,
  selected,
  folder,
  mailboxes,
  labels,
  starred,
  position,
  detail,
  focusMessageId,
  aliasesByMessage,
  checkedCount,
  onBack,
  onAction,
  onStep,
  onReply,
  ownEmail,
}: {
  ownEmail: string;
  paneRef: RefObject<HTMLElement | null>;
  panesRef: RefObject<HTMLElement | null>;
  singlePane: boolean;
  reading: boolean;
  selected: string | null;
  folder: Mailbox | undefined;
  mailboxes: Mailbox[];
  labels: string[];
  starred: boolean;
  position: { index: number; total: number };
  detail: {
    isPending: boolean;
    isError: boolean;
    data: { messages: Message[] } | undefined;
    refetch: () => Promise<unknown>;
  };
  focusMessageId: string | null;
  aliasesByMessage: Record<string, Alias[]>;
  checkedCount: number;
  onBack: () => void;
  onAction: (change: MailAction) => void;
  onStep: Step;
  onReply: (message: Message, mode: "reply" | "all" | "forward") => void;
}) {
  useReaderGestures(paneRef, panesRef, {
    enabled: singlePane && reading,
    canStep: (direction) =>
      direction === "next"
        ? position.index >= 0 && position.index < position.total - 1
        : position.index > 0,
    onBack,
    onStep,
  });
  return (
    <section
      ref={paneRef}
      className="reading-pane"
      aria-label="Volet de lecture"
      data-edge-back={singlePane && reading ? "" : undefined}
    >
      {reading && selected ? (
        <ReadingPane
          folder={folder}
          mailboxes={mailboxes}
          labels={labels}
          starred={starred}
          position={position}
          onBack={onBack}
          onAction={onAction}
          onStep={onStep}
        >
          {detail.isPending ? (
            <div
              className="reading-loading"
              aria-label="Chargement de la conversation"
            >
              <span />
              <span />
              <span />
            </div>
          ) : detail.isError || !detail.data ? (
            <div className="mail-empty" role="alert">
              <strong>Impossible d’afficher cette conversation</strong>
              <p>Vérifiez votre connexion, puis réessayez.</p>
              <Button
                variant="secondary"
                onClick={() => {
                  void detail.refetch();
                }}
              >
                Réessayer
              </Button>
            </div>
          ) : (
            <Conversation
              key={selected}
              messages={detail.data.messages}
              focusMessageId={focusMessageId}
              aliasesByMessage={aliasesByMessage}
              folder={folder}
              mailboxes={mailboxes}
              labels={labels}
              onReply={onReply}
              ownEmail={ownEmail}
            />
          )}
        </ReadingPane>
      ) : (
        <div className="reading-empty">
          <span className="reading-illustration" aria-hidden="true">
            <img className="product-mark" src="/mail-mark.svg" alt="" />
          </span>
          <h2>
            {checkedCount
              ? `${plural(checkedCount, "conversation")} ${checkedCount > 1 ? "sélectionnées" : "sélectionnée"}`
              : "Aucune conversation ouverte"}
          </h2>
          <p>
            {checkedCount
              ? "Utilisez les actions au-dessus de la liste."
              : "Choisissez une conversation pour la lire ici."}
          </p>
          <p className="reading-hint">
            Appuyez sur <kbd>?</kbd> pour voir les raccourcis clavier
          </p>
        </div>
      )}
    </section>
  );
}
