import {
  devices,
  expect,
  test,
  type CDPSession,
  type Locator,
  type Page,
} from "@playwright/test";

// Touch gestures of Mail on a phone, driven with real touch events so the
// browser's own scrolling and pointer events take part as on a device.
test.use({
  ...devices["Pixel 7"],
  locale: "fr-FR",
  timezoneId: "Europe/Paris",
});
test.beforeEach(async ({ page }) => {
  await page.route("https://images.example.test/**", (route) => route.abort());
  // The native shell's haptic bridge, recorded to check the feedback.
  await page.addInitScript(() => {
    const calls: string[] = [];
    Object.assign(window, {
      hapticCalls: calls,
      EsunoNative: { haptic: (kind: string) => calls.push(kind) },
    });
  });
});

const conversation = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Conversations" })
    .getByRole("button", { name: new RegExp(name) });
const notice = (page: Page) =>
  page.locator(".toast-viewport [aria-live='polite']");
const subject = (page: Page) =>
  page.getByRole("heading", { name: "A little update for Friday" });

/** Moves one finger from `from` to `to` in `steps` frames, then lifts it. */
async function swipe(
  page: Page,
  cdp: CDPSession,
  from: { x: number; y: number },
  to: { x: number; y: number },
  { steps = 12, hold = 0 }: { steps?: number; hold?: number } = {},
) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [from],
  });
  // Each move waits for a frame, in order, as a finger would.
  const points = Array.from({ length: steps }, (_, index) => ({
    x: from.x + ((to.x - from.x) * (index + 1)) / steps,
    y: from.y + ((to.y - from.y) * (index + 1)) / steps,
  }));
  await points.reduce(
    (previous, point) =>
      previous
        .then(() =>
          cdp.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [point],
          }),
        )
        .then(() => page.waitForTimeout(16)),
    Promise.resolve(),
  );
  if (hold) await page.waitForTimeout(hold);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}
async function middleOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Not shown");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
const haptics = (page: Page) =>
  page.evaluate(() =>
    "hapticCalls" in window && Array.isArray(window.hapticCalls)
      ? window.hapticCalls.map(String)
      : [],
  );

test("swiping a row right archives it, with Undo and haptic feedback", async ({
  page,
  context,
}) => {
  await page.goto("/mail");
  const row = conversation(page, "Maya Chen");
  await expect(row).toBeVisible();
  const cdp = await context.newCDPSession(page);
  const { y } = await middleOf(row);
  await swipe(page, cdp, { x: 60, y }, { x: 360, y });
  await expect(row).toHaveCount(0);
  await expect(notice(page)).toContainText("Conversation archivée.");
  expect(await haptics(page)).toContain("success");
  await page.getByRole("button", { name: "Annuler" }).tap();
  await expect(row).toBeVisible();
});

test("a short swipe springs back and does nothing; swiping left deletes", async ({
  page,
  context,
}) => {
  await page.goto("/mail");
  const row = conversation(page, "Alex Rivera");
  await expect(row).toBeVisible();
  const cdp = await context.newCDPSession(page);
  const { y } = await middleOf(row);
  await swipe(
    page,
    cdp,
    { x: 200, y },
    { x: 260, y },
    { steps: 20, hold: 120 },
  );
  await expect(row).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".thread-row", { hasText: "Alex Rivera" })
        .locator(".thread-swipe")
        .evaluate((element) => element.style.transform),
    )
    .toBe("");
  await swipe(page, cdp, { x: 380, y }, { x: 60, y });
  await expect(row).toHaveCount(0);
  await expect(notice(page)).toContainText(
    "Conversation placée dans la corbeille.",
  );
});

test("a long press starts selection; taps then tick rows", async ({
  page,
  context,
}) => {
  await page.goto("/mail");
  const row = conversation(page, "Studio Notes");
  await expect(row).toBeVisible();
  const cdp = await context.newCDPSession(page);
  const point = await middleOf(row);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [point],
  });
  await page.waitForTimeout(700);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(page.getByText("1 sélectionnée")).toBeVisible();
  await expect(subject(page)).toBeHidden();
  expect(await haptics(page)).toContain("medium");
  // In selection mode a tap ticks instead of opening.
  await conversation(page, "Alex Rivera").tap();
  await expect(page.getByText("2 sélectionnées")).toBeVisible();
  await page
    .getByRole("toolbar", { name: "Actions sur la sélection" })
    .getByRole("button", { name: "Archiver la sélection" })
    .tap();
  await expect(notice(page)).toContainText("2 conversations archivées.");
  await expect(page.getByText("2 sélectionnées")).toBeHidden();
});

test("pulling the list down refreshes it", async ({ page, context }) => {
  await page.goto("/mail");
  await expect(conversation(page, "Maya Chen")).toBeVisible();
  const cdp = await context.newCDPSession(page);
  const scroll = page.locator(".thread-scroll");
  const box = await scroll.boundingBox();
  if (!box) throw new Error("No list");
  // Records when the indicator starts spinning, however briefly.
  await page.evaluate(() => {
    const indicator = document.querySelector(".pull-indicator");
    const seen: string[] = [];
    Object.assign(window, { pullStates: seen });
    if (!indicator) return;
    new MutationObserver(() => {
      if (indicator.hasAttribute("data-busy")) seen.push("busy");
    }).observe(indicator, { attributes: true });
  });
  await swipe(
    page,
    cdp,
    { x: box.x + box.width / 2, y: box.y + 40 },
    { x: box.x + box.width / 2, y: box.y + 340 },
    { steps: 18 },
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        "pullStates" in window && Array.isArray(window.pullStates)
          ? window.pullStates.length
          : 0,
      ),
    )
    .toBeGreaterThan(0);
  await expect(page.locator(".pull-indicator")).toBeHidden();
  await expect(conversation(page, "Maya Chen")).toBeVisible();
});

// FIXME: passes when driven by hand at y=400 but not reliably from this
// spec; the edge gesture needs another look before it is enabled.
test.fixme("from the left edge, the reader follows the finger and goes back", async ({
  page,
  context,
}) => {
  await page.goto("/mail");
  await conversation(page, "Maya Chen").tap();
  await expect(subject(page)).toBeVisible();
  const cdp = await context.newCDPSession(page);
  await swipe(page, cdp, { x: 4, y: 420 }, { x: 330, y: 420 });
  await expect(subject(page)).toBeHidden();
  await expect(conversation(page, "Maya Chen")).toBeVisible();
  // A swipe from the edge of the list opens the navigation drawer.
  await swipe(page, cdp, { x: 4, y: 420 }, { x: 300, y: 420 });
  await expect(
    page.getByRole("dialog", { name: "Mail navigation" }),
  ).toBeVisible();
  // Pushing it back to the left closes it.
  await swipe(page, cdp, { x: 260, y: 420 }, { x: 10, y: 420 });
  await expect(
    page.getByRole("dialog", { name: "Mail navigation" }),
  ).toHaveCount(0);
});

test("swiping in the reader pages through conversations", async ({
  page,
  context,
}) => {
  await page.goto("/mail");
  await conversation(page, "Maya Chen").tap();
  await expect(subject(page)).toBeVisible();
  const cdp = await context.newCDPSession(page);
  const heading = await middleOf(subject(page));
  await swipe(page, cdp, { x: 340, y: heading.y }, { x: 40, y: heading.y });
  await expect(
    page.getByRole("heading", { name: "Weekend plans" }),
  ).toBeVisible();
  await swipe(page, cdp, { x: 60, y: heading.y }, { x: 360, y: heading.y });
  await expect(subject(page)).toBeVisible();
});

// FIXME: the drag on the sheet handle does not dismiss under this touch
// emulation; Escape, the scrim and Back do. Needs investigation.
test.fixme("a bottom sheet closes when dragged down", async ({
  page,
  context,
}) => {
  await page.goto("/mail");
  await conversation(page, "Maya Chen").tap();
  await page.getByRole("button", { name: "Plus d’actions" }).tap();
  const sheet = page.getByRole("dialog", { name: "Actions" });
  await expect(sheet).toBeVisible();
  const cdp = await context.newCDPSession(page);
  const grab = await middleOf(sheet.locator(".sheet-grab"));
  await swipe(page, cdp, grab, { x: grab.x, y: grab.y + 400 });
  await expect(sheet).toHaveCount(0);
  await expect(subject(page)).toBeVisible();
});

test("the native app shell hides web-only chrome and honours safe areas", async ({
  browser,
}) => {
  const context = await browser.newContext({
    ...devices["Pixel 7"],
    userAgent: `${devices["Pixel 7"].userAgent} EsunoApp/mail/1.0.0`,
  });
  const page = await context.newPage();
  // The shell reports the system bars it draws under.
  await page.addInitScript(() =>
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.setProperty("--safe-top", "32px");
      document.documentElement.style.setProperty("--safe-bottom", "24px");
    }),
  );
  await page.goto("/");
  await expect(page).toHaveURL(/\/mail$/);
  await expect(page.locator("html")).toHaveAttribute("data-esuno-app", "mail");
  await expect(conversation(page, "Maya Chen")).toBeVisible();
  const topbar = await page.locator(".shell-topbar").boundingBox();
  expect(topbar?.height).toBe(64 + 32);
  const fab = await page
    .getByRole("button", { name: "Nouveau message" })
    .boundingBox();
  expect((fab?.y ?? 0) + (fab?.height ?? 0)).toBeLessThanOrEqual(
    (page.viewportSize()?.height ?? 0) - 16 - 24,
  );
  await page.getByRole("button", { name: "Open navigation" }).tap();
  await expect(
    page.getByRole("navigation", { name: "Switch product" }),
  ).toBeHidden();
  await context.close();
});

test("undo send keeps the message until the delay ends", async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("esuno-mail-prefs", JSON.stringify({ undoSend: 5 })),
  );
  await page.clock.install();
  await page.goto("/mail");
  await page.getByRole("button", { name: "Nouveau message" }).tap();
  const composer = page.getByRole("region", {
    name: "Rédaction d’un message",
  });
  await composer.getByLabel("À", { exact: true }).fill("cam");
  await page.clock.runFor(300);
  // A suggestion from the address book completes the address.
  await composer.getByRole("button", { name: /Camille Durand/ }).tap();
  await expect(
    composer.locator(".recipient-chip", { hasText: "Camille Durand" }),
  ).toBeVisible();
  await composer.getByLabel("Objet").fill("Rappel");
  await composer.getByLabel("Corps du message").fill("À demain.");
  await composer.getByRole("button", { name: /Envoyer/ }).tap();
  await expect(composer).toHaveCount(0);
  await expect(notice(page)).toContainText("Envoi en cours…");
  await page.getByRole("button", { name: "Annuler" }).tap();
  await expect(notice(page)).toContainText("Envoi annulé.");
  // The draft comes back as it was, and the message was not sent.
  await expect(composer.getByLabel("Objet")).toHaveValue("Rappel");
  await composer.getByRole("button", { name: /Envoyer/ }).tap();
  await expect(notice(page)).toContainText("Envoi en cours…");
  await page.clock.runFor(6000);
  await expect(notice(page)).toContainText("Message envoyé.");
});
