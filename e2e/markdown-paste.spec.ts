import { expect, test, type Locator, type Page } from "@playwright/test";
import { z } from "zod";

async function paste(body: Locator, text: string) {
  await body.evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  }, text);
}
async function drafts(page: Page) {
  const result: unknown = await page.evaluate(async () => {
    const path = "/src/dev-data/mail.ts";
    const module: unknown = await import(/* @vite-ignore */ path);
    if (!module || typeof module !== "object" || !("fakeMailClient" in module))
      throw new Error("Missing test client");
    const client = module.fakeMailClient;
    if (!client || (typeof client !== "object" && typeof client !== "function"))
      throw new Error("Missing test client");
    function isDraftsClient(
      value: object,
    ): value is { drafts: (input: { accountId: string }) => Promise<unknown> } {
      return (
        value === client && typeof Reflect.get(value, "drafts") === "function"
      );
    }
    if (!isDraftsClient(client)) throw new Error("Invalid drafts method");
    const value = await client.drafts({ accountId: "default" });
    return value;
  });
  return z
    .object({
      drafts: z.array(
        z.object({
          subject: z.string(),
          to: z.array(
            z.object({ email: z.string(), name: z.string().optional() }),
          ),
          cc: z.array(
            z.object({ email: z.string(), name: z.string().optional() }),
          ),
          bcc: z.array(
            z.object({ email: z.string(), name: z.string().optional() }),
          ),
          htmlBody: z.string(),
          textBody: z.string(),
          attachmentBlobIds: z.array(z.string()),
          threadId: z.string().optional(),
          references: z.array(z.string()),
        }),
      ),
    })
    .parse(result).drafts;
}

test("incomplete recipients do not replace saved addresses or disappear on close", async ({
  page,
}) => {
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const composer = page.getByRole("region", { name: "Compose message" });
  await composer.getByLabel("To", { exact: true }).fill("first@example.test");
  await composer.getByLabel("Subject").fill("Incomplete recipient");
  await composer.getByLabel("Message body").fill("Initial body");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  await page.getByRole("button", { name: /Drafts/ }).click();
  await page.getByRole("button", { name: /Incomplete recipient/ }).click();
  await composer
    .getByLabel("To", { exact: true })
    .fill("second@example.test, unfinished@");
  await composer.getByRole("button", { name: "Cc Bcc" }).click();
  await composer.getByLabel("Cc", { exact: true }).fill("copy@example.test");
  await composer.getByLabel("Message body").fill("Updated body");
  await expect
    .poll(
      async () =>
        (await drafts(page)).find(
          (draft) => draft.subject === "Incomplete recipient",
        )?.textBody,
    )
    .toBe("Updated body");
  const saved = (await drafts(page)).find(
    (draft) => draft.subject === "Incomplete recipient",
  );
  expect(saved?.to).toEqual([{ email: "first@example.test" }]);
  expect(saved?.cc).toEqual([{ email: "copy@example.test" }]);
  await expect(composer.getByText(/incomplete.*not saved/i)).toBeVisible();
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  await expect(composer.getByLabel("To", { exact: true })).toHaveValue(
    "second@example.test, unfinished@",
  );
  await composer.getByLabel("To", { exact: true }).fill("second@example.test");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  await page.getByRole("button", { name: /Incomplete recipient/ }).click();
  await expect(composer.getByLabel("To", { exact: true })).toHaveValue(
    "second@example.test",
  );
  await expect(composer.getByLabel("Cc", { exact: true })).toHaveValue(
    "copy@example.test",
  );
  await expect(composer.getByLabel("Message body")).toContainText(
    "Updated body",
  );
});

test("rich clipboard HTML keeps links and formatting while Markdown text still renders", async ({
  page,
}) => {
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const body = page
    .getByRole("region", { name: "Compose message" })
    .getByLabel("Message body");
  await body.focus();
  await body.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "Bold linked");
    data.setData(
      "text/html",
      '<strong>Bold</strong> <a href="https://example.test/path">linked</a>',
    );
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  });
  await expect(body.locator("strong")).toHaveText("Bold");
  await expect(body.locator("a")).toHaveAttribute(
    "href",
    "https://example.test/path",
  );
  await body.press("Control+z");
  await expect(body).toHaveText("");
  await body.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "**Markdown**");
    data.setData("text/html", "<span>**Markdown**</span>");
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  });
  await expect(body.locator("strong")).toHaveText("Markdown");
});
async function seedDraft(
  page: Page,
  draft: {
    subject: string;
    htmlBody: string;
    textBody: string;
    to?: { email: string; name?: string }[];
    cc?: { email: string; name?: string }[];
    bcc?: { email: string; name?: string }[];
  },
) {
  await page.evaluate(async (content) => {
    const path = "/src/dev-data/mail.ts";
    const module: unknown = await import(/* @vite-ignore */ path);
    if (!module || typeof module !== "object" || !("fakeMailClient" in module))
      throw new Error("Missing test client");
    const client = module.fakeMailClient;
    if (!client || (typeof client !== "object" && typeof client !== "function"))
      throw new Error("Missing test client");
    function isCreateClient(
      value: object,
    ): value is { createDraft: (input: unknown) => Promise<unknown> } {
      return (
        value === client &&
        typeof Reflect.get(value, "createDraft") === "function"
      );
    }
    if (!isCreateClient(client)) throw new Error("Invalid createDraft method");
    await client.createDraft({
      accountId: "default",
      draft: {
        to: [{ email: "friend@example.test" }],
        cc: [],
        bcc: [],
        attachmentBlobIds: [],
        references: [],
        ...content,
      },
    });
  }, draft);
}

test("editing an existing draft preserves recipient names in untouched fields", async ({
  page,
}) => {
  await page.goto("/mail");
  await seedDraft(page, {
    subject: "Named recipients",
    htmlBody: "<p>Original</p>",
    textBody: "Original",
    to: [{ email: "alice@example.test", name: "Alice" }],
    cc: [{ email: "bob@example.test", name: "Bob" }],
    bcc: [{ email: "carol@example.test", name: "Carol" }],
  });
  await page.getByRole("button", { name: /Drafts/ }).click();
  await page.getByRole("button", { name: /Named recipients/ }).click();
  const composer = page.getByRole("region", { name: "Compose message" });
  await paste(composer.getByLabel("Message body"), "**Edited**");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  let saved = (await drafts(page)).find(
    (draft) => draft.subject === "Named recipients",
  );
  expect(saved?.to).toEqual([{ email: "alice@example.test", name: "Alice" }]);
  expect(saved?.cc).toEqual([{ email: "bob@example.test", name: "Bob" }]);
  expect(saved?.bcc).toEqual([{ email: "carol@example.test", name: "Carol" }]);

  await page.getByRole("button", { name: /Named recipients/ }).click();
  await composer.getByLabel("Cc", { exact: true }).fill("new@example.test");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  saved = (await drafts(page)).find(
    (draft) => draft.subject === "Named recipients",
  );
  expect(saved?.to).toEqual([{ email: "alice@example.test", name: "Alice" }]);
  expect(saved?.cc).toEqual([{ email: "new@example.test" }]);
  expect(saved?.bcc).toEqual([{ email: "carol@example.test", name: "Carol" }]);
});

test("plain text paste replaces only the selection and can be undone and redone", async ({
  page,
}) => {
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const body = page
    .getByRole("region", { name: "Compose message" })
    .getByLabel("Message body");
  await body.fill("Before replace after");
  await body.evaluate((element) => {
    const text = element.querySelector("p")?.firstChild;
    if (!text) throw new Error("Expected text to select");
    const range = document.createRange();
    range.setStart(text, 7);
    range.setEnd(text, 14);
    const selection = window.getSelection();
    if (!selection) throw new Error("Selection unavailable");
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await paste(body, "plain text");
  await expect(body).toHaveText("Before plain text after");
  await body.press("Control+z");
  await expect(body).toHaveText("Before replace after");
  await body.press("Control+Shift+z");
  await expect(body).toHaveText("Before plain text after");
});

test("paste replaces the selection, supports undo, and survives save and send with an attachment", async ({
  page,
}) => {
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const composer = page.getByRole("region", { name: "Compose message" });
  await composer.getByLabel("To", { exact: true }).fill("friend@example.test");
  await composer.getByLabel("Subject").fill("Markdown draft");
  const body = composer.getByLabel("Message body");
  await body.fill("Before replace after");
  await body.evaluate((element) => {
    const range = document.createRange();
    const text = element.querySelector("p")?.firstChild;
    if (!text) throw new Error("Expected text to select");
    range.setStart(text, 7);
    range.setEnd(text, 14);
    const selection = window.getSelection();
    if (!selection) throw new Error("Selection unavailable");
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await paste(body, "**bold** [link](https://example.test/path)");
  await expect(body.locator("strong")).toHaveText("bold");
  await expect(body).toContainText("Before bold link after");
  await body.press("Control+z");
  await expect(body).toHaveText("Before replace after");
  await body.press("Control+Shift+z");
  await expect(body.locator("strong")).toHaveText("bold");
  await composer.locator('input[type="file"]').setInputFiles({
    name: "note.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("attachment"),
  });
  await expect(composer.getByText("note.txt", { exact: true })).toBeVisible();
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  const saved = (await drafts(page)).find(
    (item: { subject: string }) => item.subject === "Markdown draft",
  );
  expect(saved?.htmlBody).toMatch(/<strong[^>]*>bold<\/strong>/);
  expect(saved?.textBody).toContain("link (https://example.test/path)");
  expect(saved?.attachmentBlobIds).toHaveLength(1);
  await page.getByRole("button", { name: /Drafts/ }).click();
  await page.getByRole("button", { name: /Markdown draft/ }).click();
  await expect(
    composer.getByLabel("Message body").locator("strong"),
  ).toHaveText("bold");
  await composer.getByRole("button", { name: /Send/ }).click();
  await page.getByRole("button", { name: /Sent/ }).click();
  await page.getByRole("button", { name: /Markdown draft/ }).click();
  const frame = page.frameLocator('iframe[title^="Message from"]');
  await expect(frame.locator("strong")).toHaveText("bold");
  await expect(page.getByRole("button", { name: /note.txt/ })).toBeVisible();
});

test("paste formats Markdown tables and horizontal rules", async ({ page }) => {
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const composer = page.getByRole("region", { name: "Compose message" });
  await composer.getByLabel("Subject").fill("Markdown table");
  const body = composer.getByLabel("Message body");
  await expect(body).toHaveAttribute("aria-placeholder", "Write your message…");
  await body.focus();
  await paste(body, "| Name | Phone |\n| --- | --- |\n| Ada | +33 |");
  await expect(body.locator("table td")).toHaveText(["Ada", "+33"]);
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  const saved = (await drafts(page)).find(
    (item: { subject: string }) => item.subject === "Markdown table",
  );
  expect(saved?.textBody.trim()).toBe("Name\tPhone\nAda\t+33");
  await page.getByRole("button", { name: /Drafts/ }).click();
  await page.getByRole("button", { name: /Markdown table/ }).click();
  await body.fill("");
  await paste(body, "<https://example.test/path>");
  await expect(body.locator("a")).toHaveAttribute(
    "href",
    "https://example.test/path",
  );
  await body.fill("");
  await paste(body, "---");
  await expect(body.locator("hr")).toHaveCount(1);
});

test("paste preserves checklist, strikethrough, list numbering and image links", async ({
  page,
}) => {
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const composer = page.getByRole("region", { name: "Compose message" });
  await composer.getByLabel("To", { exact: true }).fill("friend@example.test");
  await composer.getByLabel("Subject").fill("Markdown details");
  const body = composer.getByLabel("Message body");
  await body.focus();
  await paste(
    body,
    "~~obsolete~~\n\n- [x] done\n- [ ] open\n\n3. Third\n4. Fourth\n\n![diagram](https://example.test/image.png)",
  );
  await expect(body.locator("s")).toHaveText("obsolete");
  await expect(body).toContainText("[x] done");
  await expect(body).toContainText("[ ] open");
  await expect(body.locator("ol")).toHaveAttribute("start", "3");
  await expect(body.locator("a")).toHaveAttribute(
    "href",
    "https://example.test/image.png",
  );
  await expect(body.locator("img")).toHaveCount(0);
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  const saved = (await drafts(page)).find(
    (item) => item.subject === "Markdown details",
  );
  expect(saved?.htmlBody).toContain('<ol start="3">');
  expect(saved?.textBody).toMatch(/3\. Third\s+4\. Fourth/);
  expect(saved?.textBody).toContain("diagram (https://example.test/image.png)");
  await page.getByRole("button", { name: /Drafts/ }).click();
  await page.getByRole("button", { name: /Markdown details/ }).click();
  await expect(body.locator("s")).toHaveText("obsolete");
  await expect(body.locator("ol")).toHaveAttribute("start", "3");
  await composer.getByRole("button", { name: /Send/ }).click();
  await page.getByRole("button", { name: /Sent/ }).click();
  await page.getByRole("button", { name: /Markdown details/ }).click();
  const frame = page.frameLocator('iframe[title^="Message from"]');
  await expect(frame.locator("s")).toHaveText("obsolete");
  await expect(frame.locator("ol")).toHaveAttribute("start", "3");
});

test("opening an HTML-only draft preserves its original text alternative", async ({
  page,
}) => {
  await page.goto("/mail");
  const htmlBody = "<p>Original <strong>message</strong></p>";
  await seedDraft(page, { subject: "HTML only", htmlBody, textBody: "" });
  await page.getByRole("button", { name: /Drafts/ }).click();
  await page.getByRole("button", { name: /HTML only/ }).click();
  const composer = page.getByRole("region", { name: "Compose message" });
  await expect(composer.getByLabel("Message body")).toContainText("Original");
  // Exceed the composer's 1.5 s autosave delay without editing the draft.
  await page.waitForTimeout(2000);
  const untouched = (await drafts(page)).find(
    (item) => item.subject === "HTML only",
  );
  expect(untouched?.textBody).toBe("");
  expect(untouched?.htmlBody).toBe(htmlBody);
  await composer.getByLabel("Subject").fill("HTML only renamed");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  const renamed = (await drafts(page)).find(
    (item) => item.subject === "HTML only renamed",
  );
  expect(renamed?.textBody).toBe("");
  expect(renamed?.htmlBody).toBe(htmlBody);
});

test("existing HTML is retained on save and requires explicit conversion before loss", async ({
  page,
}) => {
  await page.goto("/mail");
  const original =
    '<table><tbody><tr><td>Cell</td></tr></tbody></table><img src="https://images.example.test/tracker">';
  await seedDraft(page, {
    subject: "Legacy HTML",
    htmlBody: original,
    textBody: "Cell",
  });
  await page.getByRole("button", { name: /Drafts/ }).click();
  await page.getByRole("button", { name: /Legacy HTML/ }).click();
  const composer = page.getByRole("region", { name: "Compose message" });
  await expect(composer.getByLabel("Message body")).toHaveAttribute(
    "contenteditable",
    "false",
  );
  await composer.getByLabel("Subject").fill("Legacy saved");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  expect(
    (await drafts(page)).find(
      (item: { subject: string }) => item.subject === "Legacy saved",
    )?.htmlBody,
  ).toBe(original);
  await page.getByRole("button", { name: /Legacy saved/ }).click();
  await composer.getByRole("button", { name: /Send/ }).click();
  await expect(composer.getByRole("alert")).toContainText(
    "Review the existing HTML",
  );
  await composer
    .getByRole("button", { name: "Convert draft to editable format" })
    .click();
  const body = composer.getByLabel("Message body");
  await expect(body.locator("table td")).toHaveText("Cell");
  await expect(body.locator("img")).toHaveCount(0);
  await body.press("End");
  await paste(body, " plain text");
  await composer.getByRole("button", { name: /Send/ }).click();
  await expect(
    page.getByText("Message queued.", { exact: false }),
  ).toBeVisible();
});

test("safe HTML drafts remain editable and replies keep their context", async ({
  page,
}) => {
  await page.goto("/mail");
  await seedDraft(page, {
    subject: "Safe table",
    htmlBody:
      "<table><tbody><tr><td><strong>Original</strong></td></tr></tbody></table>",
    textBody: "",
  });
  await page.getByRole("button", { name: /Drafts/ }).click();
  await page.getByRole("button", { name: /Safe table/ }).click();
  const composer = page.getByRole("region", { name: "Compose message" });
  const body = composer.getByLabel("Message body");
  await expect(body).toHaveAttribute("contenteditable", "false");
  await composer
    .getByRole("button", { name: "Convert draft to editable format" })
    .click();
  await expect(body).toHaveAttribute("contenteditable", "true");
  await body.focus();
  await body.press("Control+End");
  await paste(body, " Plain <text>");
  await expect(body).toContainText("Plain <text>");
  await expect(body.locator("table strong")).toHaveText("Original");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  const saved = (await drafts(page)).find(
    (item: { subject: string }) => item.subject === "Safe table",
  );
  expect(saved?.htmlBody).toContain("<table>");
  expect(saved?.textBody).toContain("Original");
  expect(saved?.textBody).toContain("Plain <text>");
  await page.getByRole("button", { name: /Safe table/ }).click();
  await composer.getByRole("button", { name: /Send/ }).click();
  await page.getByRole("button", { name: /Inbox/ }).click();
  await page.getByRole("button", { name: /Maya Chen/ }).click();
  await page.keyboard.press("r");
  await expect(composer.getByLabel("To", { exact: true })).toHaveValue(
    "maya@example.test",
  );
  await paste(composer.getByLabel("Message body"), "**Reply**");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  const reply = (await drafts(page)).find((item: { subject: string }) =>
    item.subject.startsWith("Re:"),
  );
  expect(reply?.htmlBody).toContain("<strong>Reply</strong>");
  expect(reply?.threadId).toBeTruthy();
  expect(reply?.references.length).toBeGreaterThan(0);
});

test("hostile pasted Markdown cannot execute or fetch resources", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("attacker.example"))
      requests.push(request.url());
  });
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const composer = page.getByRole("region", { name: "Compose message" });
  const body = composer.getByLabel("Message body");
  await body.focus();
  await paste(
    body,
    '**safe** <img src="https://attacker.example/tracker" onerror="alert(1)"> [bad](javascript:alert(1)) ![remote](https://attacker.example/img)',
  );
  await expect(body.locator("strong")).toHaveText("safe");
  await expect(
    body.locator("img, script, [onerror], a[href^='javascript:']"),
  ).toHaveCount(0);
  expect(requests).toEqual([]);
  await composer.getByLabel("Subject").fill("Hostile paste");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  const saved = (await drafts(page)).find(
    (item: { subject: string }) => item.subject === "Hostile paste",
  );
  expect(saved?.htmlBody).not.toMatch(/<img|<script|href="javascript:/i);
});

test("schema-incompatible safe HTML stays exact until conversion", async ({
  page,
}) => {
  await page.goto("/mail");
  const original = '<p><span title="keep this">Hello</span> <sup>2</sup></p>';
  await seedDraft(page, {
    subject: "Unsupported safe markup",
    htmlBody: original,
    textBody: "Exact original text",
  });
  await page.getByRole("button", { name: /Drafts/ }).click();
  await page.getByRole("button", { name: /Unsupported safe markup/ }).click();
  const composer = page.getByRole("region", { name: "Compose message" });
  await expect(composer.getByLabel("Message body")).toHaveAttribute(
    "contenteditable",
    "false",
  );
  await composer.getByLabel("Subject").fill("Kept markup");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  let saved = (await drafts(page)).find(
    (item) => item.subject === "Kept markup",
  );
  expect(saved?.htmlBody).toBe(original);
  expect(saved?.textBody).toBe("Exact original text");
  await page.getByRole("button", { name: /Kept markup/ }).click();
  await composer
    .getByRole("button", { name: "Convert draft to editable format" })
    .click();
  const body = composer.getByLabel("Message body");
  await expect(body).toBeFocused();
  await expect(body).toContainText("Hello 2");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  saved = (await drafts(page)).find((item) => item.subject === "Kept markup");
  expect(saved?.htmlBody).not.toContain("<sup>");
  expect(saved?.textBody).toContain("Hello 2");
});

test("typing and Markdown paste are separate undoable transactions", async ({
  page,
}) => {
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const body = page
    .getByRole("region", { name: "Compose message" })
    .getByLabel("Message body");
  await body.focus();
  await page.keyboard.type("typed ");
  await paste(body, "**bold**");
  await expect(body.locator("strong")).toHaveText("bold");
  await body.press("Control+z");
  await expect(body).toHaveText("typed ");
  await body.press("Control+z");
  await expect(body).toHaveText("");
  await body.press("Control+Shift+z");
  await expect(body).toHaveText("typed ");
  await body.press("Control+Shift+z");
  await expect(body.locator("strong")).toHaveText("bold");
});

test("pasting text and a file keeps both in the saved draft", async ({
  page,
}) => {
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const composer = page.getByRole("region", { name: "Compose message" });
  const body = composer.getByLabel("Message body");
  await body.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "**Pasted text**");
    data.items.add(
      new File(["attachment content"], "pasted.txt", { type: "text/plain" }),
    );
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  });
  await expect(body.locator("strong")).toHaveText("Pasted text");
  await expect(
    composer.getByRole("button", { name: "Remove pasted.txt" }),
  ).toBeVisible();
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  await expect
    .poll(async () =>
      (await drafts(page)).some(
        (draft) =>
          draft.textBody.includes("Pasted text") &&
          draft.attachmentBlobIds.length === 1,
      ),
    )
    .toBe(true);
});

test("a pending pasted upload blocks closing and sending", async ({ page }) => {
  await page.goto("/mail");
  await page.evaluate(() => {
    // Hold the file read itself: the synthetic oRPC client is a proxy, so
    // assigning to its upload property does not replace the upload handler.
    FileReader.prototype.readAsDataURL = () => undefined;
  });
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const composer = page.getByRole("region", { name: "Compose message" });
  await composer.getByLabel("To").fill("friend@example.test");
  await composer.getByLabel("Message body").evaluate((element) => {
    const data = new DataTransfer();
    data.items.add(
      new File(["content"], "waiting.txt", { type: "text/plain" }),
    );
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  });
  await expect(composer.getByText(/Uploading/)).toBeVisible();
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  await expect(
    composer.getByText("Wait for attachments to finish uploading."),
  ).toBeVisible();
  await composer.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    composer.getByText("Wait for attachments to finish uploading."),
  ).toBeVisible();
  await composer.getByRole("button", { name: "Discard draft" }).click();
  await expect(
    composer.getByText("Wait for attachments to finish uploading."),
  ).toBeVisible();
  await composer.getByRole("button", { name: "Minimize draft" }).click();
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  await expect(
    composer.getByText("Wait for attachments to finish uploading."),
  ).toBeVisible();
});

test("a failed pasted file can be retried without losing the draft", async ({
  page,
}) => {
  await page.goto("/mail");
  await page.evaluate(() => {
    const read = Object.getOwnPropertyDescriptor(
      FileReader.prototype,
      "readAsDataURL",
    );
    if (!read) throw new Error("Missing FileReader method");
    FileReader.prototype.readAsDataURL = function () {
      Object.defineProperty(FileReader.prototype, "readAsDataURL", read);
      queueMicrotask(() => this.dispatchEvent(new ProgressEvent("error")));
    };
  });
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const composer = page.getByRole("region", { name: "Compose message" });
  const body = composer.getByLabel("Message body");
  const pasteFile = () =>
    body.evaluate((element) => {
      const data = new DataTransfer();
      data.items.add(
        new File(["content"], "retry.txt", { type: "text/plain" }),
      );
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
    });
  await pasteFile();
  await expect(composer.getByRole("alert")).toHaveText(
    "Could not upload retry.txt.",
  );
  await expect(
    composer.getByRole("button", { name: "Remove retry.txt" }),
  ).toHaveCount(0);
  await composer.getByRole("button", { name: "Retry retry.txt" }).click();
  await expect(
    composer.getByRole("button", { name: "Remove retry.txt" }),
  ).toBeVisible();
  await expect(composer.getByRole("alert")).toHaveCount(0);
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  await expect
    .poll(async () =>
      (await drafts(page)).some(
        (draft) => draft.attachmentBlobIds.length === 1,
      ),
    )
    .toBe(true);
});

test("a rejected upload can be retried from the composer", async ({ page }) => {
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const composer = page.getByRole("region", { name: "Compose message" });
  const body = composer.getByLabel("Message body");
  await page.evaluate(() => {
    const decode = Object.getOwnPropertyDescriptor(window, "atob");
    if (!decode) throw new Error("Missing atob method");
    window.atob = () => {
      Object.defineProperty(window, "atob", decode);
      document.documentElement.dataset["uploadRejected"] = "true";
      throw new Error("Simulated attachment service failure");
    };
  });
  const pasteFile = () =>
    body.evaluate((element) => {
      const data = new DataTransfer();
      data.items.add(
        new File(["content"], "upload-retry.txt", { type: "text/plain" }),
      );
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
    });
  await pasteFile();
  await expect(page.locator("html")).toHaveAttribute(
    "data-upload-rejected",
    "true",
  );
  await expect(composer.getByRole("alert")).toHaveText(
    "Could not upload upload-retry.txt.",
  );
  await expect(
    composer.getByRole("button", { name: "Remove upload-retry.txt" }),
  ).toHaveCount(0);
  await composer
    .getByRole("button", { name: "Retry upload-retry.txt" })
    .click();
  await expect(
    composer.getByRole("button", { name: "Remove upload-retry.txt" }),
  ).toBeVisible();
  await expect(composer.getByRole("alert")).toHaveCount(0);
});

for (const operation of ["close", "send"] as const) {
  test(`editing is locked while ${operation} is in progress`, async ({
    page,
  }) => {
    await page.route("**/src/dev-data/mail.ts*", async (route) => {
      const response = await route.fetch();
      let source = await response.text();
      const methods =
        operation === "close" ? ["createDraft", "updateDraft"] : ["send"];
      for (const method of methods) {
        const marker = `${method}: api.${method}.handler(({ input`;
        const position = source.indexOf(marker);
        if (position < 0)
          throw new Error(`Missing synthetic ${method} handler`);
        source =
          source.slice(0, position) +
          source
            .slice(position)
            .replace(marker, marker.replace("handler((", "handler(async ("));
        const start = source.indexOf("}) => {", position);
        if (start < 0) throw new Error(`Missing synthetic ${method} body`);
        const offset = start + "}) => {".length;
        source =
          source.slice(0, offset) +
          "if (!globalThis.__esunoHeld) { globalThis.__esunoHeld = true; await new Promise(resolve => { globalThis.__esunoResume = resolve; }); }" +
          source.slice(offset);
      }
      await route.fulfill({ response, body: source });
    });
    await page.goto("/mail");
    await page
      .getByRole("button", { name: /New message/ })
      .first()
      .click();
    const composer = page.getByRole("region", { name: "Compose message" });
    await composer.getByLabel("To").fill("friend@example.test");
    await composer.getByLabel("Subject").fill(`Pending ${operation}`);
    const body = composer.getByLabel("Message body");
    await body.fill("Original message");
    await composer.locator('input[type="file"]').setInputFiles({
      name: "original.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("original attachment"),
    });
    const attachment = composer.getByRole("button", {
      name: "Remove original.txt",
    });
    await expect(attachment).toBeVisible();
    await composer
      .getByRole("button", {
        name: operation === "close" ? "Save and close draft" : "Send",
        exact: true,
      })
      .click();
    await page.waitForFunction(
      () => typeof Reflect.get(globalThis, "__esunoResume") === "function",
    );
    await expect(body).toHaveAttribute("contenteditable", "false");
    await expect(composer.getByLabel("To")).toBeDisabled();
    await expect(composer.getByLabel("Subject")).toBeDisabled();
    await expect(attachment).toBeDisabled();
    await expect(composer.locator('input[type="file"]')).toBeDisabled();
    await body.evaluate((element) => {
      const data = new DataTransfer();
      data.setData("text/plain", "Should not be inserted");
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
    });
    await expect(body).toHaveText("Original message");
    await page.evaluate(() => {
      const resume: unknown = Reflect.get(globalThis, "__esunoResume");
      if (typeof resume !== "function")
        throw new Error("Missing pending operation");
      Reflect.apply(resume, globalThis, []);
    });
    await expect(composer).toHaveCount(0);
    if (operation === "close") {
      const saved = (await drafts(page)).find(
        (draft) => draft.subject === "Pending close",
      );
      expect(saved?.textBody).toBe("Original message");
      expect(saved?.attachmentBlobIds).toHaveLength(1);
    } else {
      await page.getByRole("button", { name: /Sent/ }).click();
      await page.getByRole("button", { name: /Pending send/ }).click();
      await expect(
        page.frameLocator('iframe[title^="Message from"]').locator("body"),
      ).toContainText("Original message");
      await expect(
        page.getByRole("button", { name: /original.txt/ }),
      ).toBeVisible();
    }
  });
}

test("a failed attachment cannot be silently omitted from a sent message", async ({
  page,
}) => {
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const composer = page.getByRole("region", { name: "Compose message" });
  await composer.getByLabel("To").fill("friend@example.test");
  const body = composer.getByLabel("Message body");
  await body.fill("Please see the attachment.");
  await page.evaluate(() => {
    const read = Object.getOwnPropertyDescriptor(
      FileReader.prototype,
      "readAsDataURL",
    );
    if (!read) throw new Error("Missing FileReader method");
    FileReader.prototype.readAsDataURL = function () {
      Object.defineProperty(FileReader.prototype, "readAsDataURL", read);
      queueMicrotask(() => this.dispatchEvent(new ProgressEvent("error")));
    };
  });
  await body.evaluate((element) => {
    const data = new DataTransfer();
    data.items.add(new File(["photo"], "photo.png", { type: "image/png" }));
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  });
  await expect(composer.getByRole("alert")).toHaveText(
    "Could not upload photo.png.",
  );
  await composer.getByRole("button", { name: "Send", exact: true }).click();
  await expect(composer).toBeVisible();
  await expect(composer.getByRole("alert")).toContainText("failed attachments");
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  await expect(composer).toBeVisible();
  await composer
    .getByRole("button", { name: "Remove failed photo.png" })
    .click();
  await composer.getByRole("button", { name: "Save and close draft" }).click();
  await expect(composer).toHaveCount(0);
});

test("retrying one failed attachment keeps another with the same name visible", async ({
  page,
}) => {
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const composer = page.getByRole("region", { name: "Compose message" });
  await composer.getByLabel("To").fill("friend@example.test");
  const body = composer.getByLabel("Message body");
  await body.fill("Two files");
  await page.evaluate(() => {
    const read = Object.getOwnPropertyDescriptor(
      FileReader.prototype,
      "readAsDataURL",
    );
    if (!read) throw new Error("Missing FileReader method");
    let attempts = 0;
    FileReader.prototype.readAsDataURL = function () {
      attempts += 1;
      if (attempts === 2)
        Object.defineProperty(FileReader.prototype, "readAsDataURL", read);
      queueMicrotask(() => this.dispatchEvent(new ProgressEvent("error")));
    };
  });
  await body.evaluate((element) => {
    const data = new DataTransfer();
    data.items.add(new File(["one"], "same.txt", { type: "text/plain" }));
    data.items.add(new File(["two"], "same.txt", { type: "text/plain" }));
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  });
  const retries = composer.getByRole("button", { name: "Retry same.txt" });
  await expect(retries).toHaveCount(2);
  await retries.first().click();
  await expect(retries).toHaveCount(1);
  await expect(
    composer.getByRole("button", { name: "Remove same.txt" }),
  ).toBeVisible();
  await composer.getByRole("button", { name: "Send", exact: true }).click();
  await expect(composer.getByRole("alert")).toContainText("failed attachments");
  await composer
    .getByRole("button", { name: "Remove failed same.txt" })
    .click();
  await composer.getByRole("button", { name: "Send", exact: true }).click();
  await expect(composer).toHaveCount(0);
});

test("HTML-only clipboard content is sanitized and inserted at the selection", async ({
  page,
}) => {
  const external: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("clipboard-resource.example"))
      external.push(request.url());
  });
  await page.goto("/mail");
  await page
    .getByRole("button", { name: /New message/ })
    .first()
    .click();
  const body = page
    .getByRole("region", { name: "Compose message" })
    .getByLabel("Message body");
  await body.fill("Before after");
  await body.evaluate((element) => {
    const text = element.querySelector("p")?.firstChild;
    if (!text) throw new Error("Expected text to select");
    const range = document.createRange();
    range.setStart(text, 7);
    range.setEnd(text, 7);
    const selection = window.getSelection();
    if (!selection) throw new Error("Selection unavailable");
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await body.evaluate((element) => {
    const data = new DataTransfer();
    data.setData(
      "text/html",
      '<strong>safe</strong><img src="https://clipboard-resource.example/pixel"><script>window.clipboardAttack = true</script>',
    );
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  });
  await expect(body.locator("strong")).toHaveText("safe");
  await expect(body).toContainText("Before safeafter");
  await expect(body.locator("img, script")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveText(
    "Images in this clipboard content could not be pasted. Attach them as files.",
  );
  expect(external).toEqual([]);
  expect(
    await page.evaluate(() => typeof Reflect.get(window, "clipboardAttack")),
  ).toBe("undefined");
  await body.press("Control+z");
  await expect(body).toHaveText("Before after");
});
