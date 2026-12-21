import { expect, test } from "@playwright/test";

// Admin adds a place that is not on the map, sees the map and source checks,
// and lands it at the top of Fresh picks with the "Färskt tips" pill.
test.describe("Admin add-and-fast-track", () => {
  test.skip(({ isMobile }) => isMobile, "desktop flow; mobile opens the same window from the + menu");

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("motkarta_preloader_seen", "true");
      localStorage.setItem("motkarta_onboarded", "true");
    });
    // Local Vite has no /api/cms writer; accept the pin save.
    await page.route("**/api/cms", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, source: "dev" }) })
        : route.continue(),
    );
  });

  test("checks map and sources, then creates and pins a new place", async ({ page }) => {
    await page.goto("/");
    await page.locator(".superpower-chip-btn.is-admin:visible").first().click();

    const picker = page.locator('[data-testid="searchable-place-input"]');
    await picker.click();
    await picker.fill("Sankt Paul Bageri");
    await page.locator(".searchable-place-add-new").click();

    const check = page.locator(".fresh-add-check");
    await expect(check).toContainText(/Inte på kartan ännu/);
    await expect(check).toContainText("White Guide");
    await expect(check).toContainText("Husa Guide");
    await expect(check).toContainText(/blir Handplockat/);

    await page.locator("#fresh-add-address").fill("Sankt Paulsgatan 19");
    await page.locator(".fresh-add-lookup").click();
    await expect(page.locator(".pin-picker-marker")).toHaveCount(1);
    await expect(page.locator("#fresh-add-area")).toHaveValue("Södermalm");
    await page.locator(".fresh-add-kinds button", { hasText: "Bageri" }).click();

    await page.locator(".fresh-place-add .superpower-submit-btn").click();
    await expect(page.locator(".fresh-picks-pins li", { hasText: "Sankt Paul Bageri" })).toContainText(/45 d kvar/);

    await page.locator("button.icon-btn", { hasText: "✕" }).first().click();
    await page.getByRole("button", { name: /^Färska tips$/ }).first().click();
    const row = page.locator(".place", { hasText: "Sankt Paul Bageri" }).first();
    await expect(row).toContainText(/Motkarta-redaktionen · tipsat/i);
  });

  test("an existing place is offered for fast-track instead of a duplicate", async ({ page }) => {
    await page.goto("/");
    await page.locator(".superpower-chip-btn.is-admin:visible").first().click();
    await page.locator(".fresh-pick-add-new").click();
    await page.locator("#fresh-add-name").fill("Frantzén");
    const match = page.locator(".fresh-add-matches li", { hasText: "Frantzén" });
    await expect(match).toContainText(/samma namn/);
    await expect(page.locator(".fresh-place-add .superpower-submit-btn")).toBeDisabled();
    await match.getByRole("button", { name: /Snabbspåra det/ }).click();
    await expect(page.locator(".fresh-picks-pins li", { hasText: "Frantzén" })).toBeVisible();
  });
});
