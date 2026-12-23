import { test, expect, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

const mapTab = (page: Page) => page.locator('.mobile-toolbar-tab[data-tab="map"]');
const mapTop = (page: Page) => page.evaluate(() => document.querySelector('.map-panel')!.getBoundingClientRect().top);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('motkarta_preloader_seen', 'true');
    localStorage.setItem('motkarta_onboarded', 'true');
  });
  await page.goto('/');
  await mapTab(page).waitFor({ timeout: 15000 });
});

test('the map tab scrolls back up to the map instead of opening the list when scrolled down', async ({ page }) => {
  await page.evaluate(() => window.scrollTo(0, 2500));
  await expect.poll(() => mapTop(page)).toBeLessThan(-1000);
  await mapTab(page).click();
  await expect.poll(() => mapTop(page)).toBeGreaterThan(-10);
  await expect(mapTab(page)).toHaveAttribute('data-shows', 'list'); // still on the map, list not opened
  // A second tap, now at the map, opens the list as before.
  await mapTab(page).click();
  await expect(mapTab(page)).toHaveAttribute('data-shows', 'map');
});

test('leaving the list from the map tab lands on the map, not the old scroll position', async ({ page }) => {
  await page.evaluate(() => window.scrollTo(0, 2500));
  await expect.poll(() => mapTop(page)).toBeLessThan(-1000);
  // Open the list while scrolled down (the toggle button works from anywhere).
  await page.locator('.floating-view-toggle-btn').click();
  await expect(mapTab(page)).toHaveAttribute('data-shows', 'map');
  await mapTab(page).click();
  await expect(mapTab(page)).toHaveAttribute('data-shows', 'list');
  await expect.poll(() => mapTop(page)).toBeGreaterThan(-10);
});
