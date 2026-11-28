import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function checkAxe(page: Page) {
  const result = await new AxeBuilder({ page }).analyze();
  expect(
    result.violations.filter(
      (violation) =>
        violation.impact === "critical" || violation.impact === "serious",
    ),
  ).toEqual([]);
}
const item = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

const themes: ("light" | "dark")[] = ["light", "dark"];
for (const theme of themes) {
  test(`${theme}: navigation, vues et accessibilité de Drive`, async ({
    page,
  }) => {
    await page.addInitScript(() =>
      localStorage.setItem("opensuite-theme", "system"),
    );
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/drive");
    await expect(
      page.getByRole("heading", { name: "Mon Drive" }),
    ).toBeVisible();
    await checkAxe(page);
    await page.getByRole("button", { name: "Grille" }).click();
    await expect(page.getByRole("button", { name: "Grille" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await item(page, "Projets, dossier").dblclick();
    await expect(page).toHaveURL(/dossier=projects/);
    await expect(item(page, "Idées.txt, fichier")).toBeVisible();
    await page.goBack();
    await expect(item(page, "Projets, dossier")).toBeVisible();
    await page
      .getByRole("navigation", { name: "Navigation Drive" })
      .getByRole("button", { name: "Partagés avec moi" })
      .click();
    await expect(
      item(page, "Feuille de route partagée.txt, fichier"),
    ).toBeVisible();
    await page
      .getByRole("navigation", { name: "Navigation Drive" })
      .getByRole("button", { name: "Corbeille" })
      .click();
    await expect(page.getByText("La corbeille est vide")).toBeVisible();
    await checkAxe(page);
  });
}

test("créer, importer, renommer, mettre à la corbeille et annuler", async ({
  page,
}) => {
  await page.goto("/drive");
  // Creating needs the listing: a shortcut pressed while it loads does nothing.
  await expect(item(page, "Photos, dossier")).toBeVisible();
  await page.keyboard.press("Shift+F");
  await page.getByLabel("Nom", { exact: true }).fill("Design");
  await page.getByRole("button", { name: "Créer" }).click();
  await expect(item(page, "Design, dossier")).toBeVisible();
  await page.getByLabel("Choisir des fichiers à importer").setInputFiles({
    name: "note.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("bonjour"),
  });
  await expect(page.getByText(/1\s+fichier importé/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByRole("region", { name: "Importations" }),
  ).toContainText("note.txt");
  await item(page, "note.txt, fichier").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Renommer" }).click();
  await page.getByLabel("Nom", { exact: true }).fill("note finale.txt");
  await page.keyboard.press("Enter");
  await expect(item(page, "note finale.txt, fichier")).toBeVisible();
  await item(page, "note finale.txt, fichier").click();
  await page
    .getByRole("toolbar", { name: /1\s+élément sélectionné/ })
    .getByRole("button", { name: "Placer dans la corbeille" })
    .click();
  await expect(item(page, "note finale.txt, fichier")).toHaveCount(0);
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(item(page, "note finale.txt, fichier")).toBeVisible();
});

test("recherche dans tout Drive et filtre par type", async ({ page }) => {
  await page.goto("/drive");
  await page.getByLabel("Rechercher dans Drive").fill("foret");
  await expect(
    page.getByRole("heading", { name: "Résultats pour « foret »" }),
  ).toBeVisible();
  await expect(item(page, "Forêt.png, fichier")).toBeVisible();
  await page.getByLabel("Rechercher dans Drive").fill("");
  await page.getByRole("button", { name: "Type" }).click();
  await page.getByRole("menuitemradio", { name: "PDF" }).click();
  await expect(item(page, "Bienvenue dans Drive.pdf, fichier")).toBeVisible();
  await expect(item(page, "Projets, dossier")).toHaveCount(0);
});

/** A touch held for `hold` ms on an item, through the DevTools protocol. */
async function touch(page: Page, name: string, hold: number) {
  const cdp = await page.context().newCDPSession(page);
  const box = await item(page, name).boundingBox();
  if (!box) throw new Error(`${name} is not visible`);
  const point = { x: box.x + 40, y: box.y + box.height / 2 };
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [point],
  });
  await page.waitForTimeout(hold);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

test.describe("téléphone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("appui long pour sélectionner, feuille d’actions et navigation du bas", async ({
    page,
  }) => {
    await page.goto("/drive");
    await expect(
      page.getByRole("navigation", { name: "Sections de Drive" }),
    ).toBeVisible();
    await touch(page, "Photos, dossier", 700);
    await expect(page.getByText(/1\s+sélectionné/)).toBeVisible();
    await expect(item(page, "Photos, dossier")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByRole("button", { name: "Désélectionner" }).tap();
    await item(page, "Photos, dossier").tap();
    await expect(page).toHaveURL(/dossier=photos/);
    await page
      .getByRole("button", { name: "Plus d’actions pour Forêt.png" })
      .tap();
    const sheet = page.getByRole("dialog", { name: "Forêt.png" });
    await expect(
      sheet.getByRole("menuitem", { name: "Renommer" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page
      .getByRole("navigation", { name: "Sections de Drive" })
      .getByRole("button", { name: "Récents" })
      .tap();
    await expect(page.getByRole("heading", { name: "Récents" })).toBeVisible();
    await checkAxe(page);
  });

  test("le bouton Nouveau ouvre une feuille avec la prise de photo", async ({
    page,
  }) => {
    await page.goto("/drive");
    await page.locator(".shell-fab").tap();
    const sheet = page.getByRole("dialog", { name: "Nouveau" });
    await expect(
      sheet.getByRole("menuitem", { name: "Prendre une photo" }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Prendre une photo à importer"),
    ).toHaveAttribute("capture", "environment");
  });
});
