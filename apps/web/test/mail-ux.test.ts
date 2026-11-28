// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { Mailbox, Message, ThreadSummary } from "@opensuite/contracts";
import { sheetDismisses } from "../src/mail/bottom-sheet.tsx";
import { foldedRange, initialOpen } from "../src/mail/conversation.tsx";
import {
  listSubtitle,
  sharedLabels,
  toggleRange,
} from "../src/mail/list-summary.ts";
import { mailShortcuts } from "../src/mail/mail-shortcuts.ts";
import { junkAction, moveTargets, toggleLabel } from "../src/mail/menus.tsx";
import { filterCount, periodStart } from "../src/mail/mail-search.tsx";
import { avatarTone, participantNames, plural } from "../src/mail/model.ts";
import { defaultPrefs, parsePrefs } from "../src/mail/prefs.ts";
import { pullDistance, pullThreshold } from "../src/mail/pull-refresh.ts";
import {
  joinRecipients,
  splitRecipients,
} from "../src/mail/recipient-field.tsx";
import { mergeRecipients } from "../src/mail/recipients.ts";
import { armShare, swipeCommits } from "../src/mail/row-swipe.ts";
import { queueSend } from "../src/mail/undo-send.ts";
import { actionMessage } from "../src/mail/use-mail-actions.ts";
import { applyChange, localizeFolder } from "../src/mail/use-mail-data.ts";
import { shortcutName } from "../src/mail/use-mail-keys.ts";
import { esunoApp, isEsunoApp, nativeStartPath } from "../src/shell/native.ts";
import { releaseVelocity } from "../src/ui/gestures/drag.ts";
import {
  atRest,
  rubberBand,
  snappy,
  stepSpring,
} from "../src/ui/gestures/spring.ts";

const thread = (id: string, extra: Partial<ThreadSummary> = {}) =>
  ({
    id,
    subject: id,
    participants: [],
    preview: "",
    updatedAt: "2026-10-28T10:30:00.000Z",
    messageCount: 1,
    unread: false,
    starred: false,
    hasAttachment: false,
    mailboxIds: ["inbox"],
    labels: [],
    ...extra,
  }) satisfies ThreadSummary;
const box = (id: string, role: Mailbox["role"], extra: Partial<Mailbox> = {}) =>
  ({ id, name: id, role, total: 0, unread: 0, ...extra }) satisfies Mailbox;
const message = (id: string, unread = false) =>
  ({
    id,
    threadId: "t",
    mailboxIds: ["inbox"],
    from: { email: "a@example.test" },
    to: [],
    cc: [],
    bcc: [],
    subject: "s",
    sentAt: "2026-10-28T10:30:00.000Z",
    references: [],
    headers: [],
    htmlBody: "",
    textBody: "",
    attachments: [],
    unread,
    starred: false,
    labels: [],
  }) satisfies Message;

const flavor = (name: string) => esunoApp(`Mozilla/5.0 EsunoApp/${name}/1.0.0`);

describe("gesture physics", () => {
  it("settles a spring on its target without overshooting far", () => {
    let state = { position: 0, velocity: 0 };
    let peak = 0;
    for (let frame = 0; frame < 120 && !atRest(state, 100); frame++) {
      state = stepSpring(state, 100, snappy, 16);
      peak = Math.max(peak, state.position);
    }
    expect(atRest(state, 100)).toBe(true);
    expect(peak).toBeLessThan(105);
  });
  it("resists past the limit like an overscrolled list", () => {
    expect(rubberBand(50, 100)).toBe(50);
    expect(rubberBand(300, 100)).toBeLessThan(200);
    expect(rubberBand(-300, 100)).toBeGreaterThan(-200);
  });
  it("measures release velocity from recent samples", () => {
    expect(releaseVelocity([])).toBe(0);
    expect(
      releaseVelocity([
        { t: 0, v: 0 },
        { t: 200, v: 10 },
        { t: 250, v: 60 },
      ]),
    ).toBeCloseTo(1);
  });
  it("acts on a swipe that is long enough or flung", () => {
    expect(swipeCommits(armShare * 400, 0, 400)).toBe(true);
    expect(swipeCommits(80, 0, 400)).toBe(false);
    expect(swipeCommits(80, 0.9, 400)).toBe(true);
    expect(swipeCommits(80, -0.9, 400)).toBe(false);
    expect(swipeCommits(-200, 0, 400)).toBe(true);
  });
  it("dismisses sheets and refreshes past their thresholds", () => {
    expect(sheetDismisses(200, 0, 500)).toBe(true);
    expect(sheetDismisses(40, 0.8, 500)).toBe(true);
    expect(sheetDismisses(40, 0.1, 500)).toBe(false);
    expect(pullDistance(-20)).toBe(0);
    expect(pullDistance(400)).toBeGreaterThan(pullThreshold);
  });
});

describe("native shell", () => {
  it("recognises the Esuno app user agent", () => {
    const agent =
      "Mozilla/5.0 (Linux; Android 15) Chrome/131 EsunoApp/mail/1.4.0";
    expect(esunoApp(agent)).toEqual({ flavor: "mail", version: "1.4.0" });
    expect(isEsunoApp("Mozilla/5.0 Chrome/131")).toBe(false);
    expect(nativeStartPath(esunoApp(agent), "/", false)).toBe("/mail");
    expect(nativeStartPath(esunoApp(agent), "/calendar", false)).toBeNull();
    expect(nativeStartPath(esunoApp(agent), "/", true)).toBeNull();
    expect(nativeStartPath(null, "/", false)).toBeNull();
    expect(nativeStartPath(flavor("agenda"), "/", false)).toBe("/calendar");
    expect(nativeStartPath(flavor("drive"), "/", false)).toBe("/drive");
    expect(nativeStartPath(flavor("esuno"), "/", false)).toBe("/hub");
  });
});

describe("mail lists", () => {
  it("applies actions to the cached pages", () => {
    const pages = {
      pages: [
        {
          threads: [thread("a", { unread: true }), thread("b")],
          nextCursor: null,
        },
      ],
      pageParams: [undefined],
    };
    expect(
      applyChange(pages, ["a"], { type: "read", value: true })?.pages[0]
        ?.threads[0]?.unread,
    ).toBe(false);
    expect(
      applyChange(pages, ["a"], { type: "archive" })?.pages[0]?.threads.map(
        (item) => item.id,
      ),
    ).toEqual(["b"]);
    expect(applyChange(undefined, ["a"], { type: "trash" })).toBeUndefined();
  });
  it("ticks ranges and finds the labels every ticked row shares", () => {
    const list = ["a", "b", "c", "d"].map((id) =>
      thread(id, { labels: id === "d" ? [] : ["work"] }),
    );
    expect([...toggleRange(new Set(), list, "a", "c", true, true)]).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect([
      ...toggleRange(new Set(["a"]), list, null, "a", false, true),
    ]).toEqual([]);
    expect(sharedLabels(new Set(["a", "b"]), list)).toEqual(["work"]);
    expect(sharedLabels(new Set(["a", "d"]), list)).toEqual([]);
  });
  it("summarises the list in French", () => {
    const inbox = box("inbox", "inbox", { unread: 3, total: 9 });
    const base = {
      isDrafts: false,
      drafts: 0,
      searching: false,
      results: 9,
      more: false,
    };
    expect(listSubtitle({ ...base, folder: inbox })).toBe("3 non lues");
    expect(listSubtitle({ ...base, folder: { ...inbox, unread: 0 } })).toBe(
      "9 conversations",
    );
    expect(
      listSubtitle({
        ...base,
        searching: true,
        results: 1,
        more: true,
        folder: inbox,
      }),
    ).toBe("1 résultat et plus");
    expect(
      listSubtitle({ ...base, isDrafts: true, drafts: 1, folder: inbox }),
    ).toBe("1 brouillon");
    expect(plural(0, "conversation")).toBe("0 conversation");
  });
  it("names standard folders in French and keeps label names", () => {
    expect(localizeFolder(box("x", "junk")).name).toBe("Spam");
    expect(localizeFolder(box("Projets", "custom")).name).toBe("Projets");
  });
  it("describes finished actions", () => {
    expect(actionMessage({ type: "archive" }, 1)).toBe(
      "Conversation archivée.",
    );
    expect(actionMessage({ type: "trash" }, 2)).toBe(
      "2 conversations placées dans la corbeille.",
    );
    expect(actionMessage({ type: "read", value: false }, 1)).toBe(
      "Conversation marquée comme non lue.",
    );
  });
  it("names participants and shades avatars without colour", () => {
    expect(
      participantNames(
        [
          { name: "Maya Chen", email: "maya@example.test" },
          { email: "me@example.test" },
          { name: "Maya Chen", email: "maya@example.test" },
        ],
        "me@example.test",
      ),
    ).toBe("Maya, moi");
    expect(avatarTone("a@example.test")).toBe(avatarTone("A@example.test"));
    expect(avatarTone("x")).toBeLessThan(4);
  });
});

describe("menus and search", () => {
  const boxes = [
    box("in", "inbox"),
    box("junk", "junk"),
    box("d", "drafts"),
    box("w", "custom"),
  ];
  it("offers moves, spam and labels that make sense", () => {
    expect(moveTargets(boxes[0], boxes).map((item) => item.id)).toEqual([
      "junk",
    ]);
    expect(junkAction(boxes[0], boxes)?.label).toBe("Signaler comme spam");
    expect(junkAction(boxes[1], boxes)?.change).toEqual({
      type: "move",
      mailboxId: "in",
    });
    expect(junkAction(boxes[0], [boxes[0] ?? box("in", "inbox")])).toBeNull();
    expect(toggleLabel(["w"], "w")).toEqual([]);
    expect(toggleLabel([], "w")).toEqual(["w"]);
  });
  it("counts filters and computes periods", () => {
    expect(filterCount({ unread: true, from: "", to: undefined })).toBe(1);
    expect(periodStart(7, new Date("2026-11-28T15:00:00Z"))).toBe(
      "2026-11-21T00:00:00.000Z",
    );
  });
});

describe("conversation threading", () => {
  it("opens the last, unread and targeted messages", () => {
    const messages = [message("1"), message("2", true), message("3")];
    expect([...initialOpen(messages, null)]).toEqual(["2", "3"]);
    expect([...initialOpen(messages, "1")]).toEqual(["1", "2", "3"]);
  });
  it("folds closed messages in the middle of long conversations", () => {
    const messages = ["1", "2", "3", "4", "5", "6"].map((id) => message(id));
    expect(foldedRange(messages.slice(0, 4), new Set(["4"]))).toBeNull();
    expect(foldedRange(messages, new Set(["6"]))).toEqual({ start: 1, end: 4 });
    expect(foldedRange(messages, new Set(["3", "6"]))).toBeNull();
  });
});

describe("composer helpers", () => {
  it("splits recipients into chips and typed text", () => {
    expect(
      splitRecipients("a@example.test, Maya <m@example.test>, par"),
    ).toEqual({
      chips: ["a@example.test", "Maya <m@example.test>"],
      text: "par",
    });
    expect(joinRecipients(["a@example.test"], "")).toBe("a@example.test");
    expect(joinRecipients(["a@example.test"], "b")).toBe("a@example.test, b");
  });
  it("merges suggestions without duplicates or excluded addresses", () => {
    expect(
      mergeRecipients(
        "ma",
        [
          [{ name: "Maya", email: "maya@example.test" }],
          [
            { name: "", email: "MAYA@example.test" },
            { name: "Marc", email: "marc@example.test" },
            { name: "Zoé", email: "zoe@example.test" },
          ],
        ],
        ["marc@example.test"],
      ),
    ).toEqual([{ name: "Maya", email: "maya@example.test" }]);
  });
  it("recalls a queued send until its delay ends", () => {
    vi.useFakeTimers();
    const send = vi.fn<() => Promise<void>>(() => Promise.resolve());
    const first = queueSend("a", 5000, send);
    expect(first.cancel()).toBe(true);
    expect(first.cancel()).toBe(false);
    const second = queueSend("b", 5000, send);
    vi.advanceTimersByTime(5000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(second.cancel()).toBe(false);
    vi.useRealTimers();
  });
  it("keeps valid preferences and drops unknown ones", () => {
    expect(parsePrefs(null)).toEqual(defaultPrefs);
    expect(parsePrefs("not json")).toEqual(defaultPrefs);
    expect(
      parsePrefs(
        JSON.stringify({ swipeLeft: "read", undoSend: 7, listWidth: 9999 }),
      ),
    ).toEqual({ ...defaultPrefs, swipeLeft: "read", listWidth: 720 });
  });
});

describe("keyboard shortcuts", () => {
  it("names chords and maps them to Gmail actions", () => {
    expect(shortcutName(null, "j")).toBe("j");
    expect(shortcutName("g", "I")).toBe("g i");
    const selectFolder = vi.fn<(id: string) => void>();
    const setChecked = vi.fn<(ids: ReadonlySet<string>) => void>();
    const perform = vi.fn<(ids: string[], change: unknown) => void>();
    const list = [thread("a", { unread: true }), thread("b")];
    const keys = mailShortcuts({
      list,
      selected: "a",
      selectedThread: list[0],
      reading: false,
      checked: new Set(),
      targets: ["a"],
      boxes: [box("in", "inbox"), box("s", "sent"), box("j", "junk")],
      current: box("in", "inbox"),
      last: undefined,
      step: vi.fn<() => void>(),
      openThread: vi.fn<() => void>(),
      back: vi.fn<() => void>(),
      setChecked,
      toggleCheck: vi.fn<() => void>(),
      selectFolder,
      perform,
      request: vi.fn<() => void>(),
      reply: vi.fn<() => void>(),
      compose: vi.fn<() => void>(),
      undo: vi.fn<() => void>(),
      search: vi.fn<() => void>(),
      help: vi.fn<() => void>(),
    });
    keys["g t"]?.();
    expect(selectFolder).toHaveBeenCalledWith("s");
    keys["* u"]?.();
    expect(setChecked).toHaveBeenCalledWith(new Set(["a"]));
    keys["!"]?.();
    expect(perform).toHaveBeenCalledWith(["a"], {
      type: "move",
      mailboxId: "j",
    });
  });
});
