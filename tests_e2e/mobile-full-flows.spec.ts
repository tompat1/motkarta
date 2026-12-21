import { test, expect } from "@playwright/test";

test.describe("Mobile Full User Flows", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("motkarta_preloader_seen", "true");
      window.localStorage.setItem("motkarta_onboarded", "true");
    });
  });

  test("1. Initial mobile page render", async ({ page }) => {
    await page.goto("/");

    // Verify main brand logo / nav elements
    const logo = page.locator("header .brand-logo");
    await expect(logo).toBeVisible();

    // Verify search bar is visible and >= 16px to prevent iOS Safari auto-zoom on focus
    const searchInput = page.locator('input[aria-label*="Sök"], input[aria-label*="Search"]').first();
    await expect(searchInput).toBeVisible();
    const searchFontSize = await searchInput.evaluate((el) => parseFloat(window.getComputedStyle(el).fontSize));
    expect(searchFontSize).toBeGreaterThanOrEqual(16);

    // Verify bottom app toolbar fits cleanly inside the mobile viewport without cropping
    const bottomToolbar = page.locator(".mobile-app-toolbar");
    await expect(bottomToolbar).toBeVisible();
    const toolbarBox = await bottomToolbar.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { bottom: r.bottom, right: r.right, height: r.height, vh: window.innerHeight, vw: window.innerWidth };
    });
    expect(toolbarBox.height).toBeGreaterThanOrEqual(60);
    expect(toolbarBox.bottom).toBeLessThanOrEqual(toolbarBox.vh + 1);
    expect(toolbarBox.right).toBeLessThanOrEqual(toolbarBox.vw + 1);

    // Verify workspace mobile header controls bar
    const mobileHeaderBar = page.locator(".mobile-results-header-bar");
    await expect(mobileHeaderBar).toBeVisible();

    // Verify counter heading
    const counter = page.locator(".mobile-results-count");
    await expect(counter).toContainText(/på kartan|ställen i vyn|i listan|ställen/i);
  });

  test("2. Mobile search flow & clear query", async ({ page }) => {
    await page.goto("/");

    const searchInput = page.locator('#desktop-discovery-search, input[aria-label*="Sök"]').first();
    await searchInput.scrollIntoViewIfNeeded();
    await expect(searchInput).toBeVisible();
    await searchInput.fill("Solkant");
    await expect(searchInput).toHaveValue("Solkant");

    // Verify autocomplete box appears
    const autocompleteBox = page.locator(".search-autocomplete-box");
    await expect(autocompleteBox).toBeVisible({ timeout: 5000 });

    // Verify search clear button appears
    const clearBtn = page.locator(".search-clear-btn").first();
    await expect(clearBtn).toBeVisible();

    // Clear search
    await clearBtn.click();
    await expect(searchInput).toHaveValue("");
  });

  test("3. Mobile filter chips & cuisine bottom sheet", async ({ page }) => {
    await page.goto("/");

    // Click establishment filter pill (e.g. Bageri)
    const bageriPill = page.locator('.mobile-type-filters button, .chip-row button', { hasText: /bageri/i }).first();
    await expect(bageriPill).toBeVisible();
    await bageriPill.click();

    // Open Cuisine Filter Bottom Sheet
    const filterBtn = page.locator(".quick-filter-pill", { hasText: /filter/i }).first();
    await expect(filterBtn).toBeVisible();
    await filterBtn.click();

    // Verify filter sheet title
    const sheetTitle = page.locator("#filter-sheet-title");
    await expect(sheetTitle).toBeVisible();

    // Close bottom sheet
    const applyBtn = page.locator(".filter-apply-btn");
    await expect(applyBtn).toBeVisible({ timeout: 10000 });
    await applyBtn.click();
    await expect(sheetTitle).not.toBeVisible({ timeout: 10000 });
  });

  test("4. Mobile map/list view toggle", async ({ page }) => {
    await page.goto("/");

    const viewToggleBtn = page.locator(".floating-view-toggle-btn");
    await expect(viewToggleBtn).toBeVisible();

    // Toggle to List view
    await viewToggleBtn.click();

    // Verify mobile place card list container appears
    const cardList = page.locator(".mobile-place-card-list");
    await expect(cardList).toBeVisible();

    // Toggle back to Map view
    await viewToggleBtn.click();
    await expect(cardList).not.toBeVisible();
  });

  test("4a. First list opening owns vertical scrolling and locks the background", async ({ page }, testInfo) => {
    await page.goto("/");

    const viewToggleBtn = page.locator(".floating-view-toggle-btn");
    const listScroller = page.locator(".mobile-bottom-sheet-body");
    await expect(viewToggleBtn).toBeVisible();

    const backgroundScrollBeforeOpen = await page.evaluate(() => window.scrollY);
    await viewToggleBtn.click();

    await expect(listScroller).toBeVisible();
    await expect(page.locator("body")).toHaveClass(/is-mobile-list-open/);
    await expect.poll(async () => listScroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    await expect.poll(async () => listScroller.evaluate((element) => getComputedStyle(element).touchAction)).toContain("pan-y");

    if (testInfo.project.name === "mobile-safari") {
      // Playwright's mobile WebKit driver cannot synthesize mouse-wheel input.
      await listScroller.evaluate((element) => element.scrollBy({ top: 500 }));
    } else {
      const scrollerBox = await listScroller.boundingBox();
      expect(scrollerBox).not.toBeNull();
      await page.mouse.move(scrollerBox!.x + scrollerBox!.width / 2, scrollerBox!.y + scrollerBox!.height * 0.7);
      await page.mouse.wheel(0, 500);
    }

    await expect.poll(async () => listScroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(backgroundScrollBeforeOpen);

    await viewToggleBtn.click();
    await expect(page.locator("body")).not.toHaveClass(/is-mobile-list-open/);
    expect(await page.evaluate(() => window.scrollY)).toBe(backgroundScrollBeforeOpen);
  });

  test("4b. Bottom toolbar Map tab always switches from list view to map view", async ({ page }) => {
    await page.goto("/");

    const viewToggleBtn = page.locator(".floating-view-toggle-btn");
    const cardList = page.locator(".mobile-place-card-list");
    const mapTab = page.locator('.mobile-toolbar-tab[data-tab="map"]');

    await viewToggleBtn.click();
    await expect(cardList).toBeVisible();

    await mapTab.click();
    await expect(cardList).not.toBeVisible();
    await expect(page.locator(".map-panel")).not.toHaveClass(/mobile-view-hidden/);
    await expect(mapTab).toHaveClass(/is-active/);
  });

  test("4c. Bottom toolbar Map tab hides all open overlays, cards, and toggles pure map view", async ({ page }) => {
    await page.goto("/");

    const mapTab = page.locator('.mobile-toolbar-tab[data-tab="map"]');
    const bottomSheet = page.locator(".mobile-bottom-sheet");

    // 1. Open list view first
    const viewToggleBtn = page.locator(".floating-view-toggle-btn");
    await viewToggleBtn.click();
    await expect(bottomSheet).toHaveClass(/is-expanded/);

    // 2. Tapping Map button collapses list to the count bar and shows map
    await mapTab.click();
    await expect(bottomSheet).not.toHaveClass(/is-expanded/);
    await expect(bottomSheet).not.toHaveClass(/is-hidden/);
    await expect(page.locator(".mobile-results-count")).toContainText(/ställen|places/);
    await expect(page.locator(".mobile-results-count")).not.toContainText(/Visa lista|Show list/);
    // The floating "Visa lista" pill is gone: the Map tab itself now offers the list.
    await expect(page.locator(".mobile-restore-sheet-pill")).toHaveCount(0);
    await expect(mapTab).toHaveAttribute("data-shows", "list");
    await expect(mapTab).toContainText(/Lista|List/);

    // 3. Tapping the tab again opens the list, and the tab flips back to Map
    await mapTab.click();
    await expect(bottomSheet).not.toHaveClass(/is-hidden/);
    await expect(bottomSheet).toHaveClass(/is-expanded/);
    await expect(mapTab).toHaveAttribute("data-shows", "map");
    await expect(mapTab).toContainText(/Kartan|Map/);
    await expect(mapTab).toHaveClass(/is-active/);

    // ...and once more returns to the map
    await mapTab.click();
    await expect(bottomSheet).not.toHaveClass(/is-expanded/);
    await expect(mapTab).toHaveAttribute("data-shows", "list");

    // 5. When place slide-up is active on map, Map button closes it immediately
    await mapTab.click();
    const firstCard = page.locator(".mobile-photo-card").first();
    await expect(firstCard).toBeVisible({ timeout: 10000 });
    const cardTitle = firstCard.locator("h2").first();
    if (await cardTitle.isVisible()) {
      await cardTitle.click();
    } else {
      await firstCard.click();
    }
    const detailSheet = page.locator(".place-detail-sheet");
    await expect(detailSheet).toBeVisible({ timeout: 10000 });
    const viewOnMapBtn = page.locator(".place-detail-primary-cta");
    await expect(viewOnMapBtn).toBeVisible({ timeout: 10000 });
    await viewOnMapBtn.click();
    await expect(detailSheet).not.toBeVisible({ timeout: 10000 });

    const slideUp = page.locator(".mobile-place-slide-up");
    await expect(slideUp).toBeVisible({ timeout: 10000 });

    // Tapping Map button closes the slide-up card and shows clean map
    await mapTab.click();
    await expect(slideUp).not.toBeVisible();
    await expect(bottomSheet).not.toHaveClass(/is-expanded/);
  });

  test("5. Mobile place detail sheet flow", async ({ page }) => {
    await page.goto("/");

    // Switch to list view to access place cards directly
    const viewToggleBtn = page.locator(".floating-view-toggle-btn");
    await viewToggleBtn.click();

    // Click first photo card in mobile list (target heading or card body for reliable click in mobile WebKit)
    const firstCard = page.locator(".mobile-photo-card").first();
    await expect(firstCard).toBeVisible();
    const cardTitle = firstCard.locator("h2").first();
    if (await cardTitle.isVisible()) {
      await cardTitle.click();
    } else {
      await firstCard.click();
    }

    // Verify PlaceDetailSheet opens
    const detailSheet = page.locator(".place-detail-sheet");
    await expect(detailSheet).toBeVisible({ timeout: 10000 });

    // Close detail sheet
    const closeBtn = page.locator(".place-detail-back-btn");
    await expect(closeBtn).toBeVisible({ timeout: 10000 });
    await closeBtn.click();
    await expect(detailSheet).not.toBeVisible({ timeout: 10000 });
  });

  test("5b. Mobile place detail 'View on Map' centers and opens popup", async ({ page }) => {
    page.on("console", (msg) => console.log("PAGE LOG:", msg.text()));
    await page.goto("/");

    // Switch to list view
    const viewToggleBtn = page.locator(".floating-view-toggle-btn");
    await viewToggleBtn.click();

    // Click first photo card in mobile list
    const firstCard = page.locator(".mobile-photo-card").first();
    await expect(firstCard).toBeVisible({ timeout: 10000 });
    const cardTitle = firstCard.locator("h2").first();
    const expectedName = (await cardTitle.textContent())?.trim() || "";
    if (await cardTitle.isVisible()) {
      await cardTitle.click();
    } else {
      await firstCard.click();
    }

    // Verify PlaceDetailSheet opens
    const detailSheet = page.locator(".place-detail-sheet");
    await expect(detailSheet).toBeVisible({ timeout: 10000 });

    // Click "VISA PÅ KARTAN" CTA
    const viewOnMapBtn = page.locator(".place-detail-primary-cta");
    await expect(viewOnMapBtn).toBeVisible();
    await viewOnMapBtn.click();

    // Detail sheet should close
    await expect(detailSheet).not.toBeVisible({ timeout: 10000 });

    // Map panel should be visible
    const mapPanel = page.locator(".map-panel");
    await expect(mapPanel).toBeVisible({ timeout: 10000 });

    // Active marker and slide-up card should be visible and match selected venue
    const activeMarker = page.locator(".motkarta-map-marker.active");
    await expect(activeMarker).toBeVisible({ timeout: 10000 });

    const slideUp = page.locator(".mobile-place-slide-up");
    await expect(slideUp).toBeVisible({ timeout: 10000 });
    await expect(page.locator("article.map-card")).toBeHidden();
    if (expectedName) {
      await expect(slideUp).toContainText(expectedName);
    }

    await slideUp.locator(".mobile-slide-up-primary-btn, .mobile-slide-up-content").first().click();
    await expect(page.locator(".place-detail-sheet-overlay")).toBeVisible({ timeout: 10000 });
  });

  test("5c. Mobile place detail 'View on Map' centers and focuses distant venue (Bun Meat Bun)", async ({ page }) => {
    await page.goto("/");

    // Search for Bun Meat Bun
    const searchInput = page.locator('input[aria-label*="Sök"], input[aria-label*="Search"]').first();
    await expect(searchInput).toBeVisible({ timeout: 10000 });
    await searchInput.fill("Bun Meat Bun");

    // Select suggestion in dropdown
    const suggestion = page.locator('button, [role="button"], li', { hasText: /^Bun Meat Bun/i }).first();
    await expect(suggestion).toBeVisible({ timeout: 10000 });
    await suggestion.click();

    // Open detail sheet from slide-up
    const slideUp = page.locator(".mobile-place-slide-up");
    await expect(slideUp).toBeVisible({ timeout: 10000 });
    await slideUp.locator(".mobile-slide-up-content").click();

    // VIEW ON MAP stays enabled inside the full-screen detail sheet so tapping it
    // closes the sheet and focuses the venue in map view; GET DIRECTIONS remains selectable too.
    const detailSheet = page.locator(".place-detail-sheet");
    await expect(detailSheet).toBeVisible({ timeout: 10000 });
    const viewOnMapBtn = page.locator(".place-detail-primary-cta");
    await expect(viewOnMapBtn).toBeVisible({ timeout: 10000 });
    await expect(viewOnMapBtn).toBeEnabled();
    const directionsLink = page.locator(".place-detail-directions-cta");
    await expect(directionsLink).toBeVisible({ timeout: 10000 });
    await expect(directionsLink).toHaveAttribute("href", /google\.com\/maps|maps\.apple\.com/i);

    // Click VIEW ON MAP -> closes detail sheet and focuses active marker in Farsta Strand
    await viewOnMapBtn.click();
    await expect(detailSheet).not.toBeVisible({ timeout: 10000 });
    const activeMarker = page.locator(".motkarta-map-marker.active");
    await expect(activeMarker).toBeVisible({ timeout: 10000 });
    await expect(slideUp).toBeVisible({ timeout: 10000 });
    await expect(slideUp).toContainText(/Bun Meat Bun/i);
  });

  test("6. Device sync modal flow", async ({ page }) => {
    await page.goto("/");

    // Open hamburger menu drawer and click Synka enheter
    const menuBtn = page.locator(".mobile-hamburger-btn");
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();

    const syncBtn = page.locator(".mobile-menu-action-btn", { hasText: /synka|sync/i }).first();
    await expect(syncBtn).toBeVisible();
    await syncBtn.click();

    // Verify SyncDevicesModal opens
    const modalTitle = page.locator(".sync-modal-title");
    await expect(modalTitle).toBeVisible();

    // Switch to "Mata in kod" tab
    const enterTab = page.locator(".sync-modal-tab", { hasText: /mata in kod|enter code/i });
    await expect(enterTab).toBeVisible();
    await enterTab.click();

    const codeInput = page.locator(".sync-code-input");
    await expect(codeInput).toBeVisible();

    // Type code into input
    await codeInput.fill("ABC123");
    await expect(codeInput).toHaveValue("ABC123");

    // Close modal
    const closeBtn = page.locator(".sync-modal-close");
    await closeBtn.click();
    await expect(modalTitle).not.toBeVisible();
  });

  test("7. Mobile Hamburger Menu drawer flow", async ({ page }) => {
    await page.goto("/");

    // Open hamburger menu
    const menuBtn = page.locator(".mobile-hamburger-btn");
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();

    // Verify menu drawer renders
    const drawer = page.locator(".mobile-menu-drawer");
    await expect(drawer).toBeVisible();

    // Test language toggle inside drawer
    const langBtn = page.locator(".mobile-menu-lang-row .lang-toggle-btn");
    await expect(langBtn).toBeVisible();
    await langBtn.click();

    // Close menu drawer
    const closeBtn = page.locator(".mobile-menu-close");
    await closeBtn.click();
    await expect(drawer).not.toBeVisible();
  });

  test("8. Mobile black panel view toggle (list/map)", async ({ page }) => {
    await page.goto("/");

    const viewToggleBtn = page.locator(".mobile-controls-bar .is-action-view-toggle, .floating-view-toggle-btn").first();
    await expect(viewToggleBtn).toBeVisible({ timeout: 10000 });

    // Test view toggle click
    await viewToggleBtn.click();
    const cardList = page.locator(".mobile-place-card-list");
    await expect(cardList).toBeVisible({ timeout: 10000 });
  });

  test("9. Bakery map marker has transparent background without rectangular artifact", async ({ page }) => {
    await page.goto("/");

    // Filter to Bakery
    const bageriPill = page.locator('.mobile-type-filters button, .chip-row button', { hasText: /bageri/i }).first();
    await expect(bageriPill).toBeVisible();
    await bageriPill.click();

    // Zoom into map to uncluster
    const zoomInBtn = page.locator('.map-control-btn', { hasText: '+' }).first();
    if (await zoomInBtn.isVisible()) {
      await zoomInBtn.click();
      await page.waitForTimeout(200);
      await zoomInBtn.click();
      await page.waitForTimeout(200);
      await zoomInBtn.click();
    }

    const bakeryMarker = page.locator('.motkarta-map-marker.kind-bakery').first();
    await expect(bakeryMarker).toBeVisible({ timeout: 10000 });

    const markerBg = await bakeryMarker.evaluate((el) => window.getComputedStyle(el).backgroundColor);
    expect(markerBg).toBe("rgba(0, 0, 0, 0)");
  });

  test("10. Specialty coffee map marker renders custom takeaway cup icon", async ({ page }) => {
    await page.goto("/");

    // Filter to Specialty coffee
    const coffeePill = page.locator('.mobile-type-filters button, .chip-row button', { hasText: /specialty coffee/i }).first();
    await expect(coffeePill).toBeVisible();
    await coffeePill.click();

    // Zoom into map to uncluster
    const zoomInBtn = page.locator('.map-control-btn', { hasText: '+' }).first();
    if (await zoomInBtn.isVisible()) {
      await zoomInBtn.click();
      await page.waitForTimeout(200);
      await zoomInBtn.click();
      await page.waitForTimeout(200);
      await zoomInBtn.click();
    }

    const specialtyMarker = page.locator('.motkarta-map-marker.kind-specialty-coffee').first();
    await expect(specialtyMarker).toBeVisible({ timeout: 10000 });

    const svgPath = specialtyMarker.locator("svg path").first();
    await expect(svgPath).toBeVisible();
    const dAttr = await svgPath.getAttribute("d");
    expect(dAttr).toContain("M94 54");
  });

  test("11. Upload photo from device in superpower modal", async ({ page }) => {
    await page.goto("/");

    // Open "+" contribute FAB on mobile to reveal superpower chip buttons
    const contributeFab = page.locator(".mobile-contribute-fab");
    await expect(contributeFab).toBeVisible();
    await contributeFab.click();
    await expect(contributeFab).toHaveClass(/is-active/);

    // Open photo modal via superpower chip button inside FAB menu
    const photoChip = page.locator('.mobile-contribute-fab-menu .superpower-chip-btn', { hasText: /foto/i });
    await expect(photoChip).toBeVisible();
    await photoChip.click();

    // Verify modal appears
    const modal = page.locator('.superpower-modal-card');
    await expect(modal).toBeVisible();
    await expect(modal.locator('h3')).toContainText(/lägg till foto/i);

    // Verify source toggle buttons are visible
    const deviceTab = modal.locator('.superpower-tab-btn', { hasText: /från enhet/i });
    const urlTab = modal.locator('.superpower-tab-btn', { hasText: /bild-url/i });
    await expect(deviceTab).toBeVisible();
    await expect(urlTab).toBeVisible();
    await expect(deviceTab).toHaveClass(/is-active/);

    // Verify dropzone is visible
    const dropzone = modal.locator('.superpower-dropzone');
    await expect(dropzone).toBeVisible();

    // Upload a test image from device via file input
    const fileInput = modal.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "croissant.png",
      mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
    });

    // Verify preview card appears with filename and thumbnail
    const previewCard = modal.locator('.superpower-photo-preview-card');
    await expect(previewCard).toBeVisible();
    await expect(previewCard).toContainText("croissant.png");
    await expect(previewCard.locator('img.superpower-preview-thumbnail')).toBeVisible();

    // Enter caption
    const captionInput = modal.locator('input[placeholder*="t.ex."]');
    await captionInput.fill("Färskgräddad croissant");

    // Screenshot the modal with uploaded image preview
    await modal.screenshot({ path: "test-results/device-photo-modal-preview.png" });

    // Submit the photo
    const submitBtn = modal.locator('.superpower-submit-btn');
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    // Verify modal closes
    await expect(modal).not.toBeVisible();
  });

  test("12. Search and select place in add photo modal dropdown", async ({ page }) => {
    await page.goto("/");

    // Open "+" contribute FAB on mobile to reveal superpower chip buttons
    const contributeFab = page.locator(".mobile-contribute-fab");
    await expect(contributeFab).toBeVisible();
    await contributeFab.click();
    await expect(contributeFab).toHaveClass(/is-active/);

    // Open photo modal via superpower chip button inside FAB menu
    const photoChip = page.locator('.mobile-contribute-fab-menu .superpower-chip-btn', { hasText: /foto/i });
    await expect(photoChip).toBeVisible();
    await photoChip.click();

    // Verify modal appears
    const modal = page.locator('.superpower-modal-card');
    await expect(modal).toBeVisible();

    // Verify searchable place select is present
    const placeInput = modal.locator('[data-testid="searchable-place-input"]');
    await expect(placeInput).toBeVisible();

    // Click input to open dropdown and initiate search
    await placeInput.click();
    const dropdown = modal.locator('[data-testid="searchable-place-dropdown"]');
    await expect(dropdown).toBeVisible();

    // Type query to search for Solkant
    await placeInput.fill("Solkant");
    const solkantOption = dropdown.locator('.searchable-place-option', { hasText: /Solkant/i }).first();
    await expect(solkantOption).toBeVisible();

    // Capture screenshot of the filtered dropdown
    await modal.screenshot({ path: "test-results/searchable-place-select-dropdown.png" });

    // Select Solkant
    await solkantOption.click();

    // Dropdown closes and input reflects selected place
    await expect(dropdown).not.toBeVisible();
    await expect(placeInput).toHaveValue(/Solkant/);
  });

  test("13. Add new place with website and photo upload in superpower modal", async ({ page }) => {
    await page.goto("/");

    // Open "+" contribute FAB on mobile to reveal superpower chip buttons
    const contributeFab = page.locator(".mobile-contribute-fab");
    await expect(contributeFab).toBeVisible();
    await contributeFab.click();
    await expect(contributeFab).toHaveClass(/is-active/);

    // Open add place modal via superpower chip button inside FAB menu
    const addPlaceChip = page.locator('.mobile-contribute-fab-menu .superpower-chip-btn', { hasText: /nytt ställe/i });
    await expect(addPlaceChip).toBeVisible();
    await addPlaceChip.click();

    // Verify modal appears
    const modal = page.locator('.superpower-modal-card');
    await expect(modal).toBeVisible();
    await expect(modal.locator('h3')).toContainText(/lägg till nytt ställe/i);

    // Verify new website input exists
    const websiteInput = modal.locator('[data-testid="add-place-website-input"]');
    await expect(websiteInput).toBeVisible();

    // Fill in place name and website
    const nameInput = modal.locator('input[placeholder*="Oaxen"]').first();
    await nameInput.fill("Belgobaren City Test");
    await websiteInput.fill("https://www.belgobaren.se");

    // Verify photo upload section exists
    const dropzone = modal.locator('[data-testid="add-place-dropzone"]');
    await expect(dropzone).toBeVisible();

    // Upload test photo from device
    const fileInput = modal.locator('[data-testid="add-place-file-input"]');
    await fileInput.setInputFiles({
      name: "belgobaren.png",
      mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
    });

    // Verify photo preview card appears
    const previewCard = modal.locator('.superpower-photo-preview-card');
    await expect(previewCard).toBeVisible();
    await expect(previewCard).toContainText("belgobaren.png");

    // Enter caption
    const captionInput = modal.locator('[data-testid="add-place-caption-input"]');
    await expect(captionInput).toBeVisible();
    await captionInput.fill("Belgisk öl & frites");

    // Scroll preview card into view and capture screenshot
    await previewCard.scrollIntoViewIfNeeded();
    await modal.screenshot({ path: "test-results/add-place-website-photo-modal.png" });

    // Submit new place
    const submitBtn = modal.locator('.superpower-submit-btn');
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    // Verify modal closes
    await expect(modal).not.toBeVisible();

    // Verify thank-you star toast banner appears with review notice
    const toast = page.locator('[data-testid="place-added-toast"]');
    await expect(toast).toBeVisible();
    await expect(toast).toContainText("⭐");
    await expect(toast).toContainText(/tack för ditt bidrag/i);
    await expect(toast).toContainText(/granskas/i);

    // Verify mobile view switches to map and map-panel is visible
    const mapPanel = page.locator('.map-panel');
    await expect(mapPanel).toBeVisible();
    await expect(mapPanel).not.toHaveClass(/mobile-view-hidden/);

    // Verify new place is active and visible on map (map-card or slide-up)
    const placeTitle = page.locator('.map-card-head h2, .leaflet-popup-content strong, .mobile-slide-up-title');
    await expect(placeTitle.filter({ hasText: "Belgobaren City Test" }).first()).toBeVisible({ timeout: 10000 });

    // Capture screenshot of place added toast & focused map
    await page.screenshot({ path: "test-results/place-added-toast-and-map.png" });
  });

  test("12. Duplicate place detection blocks submission and shows warning", async ({ page }) => {
    await page.goto("/");

    // Open "+" contribute FAB on mobile to reveal superpower chip buttons
    const contributeFab = page.locator(".mobile-contribute-fab");
    await expect(contributeFab).toBeVisible();
    await contributeFab.click();
    await expect(contributeFab).toHaveClass(/is-active/);

    // Open add place modal via superpower chip button inside FAB menu
    const addPlaceChip = page.locator('.mobile-contribute-fab-menu .superpower-chip-btn', { hasText: /nytt ställe/i });
    await expect(addPlaceChip).toBeVisible();
    await addPlaceChip.click();

    const modal = page.locator('.superpower-modal-card');
    await expect(modal).toBeVisible();

    // Type existing place name (e.g. "Café Pascal" with or without accents)
    const nameInput = modal.locator('input[placeholder*="Oaxen"]').first();
    await nameInput.fill("Cafe Pascal");

    // Verify duplicate warning appears
    const warning = modal.locator('[data-testid="duplicate-warning"]');
    await expect(warning).toBeVisible();
    await expect(warning).toContainText(/finns redan i kartan/i);

    // Verify submit button is disabled
    const submitBtn = modal.locator('.superpower-submit-btn');
    await expect(submitBtn).toBeDisabled();
    await expect(submitBtn).toContainText(/dubblett/i);

    // Capture screenshot of duplicate warning in modal
    await modal.screenshot({ path: "test-results/duplicate-place-warning.png" });

    // Change to a non-existing unique name
    await nameInput.fill("Unikt Nytt Café 2026");
    await expect(warning).not.toBeVisible();
    await expect(submitBtn).toBeEnabled();
  });
});


