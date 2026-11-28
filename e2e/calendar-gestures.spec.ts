import { expect, test, type Page } from "@playwright/test";

// Wednesday 25 November 2026, 10:30 in Paris, on a phone.
const now = new Date("2026-11-25T09:30:00Z");
test.use({
  locale: "fr-FR",
  timezoneId: "Europe/Paris",
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});

/** Runs `run` for steps 1 to `count`, one after the other (a finger moves). */
async function inSequence(
  count: number,
  run: (step: number) => Promise<void>,
  step = 1,
): Promise<void> {
  if (step > count) return;
  await run(step);
  await inSequence(count, run, step + 1);
}

/** Real touch input through the DevTools protocol (Chromium only). */
async function finger(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (
    type: "touchStart" | "touchMove" | "touchEnd",
    points: [number, number][],
  ) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  return {
    async swipe(from: [number, number], to: [number, number], hold = 0) {
      await send("touchStart", [from]);
      if (hold) await page.waitForTimeout(hold);
      await inSequence(10, async (step) => {
        const share = step / 10;
        await send("touchMove", [
          [
            from[0] + (to[0] - from[0]) * share,
            from[1] + (to[1] - from[1]) * share,
          ],
        ]);
        await page.waitForTimeout(16);
      });
      await send("touchEnd", []);
    },
    async pinch(center: [number, number], from: number, to: number) {
      const [x, y] = center;
      await send("touchStart", [
        [x, y - from / 2],
        [x, y + from / 2],
      ]);
      await inSequence(8, async (step) => {
        const gap = from + ((to - from) * step) / 8;
        await send("touchMove", [
          [x, y - gap / 2],
          [x, y + gap / 2],
        ]);
        await page.waitForTimeout(16);
      });
      await send("touchEnd", []);
    },
  };
}

const period = (page: Page) =>
  page.locator(".cal-phone-period .visually-hidden");

async function open(page: Page) {
  await page.clock.setFixedTime(now);
  await page.goto("/calendar");
  await page.getByRole("button", { name: "3 jours", exact: true }).click();
  await expect(period(page)).toHaveText(/^25\D+27 nov\. 2026$/);
}

test("a swipe moves between periods and the bottom bar switches views", async ({
  page,
}) => {
  await open(page);
  const touch = await finger(page);
  await touch.swipe([300, 500], [60, 500]);
  await expect(period(page)).toHaveText(/^28\D+30 nov\. 2026$/);
  await touch.swipe([60, 500], [330, 500]);
  await expect(period(page)).toHaveText(/^25\D+27 nov\. 2026$/);
  // A short swipe springs back to the same days.
  await touch.swipe([250, 500], [210, 500]);
  await expect(period(page)).toHaveText(/^25\D+27 nov\. 2026$/);
  // Phones have no single day view; the week shows all seven days.
  await expect(
    page.getByRole("button", { name: "Jour", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Semaine", exact: true }).click();
  await expect(period(page)).toHaveText(/^23\D+29 nov\. 2026$/);
  await page.getByRole("button", { name: "Mois", exact: true }).click();
  await expect(period(page)).toHaveText("novembre 2026");
});

test("tapping a free time opens a sheet that a drag dismisses", async ({
  page,
}) => {
  await open(page);
  const touch = await finger(page);
  await page.locator(".cal-panel[data-current] .cal-columns").tap({
    position: { x: 150, y: 1000 },
  });
  const sheet = page.getByRole("dialog", { name: "Nouvel événement" });
  await expect(sheet).toBeVisible();
  const grip = await page.locator(".cal-sheet-grip").boundingBox();
  if (!grip) throw new Error("The sheet has no grip");
  await touch.swipe([195, grip.y + 12], [195, grip.y + 420]);
  await expect(sheet).toBeHidden();
});

test("edge swipes open and close the drawer; the month pulls down", async ({
  page,
}) => {
  await open(page);
  const touch = await finger(page);
  await touch.swipe([4, 420], [300, 420]);
  await expect(page.locator(".shell.nav-open")).toHaveCount(1);
  await touch.swipe([280, 420], [20, 420]);
  await expect(page.locator(".shell.nav-open")).toHaveCount(0);
  const title = await page.locator(".cal-phone-period").boundingBox();
  if (!title) throw new Error("No app bar title");
  await touch.swipe([title.x + 40, title.y + 24], [title.x + 40, 360]);
  await expect(page.locator(".cal-phone-month[data-open]")).toHaveCount(1);
});

test("pinching changes the hour height; a long press moves an event", async ({
  page,
}) => {
  await open(page);
  const touch = await finger(page);
  const hour = () =>
    page
      .locator(".cal-scroll")
      .evaluate((element) =>
        getComputedStyle(element).getPropertyValue("--cal-hour"),
      );
  expect(await hour()).toBe("48px");
  await touch.pinch([195, 600], 100, 200);
  expect(Number.parseInt(await hour(), 10)).toBeGreaterThan(80);
  const chip = page
    .locator(".cal-panel[data-current] .cal-event-timed")
    .filter({ hasText: "stand-up" })
    .first();
  const box = await chip.boundingBox();
  if (!box) throw new Error("No event to move");
  await touch.swipe([box.x + 30, box.y + 8], [box.x + 30, box.y + 160], 600);
  // The stand-up repeats: every occurrence moves after confirmation.
  await expect(
    page.getByRole("dialog", { name: "Modifier l’événement périodique ?" }),
  ).toBeVisible();
});
