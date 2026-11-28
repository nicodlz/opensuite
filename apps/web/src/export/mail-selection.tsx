import * as React from "react";
import { useEffect, useState } from "react";
import type { Mailbox, Message, ThreadSummary } from "@opensuite/contracts";
import { accountId, useMailClient } from "../mail/client.ts";
import { Button } from "../ui/button.tsx";
import { Glyph } from "../ui/glyphs.tsx";

type Props = {
  busy: boolean;
  setBusy: (value: boolean) => void;
  setNotice: (value: string) => void;
  onExport: (format: "eml" | "mbox", ids: string[]) => void;
};
function useMailboxes(setNotice: Props["setNotice"]) {
  const mailClient = useMailClient();
  const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
  const [mailbox, setMailbox] = useState("");
  useEffect(() => {
    void mailClient
      .mailboxes({ accountId })
      .then((result) => {
        setMailboxes(result.mailboxes);
        setMailbox(result.mailboxes[0]?.id ?? "");
        return undefined;
      })
      .catch(() => setNotice("Impossible de charger les dossiers."));
  }, [setNotice, mailClient]);
  return { mailboxes, mailbox, setMailbox };
}
function useConversations(mailbox: string, setNotice: Props["setNotice"]) {
  const mailClient = useMailClient();
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  useEffect(() => {
    if (!mailbox) return () => undefined;
    let current = true;
    void mailClient
      .threads({ accountId, mailboxId: mailbox, limit: 100, sort: "newest" })
      .then((result) => {
        if (current) {
          setThreads(result.threads);
          setNextCursor(result.nextCursor);
        }
        return undefined;
      })
      .catch(() => {
        if (current) setNotice("Impossible de charger les messages.");
      });
    return () => {
      current = false;
    };
  }, [mailbox, setNotice, mailClient]);
  async function more() {
    if (!nextCursor) return;
    const result = await mailClient.threads({
      accountId,
      mailboxId: mailbox,
      limit: 100,
      sort: "newest",
      cursor: nextCursor,
    });
    setThreads(result.threads);
    setNextCursor(result.nextCursor);
  }
  return {
    threads,
    nextCursor,
    more,
    clear: () => {
      setThreads([]);
      setNextCursor(null);
    },
  };
}
function useMessages(props: Props) {
  const mailClient = useMailClient();
  const [messages, setMessages] = useState<Message[]>([]);
  const [selected, setSelected] = useState<{ id: string; label: string }[]>([]);
  async function open(threadId: string) {
    props.setBusy(true);
    try {
      setMessages((await mailClient.thread({ accountId, threadId })).messages);
    } catch {
      props.setNotice("Impossible de charger la conversation.");
    } finally {
      props.setBusy(false);
    }
  }
  const toggle = (id: string) => {
    const message = messages.find((item) => item.id === id);
    setSelected((previous) => {
      if (previous.some((item) => item.id === id))
        return previous.filter((item) => item.id !== id);
      if (!message || previous.length >= 100) return previous;
      return [...previous, { id, label: message.subject || "(Sans objet)" }];
    });
  };
  return {
    messages,
    selected: selected.map((item) => item.id),
    selectedItems: selected,
    open,
    toggle,
    clear: () => setMessages([]),
  };
}
function MessageOptions({
  messages,
  selected,
  toggle,
}: {
  messages: Message[];
  selected: string[];
  toggle: (id: string) => void;
}) {
  return (
    <fieldset className="export-messages">
      <legend>Messages de la conversation</legend>
      {messages.length === 0 && (
        <p className="settings-muted">
          Ouvrez une conversation pour choisir ses messages.
        </p>
      )}
      {messages.map((message) => (
        <label key={message.id} className="settings-check">
          <input
            type="checkbox"
            checked={selected.includes(message.id)}
            disabled={!selected.includes(message.id) && selected.length >= 100}
            onChange={() => toggle(message.id)}
          />{" "}
          <span>
            {message.subject || "(Sans objet)"}{" "}
            <small className="settings-muted">
              {new Date(message.sentAt).toLocaleString("fr-FR", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
function MailDownloadButtons({
  busy,
  selected,
  onExport,
}: {
  busy: boolean;
  selected: string[];
  onExport: Props["onExport"];
}) {
  return (
    <div className="settings-row export-buttons">
      <p className="settings-muted">
        {selected.length} message(s) sélectionné(s) sur 100 au maximum
      </p>
      <Button
        variant="secondary"
        disabled={busy || selected.length !== 1}
        onClick={() => onExport("eml", selected)}
      >
        Télécharger (.eml)
      </Button>
      <Button
        disabled={busy || selected.length < 1 || selected.length > 100}
        onClick={() => onExport("mbox", selected)}
      >
        Télécharger (.mbox)
      </Button>
    </div>
  );
}
function SelectedMessages({
  items,
  busy,
  toggle,
}: {
  items: { id: string; label: string }[];
  busy: boolean;
  toggle: (id: string) => void;
}) {
  return (
    <ul aria-label="Messages sélectionnés" className="export-chips">
      {items.map((item) => (
        <li key={item.id}>
          <span>{item.label}</span>
          <button
            type="button"
            className="mono-icon-button"
            disabled={busy}
            aria-label={`Retirer « ${item.label} » de l’exportation`}
            onClick={() => toggle(item.id)}
          >
            <Glyph name="close" size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}
function MailChoices({
  messages,
  busy,
  onExport,
}: {
  messages: ReturnType<typeof useMessages>;
  busy: boolean;
  onExport: Props["onExport"];
}) {
  return (
    <>
      <MessageOptions
        messages={messages.messages}
        selected={messages.selected}
        toggle={messages.toggle}
      />
      {messages.selectedItems.length > 0 && (
        <SelectedMessages
          items={messages.selectedItems}
          busy={busy}
          toggle={messages.toggle}
        />
      )}
      <MailDownloadButtons
        busy={busy}
        selected={messages.selected}
        onExport={onExport}
      />
    </>
  );
}
export function MailSelection(props: Props) {
  const folders = useMailboxes(props.setNotice);
  const conversations = useConversations(folders.mailbox, props.setNotice);
  const messages = useMessages(props);
  async function more() {
    props.setBusy(true);
    try {
      await conversations.more();
      messages.clear();
    } catch {
      props.setNotice("Impossible de charger d’autres conversations.");
    } finally {
      props.setBusy(false);
    }
  }
  return (
    <section
      className="settings-card export-mail"
      aria-labelledby="mail-export-heading"
    >
      <div className="export-card">
        <span className="export-icon">
          <Glyph name="mail" />
        </span>
        <div>
          <h2 id="mail-export-heading">E-mails</h2>
          <p className="settings-muted">
            Choisissez les messages à exporter : 100 messages et 20 Mo au
            maximum par exportation, 10 Mo par message. Un seul message
            s’exporte en .eml ; plusieurs, en .mbox.
          </p>
        </div>
      </div>
      <label className="field export-mailbox">
        <span className="field-label">Dossier</span>
        <select
          className="field-input"
          disabled={props.busy}
          value={folders.mailbox}
          onChange={(event) => {
            conversations.clear();
            messages.clear();
            folders.setMailbox(event.target.value);
          }}
        >
          {folders.mailboxes.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <div className="export-columns">
        <div>
          <h3>Conversations</h3>
          <ul className="export-threads">
            {conversations.threads.map((thread) => (
              <li key={thread.id}>
                <button
                  type="button"
                  disabled={props.busy}
                  onClick={() => void messages.open(thread.id)}
                >
                  {thread.subject || "(Sans objet)"}
                </button>
              </li>
            ))}
          </ul>
          {conversations.nextCursor && (
            <Button
              variant="ghost"
              size="small"
              disabled={props.busy}
              onClick={() => void more()}
            >
              Conversations suivantes
            </Button>
          )}
        </div>
        <div>
          <MailChoices
            messages={messages}
            busy={props.busy}
            onExport={props.onExport}
          />
        </div>
      </div>
    </section>
  );
}
