import { test, expect } from "@playwright/test";

const suggestions = [
  { placeId: 7, name: "Mamadou", type: "Restaurant", district: "Södermalm", website: "https://mamadou.se", value: "120–210 kr",
    reason: "only 6 prices", sourceUrl: "https://mamadou.se/meny", amountCount: 6 },
  { placeId: 8, name: "New Bowl Center", type: "Restaurant", district: "Kungsholmen", website: "https://newbowl.se", value: "390–480 kr",
    reason: "$$$: check it is the food menu", sourceUrl: "https://www.newbowl.se/priser", amountCount: 11 },
];

test("Pris saknas lists price suggestions and records accept, level and reject decisions", async ({ page }, testInfo) => {
  const decisions: Array<{ placeId: number; action: string; level?: number }> = [];
  await page.addInitScript(() => {
    localStorage.setItem("motkarta_preloader_seen", "true");
    localStorage.setItem("motkarta_onboarded", "true");
  });
  await page.route("**/api/admin/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/session")) return route.fulfill({ json: { admin: true, authMode: "token" } });
    if (url.pathname.endsWith("/schema")) return route.fulfill({ json: { ready: true, baseSchemaReady: true, missing: [] } });
    if (url.pathname.endsWith("/price-suggestions")) {
      if (route.request().method() === "POST") {
        decisions.push(route.request().postDataJSON());
        return route.fulfill({ json: { success: true } });
      }
      return route.fulfill({ json: { suggestions, unpricedCount: 1382 } });
    }
    if (url.pathname.endsWith("/candidates")) return route.fulfill({ json: { candidates: [] } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/admin");
  await page.getByRole("button", { name: "Pris saknas", exact: true }).click();
  const rows = page.locator(".admin-price-review-row");
  await expect(rows).toHaveCount(2);
  await expect(page.locator(".admin-price-review-summary")).toContainText("2 prisförslag");
  await expect(page.locator(".admin-price-review-summary")).toContainText("1382 platser saknar pris");
  const mamadou = rows.filter({ hasText: "Mamadou" });
  await expect(mamadou.locator(".admin-price-review-value")).toContainText("$$ 120–210 kr");
  await expect(mamadou.getByRole("link", { name: /Öppna menyn/ })).toHaveAttribute("href", "https://mamadou.se/meny");

  // Filter by reason.
  const groups = page.locator(".admin-price-review-groups");
  await groups.getByRole("button", { name: /Högt pris/ }).click();
  await expect(rows).toHaveCount(1);
  await groups.getByRole("button", { name: /^Alla/ }).click();
  await page.screenshot({ path: testInfo.outputPath("admin-price-review.png"), fullPage: true });

  await mamadou.getByRole("button", { name: "Godkänn 120–210 kr" }).click();
  await expect(rows).toHaveCount(1);
  await rows.filter({ hasText: "New Bowl Center" }).getByRole("button", { name: "$", exact: true }).click();
  await expect(rows).toHaveCount(0);
  await expect(page.locator(".admin-price-review-summary")).toContainText("2 klara nu");
  expect(decisions).toEqual([{ placeId: 7, action: "accept" }, { placeId: 8, action: "set_level", level: 1 }]);
});
