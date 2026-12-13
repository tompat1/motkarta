import { expect, test } from "@playwright/test";

test.describe("Resizable Concierge dock", () => {
  test.beforeEach(async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) <= 768, "Side docking is a desktop interaction");
    await page.addInitScript(() => {
      window.localStorage.setItem("motkarta_preloader_seen", "true");
      window.localStorage.setItem("motkarta_onboarded", "true");
      window.localStorage.removeItem("motkarta_concierge_dock_position");
      window.localStorage.removeItem("motkarta_concierge_dock_sizes");
    });
    await page.route("**/api/concierge", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          query: "quiet coffee",
          answer: "Two calm coffee places match your request.",
          intro: "Two calm coffee places match your request.",
          cards: [],
          recommendedPlaces: [],
          source: "test",
          totalSearchSpace: 2,
          status: "ok",
          structuredFilters: {},
          schemaVersion: "concierge-response-v1",
          corpusVersion: "test-corpus",
          modelVersion: "test-model",
          promptVersion: "test-prompt",
          retrievalMode: "lexical",
          synthesisMode: "template",
          diagnostics: { fallbackReasons: [], candidateCount: 2, timingsMs: {}, ranking: [] },
        }),
      });
    });

    await page.goto("/");
    const searchInput = page.locator("#desktop-discovery-search");
    await expect(searchInput).toBeVisible({ timeout: 15_000 });
    await searchInput.fill("quiet coffee");
    await searchInput.press("Enter");
    await expect(page.getByTestId("concierge-floating-dock")).toBeVisible({ timeout: 10_000 });
  });

  test("docks to every supported edge, resizes, minimizes, and closes", async ({ page }) => {
    const dock = page.getByTestId("concierge-floating-dock");
    const resizeHandle = page.getByTestId("concierge-dock-resize-handle");

    await expect(dock).toHaveAttribute("data-dock-position", "bottom");
    const initialBottomBox = await dock.boundingBox();
    expect(initialBottomBox).not.toBeNull();
    expect(Math.abs((initialBottomBox?.y ?? 0) + (initialBottomBox?.height ?? 0) - (page.viewportSize()?.height ?? 0))).toBeLessThan(20);

    await resizeHandle.focus();
    await resizeHandle.press("ArrowUp");
    const tallerBottomBox = await dock.boundingBox();
    expect((tallerBottomBox?.height ?? 0)).toBeGreaterThan((initialBottomBox?.height ?? 0) + 10);

    await page.getByTestId("concierge-dock-left").click();
    await expect(dock).toHaveAttribute("data-dock-position", "left");
    const leftBox = await dock.boundingBox();
    expect(leftBox?.x).toBeLessThan(24);

    const handleBox = await resizeHandle.boundingBox();
    expect(handleBox).not.toBeNull();
    await page.mouse.move((handleBox?.x ?? 0) + 5, (handleBox?.y ?? 0) + 40);
    await page.mouse.down();
    await page.mouse.move((handleBox?.x ?? 0) + 85, (handleBox?.y ?? 0) + 40, { steps: 4 });
    await page.mouse.up();
    const widerLeftBox = await dock.boundingBox();
    expect((widerLeftBox?.width ?? 0)).toBeGreaterThan((leftBox?.width ?? 0) + 50);

    await page.getByTestId("concierge-dock-right").click();
    await expect(dock).toHaveAttribute("data-dock-position", "right");
    const rightBox = await dock.boundingBox();
    expect(Math.abs((rightBox?.x ?? 0) + (rightBox?.width ?? 0) - (page.viewportSize()?.width ?? 0))).toBeLessThan(24);

    const minimizeButton = dock.locator(".concierge-floating-dock-btn");
    await minimizeButton.click();
    await expect(dock).toHaveClass(/is-minimized/);
    await expect(dock.locator(".concierge-floating-dock-body")).toHaveCount(0);
    await minimizeButton.click();
    await expect(dock).not.toHaveClass(/is-minimized/);

    await page.getByTestId("concierge-dock-bottom").click();
    await expect(dock).toHaveAttribute("data-dock-position", "bottom");

    const feedbackButtons = dock.locator(".concierge-feedback-actions .feedback-btn");
    await expect(feedbackButtons).toHaveCount(2);
    await expect(feedbackButtons.first()).toHaveCSS("align-items", "center");
    await expect(feedbackButtons.first()).toHaveCSS("gap", "6px");
    const firstFeedbackBox = await feedbackButtons.first().boundingBox();
    const secondFeedbackBox = await feedbackButtons.last().boundingBox();
    expect(Math.abs((firstFeedbackBox?.height ?? 0) - (secondFeedbackBox?.height ?? 0))).toBeLessThan(1);

    await page.getByTestId("concierge-session-close-btn").click();
    await expect(dock).toHaveCount(0);
  });
});

test.describe("Mobile Concierge dock", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("shows clickable top-5 places without distanceKm, fits viewport, and minimizes on tap", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("motkarta_preloader_seen", "true");
      window.localStorage.setItem("motkarta_onboarded", "true");
    });

    await page.route("**/api/concierge", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          query: "Bästa pizzan",
          answer: "Här är 250 bekräftade pizza-ställen. Topp 5 visas nedan.",
          intro: "Här är 250 bekräftade pizza-ställen. Topp 5 visas nedan.",
          cards: [
            { id: 1, name: "Omnipollos Hatt", area: "Södermalm", kind: "Restaurant", whyItMatches: "Surdegspizza", badges: [] },
            { id: 2, name: "Meno Male", area: "Vasastan", kind: "Restaurant", whyItMatches: "Napolitansk pizza", badges: [] },
            { id: 3, name: "800 Grader", area: "Vasastan", kind: "Restaurant", whyItMatches: "Sliceshop", badges: [] },
          ],
          recommendedPlaces: [],
          source: "test",
          totalSearchSpace: 250,
          status: "ok",
          structuredFilters: {},
          schemaVersion: "concierge-response-v1",
          corpusVersion: "test-corpus",
          modelVersion: "test-model",
          promptVersion: "test-prompt",
          retrievalMode: "lexical",
          synthesisMode: "template",
          diagnostics: { fallbackReasons: [], candidateCount: 3, timingsMs: {}, ranking: [] },
        }),
      });
    });

    await page.goto("/");
    const searchInput = page.locator("#desktop-discovery-search");
    await expect(searchInput).toBeVisible({ timeout: 15_000 });
    await searchInput.fill("Bästa pizzan");
    await searchInput.press("Enter");

    const dock = page.getByTestId("concierge-floating-dock");
    await expect(dock).toBeVisible({ timeout: 10_000 });

    // Dock must fit horizontally inside 390px viewport and not swallow the full height
    const box = await dock.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(391);
    expect(box!.height).toBeLessThanOrEqual(844 * 0.6);

    // Clickable top list must render even without distanceKm
    const topList = page.getByTestId("concierge-compact-top-list");
    await expect(topList).toBeVisible();
    const firstBtn = topList.locator("button").first();
    await expect(firstBtn).toContainText("Omnipollos Hatt");

    // Clicking a place auto-minimizes the Concierge dock on mobile
    await firstBtn.click();
    await expect(dock).toHaveClass(/is-minimized/);
  });
});
