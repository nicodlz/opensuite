import type {
  MailAction,
  Mailbox,
  Message,
  ThreadSummary,
} from "@opensuite/contracts";
import { junkAction } from "./menus.tsx";

type Context = {
  list: ThreadSummary[];
  selected: string | null;
  selectedThread: ThreadSummary | undefined;
  reading: boolean;
  checked: ReadonlySet<string>;
  /** The ticked conversations, else the selected one. */
  targets: string[];
  boxes: Mailbox[];
  current: Mailbox | undefined;
  /** The last message of the open conversation. */
  last: Message | undefined;
  step: (direction: "next" | "previous") => void;
  openThread: (id: string) => void;
  back: () => void;
  setChecked: (ids: ReadonlySet<string>) => void;
  toggleCheck: (id: string, value: boolean, range: boolean) => void;
  selectFolder: (id: string) => void;
  perform: (ids: string[], change: MailAction) => void;
  request: (ids: string[], change: MailAction) => void;
  reply: (message: Message, mode: "reply" | "all" | "forward") => void;
  compose: () => void;
  undo: () => void;
  search: () => void;
  help: () => void;
};

/** Gmail's shortcuts, by the names `useMailKeys` gives key presses. */
export function mailShortcuts(c: Context): Record<string, () => void> {
  const go = (role: Mailbox["role"]) => () => {
    const box = c.boxes.find((item) => item.role === role);
    if (box) c.selectFolder(box.id);
  };
  const tick = (match: (thread: ThreadSummary) => boolean) => () =>
    c.setChecked(new Set(c.list.filter(match).map((thread) => thread.id)));
  const replyWith = (mode: "reply" | "all" | "forward") => () => {
    if (c.last && c.reading) c.reply(c.last, mode);
  };
  const junk = junkAction(c.current, c.boxes);
  return {
    j: () => c.step("next"),
    k: () => c.step("previous"),
    Enter: () => {
      if (c.selected && !c.reading) c.openThread(c.selected);
    },
    o: () => {
      if (c.selected) c.openThread(c.selected);
    },
    u: c.back,
    Escape: () => {
      if (c.checked.size) c.setChecked(new Set());
      else c.back();
    },
    x: () => {
      if (c.selected)
        c.toggleCheck(c.selected, !c.checked.has(c.selected), false);
    },
    e: () => {
      if (c.current?.role !== "archive")
        c.perform(c.targets, { type: "archive" });
    },
    "#": () =>
      c.request(c.targets, {
        type: c.current?.role === "trash" ? "delete" : "trash",
      }),
    "!": () => {
      if (junk) c.perform(c.targets, junk.change);
    },
    s: () => {
      const thread = c.selectedThread;
      if (thread)
        c.perform([thread.id], { type: "star", value: !thread.starred });
    },
    U: () => c.perform(c.targets, { type: "read", value: false }),
    I: () => c.perform(c.targets, { type: "read", value: true }),
    r: replyWith("reply"),
    a: replyWith("all"),
    f: replyWith("forward"),
    c: c.compose,
    z: c.undo,
    "/": c.search,
    "?": c.help,
    "g i": go("inbox"),
    "g d": go("drafts"),
    "g t": go("sent"),
    "g a": go("archive"),
    "* a": tick(() => true),
    "* n": tick(() => false),
    "* r": tick((thread) => !thread.unread),
    "* u": tick((thread) => thread.unread),
  };
}
