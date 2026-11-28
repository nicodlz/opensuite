import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

// The organizer side of invitations, sent through the local organizer
// service of the development server: messages land in the synthetic Sent
// folder and synthetic guests answer a minute later. This shows the browser
// behaviour only; it proves nothing about delivery by a real mail server.
// Wednesday 28 October 2026, 10:00 in Paris.
const now = new Date("2026-10-28T09:00:00Z");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const sam = "sam@studio.example.test";
const ana = "ana@partner.example.test";
const lena = "lena@studio.example.test";
test.use({ locale: "en-GB", timezoneId: "Europe/Paris" });

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  expect(
    results.violations.filter(
      (violation) =>
        violation.impact === "critical" || violation.impact === "serious",
    ),
  ).toEqual([]);
}
/** Opens Calendar with an extra sending address, team@esuno.net. */
async function open(page: Page, time = now) {
  await page.clock.setFixedTime(time);
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("address-fixture-items"))
      sessionStorage.setItem(
        "address-fixture-items",
        JSON.stringify([{ id: "team", address: "team@esuno.net" }]),
      );
  });
  await page.goto("/calendar");
  const surface = page.locator(".cal-surface");
  // Under heavy parallel load the development server sometimes fails the
  // first fetch of the lazily loaded Calendar module; only then reload once.
  const failed = page.getByText("Failed to fetch dynamically imported module");
  await expect(surface.or(failed)).toBeVisible();
  if (await failed.isVisible()) await page.reload();
  await expect(surface).toHaveAttribute("aria-busy", "false");
}
const notice = (page: Page) =>
  page.locator(".toast-viewport [aria-live='polite']");
const chip = (page: Page, title: string) =>
  page.getByRole("button", { name: new RegExp(`^${title},`) }).first();
const editorOf = (page: Page, name: "New event" | "Edit event") =>
  page.getByRole("dialog", { name });
const guestRow = (editor: Locator, email: string) =>
  editor.locator(".cal-guest", { hasText: email });

async function addGuests(editor: Locator, text: string) {
  const field = editor.getByLabel("Ajouter des invités");
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue("");
}
/** Starts a new event on Thursday 29 October at 14:00 with `guests`. */
async function draft(page: Page, title: string, guests: string[]) {
  await page.getByRole("button", { name: "Create C", exact: true }).click();
  const editor = editorOf(page, "New event");
  await editor.getByLabel("Title").fill(title);
  await editor.getByLabel("Start date").fill("2026-10-29");
  await editor.getByLabel("Start time").fill("14:00");
  await editor.getByLabel("End time").fill("15:00");
  if (guests.length) await addGuests(editor, guests.join(", "));
  return editor;
}
async function send(page: Page, title: string, action: string) {
  const review = page.getByRole("dialog", { name: title });
  await review.getByRole("button", { name: action, exact: true }).click();
  return review;
}
async function editEvent(page: Page, title: string) {
  await chip(page, title).click();
  await page
    .getByRole("dialog", { name: title })
    .getByRole("button", { name: "Edit event" })
    .click();
  return editorOf(page, "Edit event");
}

test("an organizer invites guests and follows their answers", async ({
  page,
}) => {
  await open(page);
  const editor = await draft(page, "Launch review", [sam, ana]);
  await editor.getByLabel("Ajouter des invités").fill(lena);
  await editor.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(
    editor.getByRole("list", { name: "Liste des invités" }),
  ).toContainText(lena);
  await editor.getByRole("button", { name: `Retirer ${lena}` }).click();
  await expect(guestRow(editor, lena)).toHaveCount(0);
  const from = editor.getByLabel("Envoyer les invitations depuis");
  await expect(from.locator("option")).toHaveText([
    "you@example.test",
    "team@esuno.net",
  ]);
  await from.selectOption("team@esuno.net");
  await expect(editor.getByLabel("Reminder")).toBeDisabled();
  await editor.getByRole("button", { name: "Save" }).click();

  const review = page.getByRole("dialog", {
    name: "Envoyer les invitations ?",
  });
  await expect(review).toContainText("« Launch review »");
  await expect(review).toContainText(
    "Les messages sont envoyés depuis team@esuno.net à 2 invités. Esuno les transmet à votre serveur de messagerie et ne peut pas confirmer qu’ils arrivent.",
  );
  await expect(review.locator("dt")).toHaveText(["Invitation (2)"]);
  await expect(review.locator("dd li")).toHaveText([sam, ana]);
  await axe(page);
  await send(page, "Envoyer les invitations ?", "Envoyer les invitations");
  await expect(notice(page)).toHaveText(
    "Invitations transmises à votre serveur de messagerie pour 2 invités. La remise n’est pas confirmée.",
  );
  await expect(editor).toBeHidden();
  await expect(chip(page, "Launch review")).toBeFocused();

  const edit = await editEvent(page, "Launch review");
  await expect(edit).toContainText("Organisateur : team@esuno.net");
  await expect(guestRow(edit, sam)).toContainText("En attente");
  await expect(guestRow(edit, ana)).toContainText("En attente");
  await expect(edit.getByLabel("Reminder")).toBeDisabled();
  await expect(edit.getByLabel("Calendar")).toBeDisabled();
  // The synthetic guests answer one minute after their invitation.
  await page.clock.setFixedTime(later(2));
  await edit.getByRole("button", { name: "Actualiser les réponses" }).click();
  await expect(guestRow(edit, sam)).toContainText("Accepté");
  await expect(guestRow(edit, ana)).toContainText("Refusé");
  await expect(edit.locator(".cal-guests-summary")).toHaveText(
    "Accepté : 1, Refusé : 1",
  );
  await axe(page);
});

const folder = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Dossiers" })
    .getByRole("button", { name: new RegExp(`^${name}`) });
const product = (page: Page, name: "Mail" | "Calendar") =>
  page
    .getByRole("navigation", { name: "Products" })
    .getByRole("link", { name, exact: true });
/** Messages handed to the synthetic mailbox, read in the Sent folder. */
async function sent(page: Page) {
  await product(page, "Mail").click();
  await folder(page, "Envoyés").click();
  await expect(page.getByRole("heading", { name: "Envoyés" })).toBeVisible();
  await expect(
    page
      .locator(".thread-subject")
      .first()
      .or(page.getByText("Aucun message envoyé")),
  ).toBeVisible();
  return page.locator(".thread-subject");
}
/** The iCalendar attachment of each Sent message titled `subject`, by recipient. */
async function sentCalendars(page: Page, subject: string) {
  await sent(page);
  const ids = await page
    .locator("button.thread-open")
    .filter({ hasText: subject })
    .evaluateAll((rows) =>
      rows.map((row) =>
        row instanceof HTMLElement ? row.dataset["threadId"] : "",
      ),
    );
  const reader = page.getByRole("region", { name: "Volet de lecture" });
  const found = new Map<string, string[]>();
  const readAt = async (index: number): Promise<void> => {
    const id = ids[index];
    if (id === undefined) return;
    // Thread IDs stay put while the list refreshes; positions may not.
    const row = page.locator(`button.thread-open[data-thread-id="${id}"]`);
    await row.click();
    await expect(row).toHaveAttribute("aria-current", "true");
    const to = await reader.locator(".message-recipients").first().innerText();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      reader.getByRole("button", { name: /invite\.ics/ }).click(),
    ]);
    const text = await readFile(await download.path(), "utf8");
    found.set(to.replace(/^To /, ""), text.split("\r\n"));
    await readAt(index + 1);
  };
  await readAt(0);
  return found;
}
async function backToCalendar(page: Page) {
  await product(page, "Calendar").click();
  await expect(chip(page, "Design review")).toBeVisible();
}
async function invite(page: Page, title: string, guests: string[]) {
  const editor = await draft(page, title, guests);
  await editor.getByRole("button", { name: "Save" }).click();
  await send(page, "Envoyer les invitations ?", "Envoyer les invitations");
  await expect(notice(page)).toHaveText(
    /^Invitations transmises à votre serveur de messagerie/,
  );
}
const setFlag = (page: Page, name: string, value: string | null) =>
  page.evaluate(
    ([key, next]) => {
      if (next === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, next);
    },
    [name, value] as const,
  );

test("invitations are iTIP requests from the chosen address", async ({
  page,
}) => {
  await open(page);
  const editor = await draft(page, "Budget check", [sam]);
  await editor
    .getByLabel("Envoyer les invitations depuis")
    .selectOption("team@esuno.net");
  await editor.getByRole("button", { name: "Save" }).click();
  await send(page, "Envoyer les invitations ?", "Envoyer les invitations");
  await expect(notice(page)).toHaveText(
    "Invitations transmises à votre serveur de messagerie pour 1 invité. La remise n’est pas confirmée.",
  );
  await expect(await sent(page)).toHaveText(["Calendar invitation"]);
  const calendar = (await sentCalendars(page, "Calendar invitation")).get(sam);
  for (const line of [
    "METHOD:REQUEST",
    "SEQUENCE:0",
    "ORGANIZER:mailto:team@esuno.net",
    `ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:${sam}`,
    "SUMMARY:Budget check",
  ])
    expect(calendar).toContain(line);
});

test("updates reach kept guests, removed ones get a cancellation", async ({
  page,
}) => {
  await open(page);
  const editor = await draft(page, "Weekly sync", [sam, ana, lena]);
  await editor.getByLabel("Repeat").selectOption("weekly");
  await editor.getByRole("button", { name: "Save" }).click();
  await send(page, "Envoyer les invitations ?", "Envoyer les invitations");
  await expect(notice(page)).toHaveText(/pour 3 invités/);

  await page.clock.setFixedTime(later(2));
  let edit = await editEvent(page, "Weekly sync");
  await expect(guestRow(edit, sam)).toContainText("Accepté");
  // Sam declined a single occurrence of the series.
  await expect(guestRow(edit, sam)).toContainText(
    /Refusé le jeu\. 5 nov\., 14:00/,
  );
  await expect(guestRow(edit, lena)).toContainText("Peut-être");
  await edit.getByLabel("Title").fill("Weekly team sync");
  await edit.getByRole("button", { name: `Retirer ${ana}` }).click();
  await expect(edit).toContainText(`Retiré, recevra une annulation : ${ana}`);
  await addGuests(edit, "kim@example.test");
  await expect(guestRow(edit, "kim@example.test")).toContainText("À inviter");
  await edit.getByRole("button", { name: "Save" }).click();
  const review = page.getByRole("dialog", {
    name: "Envoyer les mises à jour ?",
  });
  await expect(review.locator("dt")).toHaveText([
    "Invitation (1)",
    "Invitation mise à jour (2)",
    "Annulation (1)",
  ]);
  await expect(review.locator("dd li")).toHaveText([
    "kim@example.test",
    sam,
    lena,
    ana,
  ]);
  await expect(review).toContainText(
    "Les modifications s’appliquent à toutes les occurrences.",
  );
  await expect(review).not.toContainText("répondre à nouveau");
  await send(page, "Envoyer les mises à jour ?", "Enregistrer et envoyer");
  await expect(notice(page)).toHaveText(
    "Mises à jour transmises à votre serveur de messagerie pour 4 invités. La remise n’est pas confirmée.",
  );
  // Every occurrence keeps the series; answers survive a new title.
  await expect(chip(page, "Weekly team sync")).toBeVisible();
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(chip(page, "Weekly team sync")).toBeVisible();
  await page.getByRole("button", { name: "Previous week" }).click();
  edit = await editEvent(page, "Weekly team sync");
  await expect(guestRow(edit, sam)).toContainText("Accepté");
  await expect(guestRow(edit, ana)).toHaveCount(0);

  // A new time asks everyone to answer again.
  await edit.getByLabel("Start time").fill("16:00");
  await edit.getByLabel("End time").fill("17:00");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(review).toContainText(
    "L’horaire ou la répétition a changé : les invités devront répondre à nouveau.",
  );
  await send(page, "Envoyer les mises à jour ?", "Enregistrer et envoyer");
  await expect(notice(page)).toHaveText(/^Mises à jour transmises/);
  edit = await editEvent(page, "Weekly team sync");
  await expect(guestRow(edit, sam)).toContainText("En attente");
  await page.keyboard.press("Escape");

  const cancellations = await sentCalendars(page, "Calendar cancellation");
  expect([...cancellations.keys()]).toEqual([ana]);
  const cancellation = cancellations.get(ana);
  expect(cancellation).toContain("METHOD:CANCEL");
  expect(cancellation).toContain("SEQUENCE:1");
  expect(cancellation).toContain(
    `ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:${ana}`,
  );
});

test("moving an event with guests is confirmed and sent as an update", async ({
  page,
}) => {
  await open(page);
  await invite(page, "Studio visit", [sam]);
  const event = chip(page, "Studio visit");
  const box = await event.boundingBox();
  if (!box) throw new Error("The event is not visible");
  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 34, { steps: 4 });
  await page.mouse.move(box.x + 20, box.y + 58, { steps: 4 });
  await page.mouse.up();
  const review = page.getByRole("dialog", {
    name: "Envoyer les mises à jour ?",
  });
  await expect(review.locator("dd li")).toHaveText([sam]);
  await expect(review).toContainText("répondre à nouveau");
  await review.getByRole("button", { name: "Retour" }).click();
  // Without confirmation nothing moved and nothing was sent.
  await expect(chip(page, "Studio visit")).toHaveAccessibleName(/14:00/);
  await expect(await sent(page)).toHaveText(["Calendar invitation"]);
});

test("cancelling an event notifies every guest, then removes it", async ({
  page,
}) => {
  await open(page);
  await invite(page, "Offsite", [sam, ana]);
  await chip(page, "Offsite").click();
  await page
    .getByRole("dialog", { name: "Offsite" })
    .getByRole("button", { name: "Delete event" })
    .click();
  const review = page.getByRole("dialog", {
    name: "Annuler l’événement pour tout le monde ?",
  });
  await expect(review).toContainText(
    "Une annulation est envoyée à 2 invités. L’événement est ensuite retiré de votre agenda. Cette action est irréversible.",
  );
  await expect(review.locator("dd li")).toHaveText([sam, ana]);
  await axe(page);
  await review
    .getByRole("button", {
      name: "Annuler l’événement et prévenir les invités",
    })
    .click();
  await expect(notice(page)).toHaveText(
    "Annulations transmises à votre serveur de messagerie pour 2 invités. La remise n’est pas confirmée.",
  );
  await expect(chip(page, "Offsite")).toHaveCount(0);
  const subjects = await sent(page);
  await expect(
    subjects.filter({ hasText: "Calendar cancellation" }),
  ).toHaveCount(2);
});

/** A send the service refuses with `flag`: it shows `text` and goes back. */
async function refused(page: Page, flag: string, text: string) {
  await setFlag(page, "organizer-fixture-outcome", flag);
  const editor = await draft(page, `Refused ${flag}`, [sam]);
  await editor.getByRole("button", { name: "Save" }).click();
  const review = await send(
    page,
    "Envoyer les invitations ?",
    "Envoyer les invitations",
  );
  await expect(review.getByRole("alert")).toHaveText(text);
  await review.getByRole("button", { name: "Retour" }).click();
  await expect(editor.getByLabel("Title")).toHaveValue(`Refused ${flag}`);
  await editor.getByRole("button", { name: "Cancel" }).click();
}

test("refused, failed and uncertain sends stay explicit", async ({ page }) => {
  await open(page);
  // The mail server refuses one recipient: the others are still reported.
  let editor = await draft(page, "Partner call", [
    sam,
    "pat@bounce.example.test",
  ]);
  await editor.getByRole("button", { name: "Save" }).click();
  let review = await send(
    page,
    "Envoyer les invitations ?",
    "Envoyer les invitations",
  );
  const failure = review.getByRole("alert");
  await expect(failure.locator("p")).toHaveText(
    "Invitations transmises à votre serveur de messagerie pour 1 invité. La remise n’est pas confirmée.",
  );
  await expect(failure.locator("li")).toHaveText(
    "Non envoyé à pat@bounce.example.test : le serveur de messagerie a refusé le message.",
  );
  const close = review.getByRole("button", { name: "Fermer", exact: true });
  await expect(close).toBeFocused();
  await close.click();
  await expect(chip(page, "Partner call")).toBeVisible();

  // An unknown outcome is retried with the same request: sent once.
  await setFlag(page, "organizer-fixture-outcome", "uncertain");
  editor = await draft(page, "Retry check", [lena]);
  await editor.getByRole("button", { name: "Save" }).click();
  review = await send(
    page,
    "Envoyer les invitations ?",
    "Envoyer les invitations",
  );
  await expect(review.getByRole("status")).toHaveText(
    "Esuno n’a pas pu confirmer l’envoi des messages. Vous pouvez réessayer sans risque : chaque invité reçoit cette modification au plus une fois.",
  );
  await setFlag(page, "organizer-fixture-outcome", null);
  await review.getByRole("button", { name: "Réessayer" }).click();
  await expect(notice(page)).toHaveText(
    "Invitations transmises à votre serveur de messagerie pour 1 invité. La remise n’est pas confirmée.",
  );

  // A send the service has not finished is checked by its operation.
  await setFlag(page, "organizer-fixture-outcome", "pending");
  editor = await draft(page, "Pending check", [ana]);
  await editor.getByRole("button", { name: "Save" }).click();
  review = await send(
    page,
    "Envoyer les invitations ?",
    "Envoyer les invitations",
  );
  await expect(review.getByRole("status")).toHaveText(
    "L’événement est enregistré, mais l’envoi n’est pas encore terminé. Vérifiez à nouveau l’état dans un instant.",
  );
  await expect(editor).toBeHidden();
  await setFlag(page, "organizer-fixture-outcome", null);
  await review.getByRole("button", { name: "Vérifier l’état" }).click();
  await expect(notice(page)).toHaveText(
    /^Invitations transmises .* pour 1 invité/,
  );

  // Refusals send nothing and return to the editor.
  await refused(
    page,
    "forbidden",
    "Vous ne pouvez pas envoyer depuis cette adresse ni modifier cet agenda. Rien n’a été envoyé.",
  );
  await refused(
    page,
    "conflict",
    "L’événement a été modifié ailleurs, ou une modification précédente est encore en cours d’envoi. Rien n’a été envoyé. Fermez cette fenêtre et rouvrez l’événement.",
  );
  await setFlag(page, "organizer-fixture-outcome", null);

  // An address removed after it was chosen is refused by the service.
  editor = await draft(page, "Revoked sender", [sam]);
  await editor
    .getByLabel("Envoyer les invitations depuis")
    .selectOption("team@esuno.net");
  await setFlag(page, "address-fixture-items", "[]");
  await editor.getByRole("button", { name: "Save" }).click();
  review = await send(
    page,
    "Envoyer les invitations ?",
    "Envoyer les invitations",
  );
  await expect(review.getByRole("alert")).toContainText(
    "Vous ne pouvez pas envoyer depuis cette adresse",
  );
  await review.getByRole("button", { name: "Retour" }).click();
  await editor.getByRole("button", { name: "Cancel" }).click();

  const subjects = await sent(page);
  await expect(subjects.filter({ hasText: "Calendar invitation" })).toHaveCount(
    3,
  );
});

test("an earlier send is checked again from the event's guest list", async ({
  page,
}) => {
  await open(page);
  await setFlag(page, "organizer-fixture-outcome", "pending");
  const editor = await draft(page, "Supplier sync", [
    sam,
    "pat@bounce.example.test",
  ]);
  await editor.getByRole("button", { name: "Save" }).click();
  const review = await send(
    page,
    "Envoyer les invitations ?",
    "Envoyer les invitations",
  );
  await expect(review.getByRole("status")).toContainText(
    "l’envoi n’est pas encore terminé",
  );
  await setFlag(page, "organizer-fixture-outcome", null);
  await review.getByRole("button", { name: "Fermer", exact: true }).click();
  const edit = await editEvent(page, "Supplier sync");
  await expect(edit).toContainText(
    "Une modification précédente est encore en cours d’envoi aux invités.",
  );
  await expect(edit.getByRole("button", { name: "Save" })).toBeDisabled();
  await edit.getByRole("button", { name: "Vérifier l’état" }).click();
  const found = edit.getByRole("alert");
  await expect(found.locator("p")).toHaveText(
    "La modification précédente a été envoyée, sauf à ces invités :",
  );
  await expect(found.locator("li")).toHaveText(
    "Non envoyé à pat@bounce.example.test : le serveur de messagerie a refusé le message.",
  );
  await expect(edit.getByRole("button", { name: "Save" })).toBeEnabled();
  await expect(guestRow(edit, sam)).toContainText("En attente");
});

test("unreadable guest lists block saving until they load", async ({
  page,
}) => {
  await open(page);
  await invite(page, "Board prep", [sam]);
  await setFlag(page, "organizer-fixture-status", "unavailable");
  const edit = await editEvent(page, "Board prep");
  await expect(edit.getByRole("alert")).toContainText(
    "Impossible de charger les invités de cet événement : il ne peut pas encore être enregistré.",
  );
  await expect(edit.getByRole("button", { name: "Save" })).toBeDisabled();
  await expect(edit.locator(".cal-editor-block")).toHaveText(
    "Impossible de charger les invités.",
  );
  // Ctrl + Enter does not save either: the change would lose the guests.
  await edit.getByLabel("Title").fill("Board prep moved");
  await edit.getByLabel("Title").press("Control+Enter");
  await expect(edit).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Envoyer les mises à jour ?" }),
  ).toHaveCount(0);
  await setFlag(page, "organizer-fixture-status", null);
  await edit.getByRole("button", { name: "Réessayer" }).click();
  await expect(guestRow(edit, sam)).toContainText("En attente");
  await expect(edit.getByRole("button", { name: "Save" })).toBeEnabled();
});

test("answers from unverified senders are listed but not counted", async ({
  page,
}) => {
  await open(page);
  const eve = "eve@unverified.example.test";
  await invite(page, "Vendor demo", [eve]);
  await page.clock.setFixedTime(later(2));
  const edit = await editEvent(page, "Vendor demo");
  await expect(guestRow(edit, eve)).toContainText("En attente");
  await edit.getByRole("button", { name: "Cancel" }).click();
  // The list of unverified answers is read again every minute.
  const banner = page.locator(".cal-banner-info");
  await expect(banner).toContainText(
    "1 réponse d’invité n’a pas pu être vérifiée et n’est pas comptée.",
    { timeout: 90_000 },
  );
  await banner.getByRole("button", { name: "Consulter" }).click();
  const review = page.getByRole("dialog", {
    name: "Réponses d’invités non vérifiées",
  });
  await expect(review.locator(".cal-replies li")).toHaveText(
    `${eve} a répondu « Accepté » à « Vendor demo ». Non comptée : Esuno n’a pas pu confirmer qui l’a envoyée.`,
  );
  await axe(page);
});

test("plain events stay plain and existing ones cannot gain guests", async ({
  page,
}) => {
  await open(page);
  const edit = await editEvent(page, "Lunch with Sam");
  await expect(edit).toContainText(
    "Les invités ne peuvent être ajoutés qu’à la création d’un événement. Pour inviter des personnes, créez un nouvel événement avec elles.",
  );
  await expect(edit.getByLabel("Ajouter des invités")).toHaveCount(0);
  await edit.getByLabel("Title").fill("Lunch with Sam and Ana");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(notice(page)).toHaveText("Event saved");
  await expect(
    page.getByRole("dialog", { name: "Envoyer les mises à jour ?" }),
  ).toHaveCount(0);
});

test("signing out drops the previous session's guests and addresses", async ({
  page,
}) => {
  await open(page);
  await invite(page, "Private review", [sam]);
  const edit = await editEvent(page, "Private review");
  await expect(guestRow(edit, sam)).toContainText("En attente");
  await edit.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  // The next session sees other addresses and an unreadable guest list:
  // nothing of the previous one may come from the browser's memory.
  await setFlag(page, "address-fixture-items", "[]");
  await setFlag(page, "organizer-fixture-status", "unavailable");
  await page.getByLabel("Adresse e-mail").fill("you@example.test");
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill("synthetic-password");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Boîte de réception" })).toBeVisible();
  await backToCalendar(page);
  // A failed check is reported, never shown as "no unverified answers".
  const banner = page.locator(".cal-banner", {
    hasText:
      "Agenda n’a pas pu rechercher les réponses d’invités non vérifiées.",
  });
  await expect(banner.getByRole("button", { name: "Réessayer" })).toBeVisible();
  const again = await editEvent(page, "Private review");
  await expect(again.getByRole("alert")).toContainText(
    "Impossible de charger les invités de cet événement",
  );
  await expect(guestRow(again, sam)).toHaveCount(0);
  await again.getByRole("button", { name: "Cancel" }).click();
  const fresh = await draft(page, "Next session", [ana]);
  await expect(
    fresh.getByLabel("Envoyer les invitations depuis").locator("option"),
  ).toHaveText(["you@example.test"]);
});

test("guests are managed from the keyboard", async ({ page }) => {
  await open(page);
  await page.keyboard.press("c");
  const editor = editorOf(page, "New event");
  await expect(editor.getByLabel("Title")).toBeFocused();
  await page.keyboard.type("Keyboard review");
  await editor.getByLabel("Ajouter des invités").focus();
  await page.keyboard.type(`${sam}; ${ana}`);
  await page.keyboard.press("Enter");
  // Enter adds guests; it does not submit the form.
  await expect(
    editor.getByRole("list", { name: "Liste des invités" }).locator("li"),
  ).toHaveCount(2);
  await page.keyboard.type("not-an-address");
  await page.keyboard.press("Enter");
  await expect(editor.getByRole("alert")).toHaveText(
    "« not-an-address » n’est pas une adresse e-mail valide.",
  );
  await page.keyboard.press("Control+a");
  await page.keyboard.type("you@example.test");
  await page.keyboard.press("Enter");
  await expect(editor.getByRole("alert")).toHaveText(
    "Vous êtes l’organisateur, pas un invité.",
  );
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await editor.getByRole("button", { name: `Retirer ${ana}` }).focus();
  await page.keyboard.press("Enter");
  await expect(guestRow(editor, ana)).toHaveCount(0);
  await page.keyboard.press("Control+Enter");
  const review = page.getByRole("dialog", {
    name: "Envoyer les invitations ?",
  });
  await expect(review.locator("dd li")).toHaveText([sam]);
  await page.keyboard.press("Escape");
  await expect(review).toBeHidden();
  await expect(guestRow(editor, sam)).toBeVisible();
  await editor.getByLabel("Title").focus();
  await page.keyboard.press("Control+Enter");
  // The confirmation starts on its action, so Enter sends.
  await expect(
    review.getByRole("button", { name: "Envoyer les invitations" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(notice(page)).toHaveText(
    /^Invitations transmises .* pour 1 invité/,
  );
});

test.describe("on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("guests and the confirmation fit the screen", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: /^Create( C)?$/ }).click();
    const editor = editorOf(page, "New event");
    await editor.getByLabel("Title").fill("Phone review");
    await addGuests(
      editor,
      `${sam}, a-very-long-guest-address@partner.example.test`,
    );
    const remove = editor.getByRole("button", { name: `Retirer ${sam}` });
    const box = await remove.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await axe(page);
    await editor.getByRole("button", { name: "Save" }).click();
    const review = page.getByRole("dialog", {
      name: "Envoyer les invitations ?",
    });
    const action = review.getByRole("button", {
      name: "Envoyer les invitations",
    });
    await expect(action).toBeInViewport();
    await axe(page);
    await action.click();
    await expect(notice(page)).toHaveText(
      /^Invitations transmises .* pour 2 invités/,
    );
  });
});

test("production bundle excludes the synthetic organizer", async () => {
  const dir = "apps/web/dist/assets";
  const scripts = await Promise.all(
    (await readdir(dir))
      .filter((file) => file.endsWith(".js"))
      .map((file) => readFile(join(dir, file), "utf8")),
  );
  const bundle = scripts.join("\n");
  expect(bundle).not.toContain("organizer-fixture-outcome");
  expect(bundle).not.toContain("bounce.example.test");
  expect(bundle).toContain("/invitations/organize");
  expect(bundle).toContain("/invitations/organized/status");
});
