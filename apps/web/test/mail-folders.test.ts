// @vitest-environment jsdom
import * as React from "react";
import type { MailAction } from "@opensuite/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { fakeMailClient } from "../src/dev-data/mail.ts";
import { NewFolderDialog } from "../src/mail/mail-dialogs.tsx";
import { MoveMenu } from "../src/mail/reading-toolbar.tsx";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

describe("mail folders in the interface", () => {
  it("creates a folder and moves a conversation while preserving another folder", async () => {
    const { id } = await fakeMailClient.createMailbox({
      accountId: "default",
      name: "Projects",
    });
    await fakeMailClient.action({
      accountId: "default",
      threadId: "t1",
      action: { type: "move", mailboxId: id, fromMailboxId: "inbox" },
    });
    const { messages } = await fakeMailClient.thread({
      accountId: "default",
      threadId: "t1",
    });
    expect(messages[0]?.mailboxIds).toEqual(
      expect.arrayContaining([id, "work"]),
    );
    expect(messages[0]?.mailboxIds).not.toContain("inbox");
    const page = await fakeMailClient.threads({
      accountId: "default",
      mailboxId: id,
      limit: 30,
      sort: "newest",
    });
    expect(page.threads.map((thread) => thread.id)).toContain("t1");
    await fakeMailClient.action({
      accountId: "default",
      threadId: "t1",
      action: { type: "move", mailboxId: "inbox", fromMailboxId: id },
    });
    const restored = await fakeMailClient.thread({
      accountId: "default",
      threadId: "t1",
    });
    expect(restored.messages[0]?.mailboxIds).toEqual(
      expect.arrayContaining(["inbox", "work"]),
    );
    expect(restored.messages[0]?.mailboxIds).not.toContain(id);
  });

  it("presents a labelled dialog and submits a trimmed name", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const create = vi.fn<(name: string) => void>();
    act(() =>
      root.render(
        React.createElement(NewFolderDialog, {
          open: true,
          pending: false,
          error: null,
          onClose: vi.fn<() => void>(),
          onCreate: create,
        }),
      ),
    );
    const input = document.querySelector<HTMLInputElement>("input");
    expect(input).not.toBeNull();
    // Use the native setter to simulate user input instead of changing React's value tracker.
    // oxlint-disable-next-line typescript/unbound-method
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    act(() => {
      setter?.call(input, "  Receipts  ");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = document.querySelector("form");
    act(() => {
      form?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    expect(create).toHaveBeenCalledWith("Receipts");
    act(() => root.unmount());
    container.remove();
  });

  it("offers a custom folder as a move destination", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const onAction = vi.fn<(change: MailAction) => void>();
    const inbox = {
      id: "inbox",
      name: "Inbox",
      role: "inbox" as const,
      total: 1,
      unread: 1,
    };
    const folder = {
      id: "custom",
      name: "Receipts",
      role: "custom" as const,
      total: 0,
      unread: 0,
    };
    act(() =>
      root.render(
        React.createElement(MoveMenu, {
          folder: inbox,
          mailboxes: [inbox, folder],
          onAction,
        }),
      ),
    );
    const trigger = container.querySelector<HTMLButtonElement>("button");
    act(() => {
      trigger?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    const option = [
      ...document.querySelectorAll<HTMLElement>("[role=menuitem]"),
    ].find((item) => item.textContent === "Receipts");
    expect(option).toBeDefined();
    act(() => option?.click());
    expect(onAction).toHaveBeenCalledWith({
      type: "move",
      mailboxId: "custom",
    });
    act(() => root.unmount());
    container.remove();
  });
});
