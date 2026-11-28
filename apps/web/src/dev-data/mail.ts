import {
  mailContract,
  type Draft,
  type Message,
  type ThreadSummary,
} from "@opensuite/contracts";
import { ORPCError } from "@orpc/client";
import { createRouterClient, implement } from "@orpc/server";
import {
  base64,
  syntheticInvitations,
  type InvitationFixture,
} from "./invitations.ts";

// Synthetic mailbox data lives only in the development bundle.
const fixtureMarker = "OPENMAIL_SYNTHETIC_FIXTURE_ONLY";
const account = { name: "You", email: "you@example.test" };
const invitations = syntheticInvitations(account);
const initial: Message[] = [
  {
    id: "m1",
    threadId: "t1",
    mailboxIds: ["inbox", "work"],
    from: { name: "Maya Chen", email: "maya@example.test" },
    to: [account],
    cc: [],
    bcc: [],
    subject: "A little update for Friday",
    sentAt: "2026-10-28T10:30:00.000Z",
    messageId: "<m1@example.test>",
    references: [],
    headers: [{ name: "X-Original-To", value: "friday@example.test" }],
    htmlBody:
      '<p>Hi there,</p><p>Here’s the latest update. I thought you might like a look before Friday.</p><p>Let me know what you think!</p><p>Maya</p><img src="https://images.example.test/update.png" alt="Project update"><img src="cid:photo@example.test" alt="Inline photo">',
    textBody: "Hi there, Here’s the latest update. Let me know what you think!",
    attachments: [
      {
        id: "inline",
        blobId: "inline",
        cid: "photo@example.test",
        name: "photo.png",
        type: "image/png",
        size: 68,
      },
    ],
    unread: true,
    starred: false,
    labels: ["work"],
  },
  {
    id: "m2",
    threadId: "t2",
    mailboxIds: ["inbox"],
    from: { name: "Alex Rivera", email: "alex@example.test" },
    replyTo: [{ email: "replies@example.test" }],
    to: [account],
    cc: [],
    bcc: [],
    subject: "Weekend plans",
    sentAt: "2026-10-27T15:00:00.000Z",
    messageId: "<m2@example.test>",
    references: [],
    headers: [],
    htmlBody: "<p>Are you free to catch up this weekend?</p>",
    textBody: "",
    attachments: [],
    unread: false,
    starred: true,
    labels: [],
  },
  {
    id: "m3",
    threadId: "t3",
    mailboxIds: ["inbox"],
    from: { name: "Studio Notes", email: "notes@example.test" },
    to: [account],
    cc: [],
    bcc: [],
    subject: "Ideas worth keeping",
    sentAt: "2026-10-25T08:00:00.000Z",
    references: [],
    headers: [],
    htmlBody: "",
    textBody: "Plain text with <b>literal markup</b>\nand a second line.",
    attachments: [],
    unread: false,
    starred: false,
    labels: [],
  },
];
/** A Google Calendar style message carrying an invitation fixture. */
const invitationMessage = (fixture: InvitationFixture): Message => ({
  id: fixture.id,
  threadId: `${fixture.id}-thread`,
  mailboxIds: ["inbox"],
  from: fixture.from,
  to: [account],
  cc: [],
  bcc: [],
  subject: fixture.subject,
  sentAt: fixture.sentAt,
  messageId: `<${fixture.id}@calendar.example.test>`,
  references: [],
  headers: [],
  htmlBody: `<p>${fixture.intro}</p><p><a href="https://meet.google.com/abc-defg-hij">Join with Google Meet</a></p>`,
  textBody: fixture.intro,
  attachments: [
    {
      id: `${fixture.id}-ics`,
      blobId: `${fixture.id}-ics`,
      name: "invite.ics",
      type: "text/calendar",
      size: new TextEncoder().encode(fixture.calendar).length,
    },
  ],
  unread: true,
  starred: false,
  labels: [],
});
/**
 * With `sessionStorage["mail-fixture-many"] = "1"`, a busy synthetic inbox:
 * long lists, conversations of several messages and older mail.
 */
function manyMessages(): Message[] {
  if (sessionStorage.getItem("mail-fixture-many") !== "1") return [];
  const people = [
    { name: "Camille Durand", email: "camille@example.test" },
    { name: "Équipe Produit", email: "produit@example.test" },
    { name: "Hugo Martin", email: "hugo@example.test" },
    { name: "Léa Bernard", email: "lea@example.test" },
    { name: "Facturation", email: "factures@example.test" },
  ];
  const topics = [
    [
      "Point d’équipe de lundi",
      "Voici l’ordre du jour : bilan du sprint, priorités et questions ouvertes.",
    ],
    [
      "Devis rénovation cuisine",
      "Je vous envoie la version corrigée du devis avec les options demandées.",
    ],
    [
      "Votre facture de novembre",
      "Votre facture est disponible. Le prélèvement aura lieu le 5 décembre.",
    ],
    [
      "Photos du week-end",
      "Les photos sont prêtes ! Dites-moi lesquelles vous voulez imprimer.",
    ],
    [
      "Relecture de la présentation",
      "J’ai laissé quelques commentaires sur les diapositives 4 à 9.",
    ],
  ] as const;
  return Array.from({ length: 140 }, (_, index) => {
    const person = people[index % people.length] ?? account;
    const [subject, text] = topics[index % topics.length] ?? ["", ""];
    const thread = `bulk-${String(Math.floor(index / 2))}`;
    return {
      id: `bulk-${String(index)}`,
      threadId: thread,
      mailboxIds: ["inbox"],
      from: person,
      to: [account],
      cc: [],
      bcc: [],
      subject: `${subject} (${String(Math.floor(index / 2) + 1)})`,
      sentAt: new Date(
        Date.UTC(2026, 9, 24, 12) - index * 3_600_000 * 5,
      ).toISOString(),
      references: [],
      headers: [],
      htmlBody: "",
      textBody: text,
      attachments: [],
      unread: index % 7 === 0,
      starred: index % 11 === 0,
      labels: [],
    };
  });
}
const messages = structuredClone([
  ...initial,
  ...invitations.fixtures.map(invitationMessage),
  ...manyMessages(),
]);
let drafts: Draft[] = [];
const blobs = new Map<string, { name: string; type: string; base64: string }>([
  [
    "inline",
    {
      name: "photo.png",
      type: "image/png",
      base64:
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=",
    },
  ],
  ...invitations.fixtures.map(
    (fixture) =>
      [
        `${fixture.id}-ics`,
        {
          name: "invite.ics",
          type: "text/calendar",
          base64: base64(fixture.calendar),
        },
      ] as const,
  ),
]);
const folders = [
  { id: "junk", name: "Junk Mail", role: "junk" },
  { id: "work", name: "Work", role: "custom" },
  { id: "trash", name: "Trash", role: "trash" },
  { id: "sent", name: "Sent", role: "sent" },
  { id: "archive", name: "Archive", role: "archive" },
  { id: "inbox", name: "Inbox", role: "inbox" },
  { id: "drafts", name: "Drafts", role: "drafts" },
] satisfies {
  id: string;
  name: string;
  role: "inbox" | "drafts" | "sent" | "archive" | "junk" | "trash" | "custom";
}[];
const api = implement(mailContract);
function summaries(): ThreadSummary[] {
  return Array.from(new Set(messages.map((message) => message.threadId))).map(
    (id) => {
      const group = messages.filter((message) => message.threadId === id);
      const last = group.at(-1);
      if (!last) throw new Error("Empty thread");
      return {
        id,
        subject: last.subject,
        participants: group.map((message) => message.from),
        preview: last.textBody,
        updatedAt: last.sentAt,
        messageCount: group.length,
        unread: group.some((message) => message.unread),
        starred: group.some((message) => message.starred),
        hasAttachment: group.some((message) => message.attachments.length > 0),
        mailboxIds: [
          ...new Set(group.flatMap((message) => message.mailboxIds)),
        ],
        labels: [...new Set(group.flatMap((message) => message.labels))],
      };
    },
  );
}
const router = api.router({
  identity: api.identity.handler(() => ({ address: account })),
  mailboxes: api.mailboxes.handler(() => ({
    mailboxes: folders.map((folder) => {
      const group = summaries().filter((thread) =>
        thread.mailboxIds.includes(folder.id),
      );
      return Object.assign({}, folder, {
        total: folder.id === "drafts" ? drafts.length : group.length,
        unread: group.filter((thread) => thread.unread).length,
      });
    }),
  })),
  createMailbox: api.createMailbox.handler(({ input, errors }) => {
    if (folders.some((folder) => folder.name === input.name))
      throw errors.VALIDATION();
    const id = crypto.randomUUID();
    folders.push({ id, name: input.name, role: "custom" });
    return { id };
  }),
  threads: api.threads.handler(({ input, errors }) => {
    if (sessionStorage.getItem("mail-fixture-unauthorized") === "1")
      throw new ORPCError("UNAUTHORIZED", { status: 401 });
    if (sessionStorage.getItem("mail-fixture-fail-list") === "1")
      throw errors.UPSTREAM_UNAVAILABLE();
    const search = input.search;
    const filtered = summaries()
      .filter((thread) => {
        const group = messages.filter(
          (message) => message.threadId === thread.id,
        );
        const query = search?.query?.toLowerCase();
        return (
          thread.mailboxIds.includes(input.mailboxId) &&
          (!query ||
            group.some((message) =>
              `${message.subject} ${message.textBody} ${message.from.email} ${message.from.name ?? ""}`
                .toLowerCase()
                .includes(query),
            )) &&
          (!search?.from ||
            group.some((message) =>
              message.from.email
                .toLowerCase()
                .includes(search.from?.toLowerCase() ?? ""),
            )) &&
          (!search?.to ||
            group.some((message) =>
              message.to.some((address) =>
                address.email
                  .toLowerCase()
                  .includes(search.to?.toLowerCase() ?? ""),
              ),
            )) &&
          (search?.hasAttachment === undefined ||
            thread.hasAttachment === search.hasAttachment) &&
          (search?.unread === undefined || thread.unread === search.unread) &&
          (!search?.after || thread.updatedAt >= search.after) &&
          (!search?.before || thread.updatedAt <= search.before)
        );
      })
      .toSorted((a, b) =>
        input.sort === "newest"
          ? b.updatedAt.localeCompare(a.updatedAt)
          : a.updatedAt.localeCompare(b.updatedAt),
      );
    const offset = Number(input.cursor ?? 0);
    const page = filtered.slice(offset, offset + input.limit);
    return {
      threads: page,
      nextCursor:
        offset + input.limit < filtered.length
          ? String(offset + input.limit)
          : null,
    };
  }),
  thread: api.thread.handler(({ input, errors }) => {
    const group = messages.filter(
      (message) => message.threadId === input.threadId,
    );
    if (!group.length) throw errors.NOT_FOUND();
    return { id: input.threadId, messages: group };
  }),
  action: api.action.handler(({ input, errors }) => {
    if (sessionStorage.getItem("mail-fixture-fail-action") === "1")
      throw errors.UPSTREAM_UNAVAILABLE();
    const group = messages.filter(
      (message) =>
        message.threadId === input.threadId &&
        (!input.messageIds || input.messageIds.includes(message.id)),
    );
    if (!group.length) throw errors.NOT_FOUND();
    if (input.action.type === "move") {
      const { mailboxId, fromMailboxId } = input.action;
      if (
        !folders.some((folder) => folder.id === mailboxId) ||
        (fromMailboxId &&
          !folders.some((folder) => folder.id === fromMailboxId))
      )
        throw errors.NOT_FOUND();
      if (mailboxId === fromMailboxId) throw errors.VALIDATION();
      if (
        fromMailboxId &&
        !group.some((message) => message.mailboxIds.includes(fromMailboxId))
      )
        throw errors.CONFLICT();
    }
    if (input.action.type === "delete") {
      const ids = new Set(group.map((message) => message.id));
      const remaining = messages.filter((message) => !ids.has(message.id));
      messages.splice(0, messages.length, ...remaining);
      return { success: true };
    }
    for (const message of group) {
      const action = input.action;
      switch (action.type) {
        case "read":
          message.unread = !action.value;
          break;
        case "star":
          message.starred = action.value;
          break;
        case "move":
          if (
            action.fromMailboxId &&
            !message.mailboxIds.includes(action.fromMailboxId)
          )
            break;
          message.mailboxIds = [
            ...new Set([
              ...message.mailboxIds.filter((id) =>
                action.fromMailboxId
                  ? id !== action.fromMailboxId
                  : folders.some(
                      (folder) => folder.id === id && folder.role === "custom",
                    ),
              ),
              action.mailboxId,
            ]),
          ];
          message.labels = message.mailboxIds.filter((id) =>
            folders.some(
              (folder) => folder.id === id && folder.role === "custom",
            ),
          );
          break;
        case "archive":
          message.mailboxIds = [...message.labels, "archive"];
          break;
        case "trash":
          message.mailboxIds = [...message.labels, "trash"];
          break;
        case "labels":
          message.labels = action.labels;
          message.mailboxIds = [
            ...message.mailboxIds.filter(
              (id) =>
                !folders.some(
                  (folder) => folder.id === id && folder.role === "custom",
                ),
            ),
            ...action.labels,
          ];
          break;
      }
    }
    return { success: true };
  }),
  drafts: api.drafts.handler(() => ({ drafts })),
  createDraft: api.createDraft.handler(({ input }) => {
    const draft = { ...input.draft, id: crypto.randomUUID() };
    drafts.push(draft);
    return draft;
  }),
  updateDraft: api.updateDraft.handler(({ input, errors }) => {
    const index = drafts.findIndex((draft) => draft.id === input.draftId);
    if (index < 0) throw errors.NOT_FOUND();
    const draft = { ...input.draft, id: input.draftId };
    drafts[index] = draft;
    return draft;
  }),
  deleteDraft: api.deleteDraft.handler(({ input, errors }) => {
    if (!drafts.some((draft) => draft.id === input.draftId))
      throw errors.NOT_FOUND();
    drafts = drafts.filter((draft) => draft.id !== input.draftId);
    return { success: true };
  }),
  send: api.send.handler(({ input, errors }) => {
    const draft = drafts.find((item) => item.id === input.draftId);
    if (!draft) throw errors.NOT_FOUND();
    if (!draft.to.length) throw errors.VALIDATION();
    const id = crypto.randomUUID();
    const threadId = draft.threadId ?? crypto.randomUUID();
    messages.push({
      id,
      threadId,
      mailboxIds: ["sent"],
      from: account,
      to: draft.to,
      cc: draft.cc,
      bcc: draft.bcc,
      subject: draft.subject,
      sentAt: new Date().toISOString(),
      messageId: `<${id}@example.test>`,
      references: draft.references,
      headers: [],
      htmlBody: draft.htmlBody,
      textBody: draft.textBody,
      attachments: draft.attachmentBlobIds.map((blobId) => {
        const blob = blobs.get(blobId);
        return {
          id: blobId,
          blobId,
          name: blob?.name ?? "attachment",
          type: blob?.type ?? "application/octet-stream",
          size: blob ? atob(blob.base64).length : 0,
        };
      }),
      unread: false,
      starred: false,
      labels: [],
      ...(draft.inReplyTo ? { inReplyTo: draft.inReplyTo } : {}),
    });
    drafts = drafts.filter((item) => item.id !== draft.id);
    return { messageId: id, threadId };
  }),
  upload: api.upload.handler(({ input }) => {
    const blobId = crypto.randomUUID();
    blobs.set(blobId, {
      name: input.name,
      type: input.type,
      base64: input.base64,
    });
    return {
      id: blobId,
      blobId,
      name: input.name,
      type: input.type,
      size: atob(input.base64).length,
    };
  }),
  download: api.download.handler(({ input, errors }) => {
    const blob = blobs.get(input.blobId);
    if (!blob) throw errors.NOT_FOUND();
    return {
      url: URL.createObjectURL(
        new Blob(
          [Uint8Array.from(atob(blob.base64), (char) => char.charCodeAt(0))],
          { type: "application/octet-stream" },
        ),
      ),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
  }),
});
// Replies to invitations go out through the same synthetic mailbox.
export const fakeMailClient = createRouterClient({
  ...router,
  invitations: invitations.router(createRouterClient(router)),
});
export { fixtureMarker };
