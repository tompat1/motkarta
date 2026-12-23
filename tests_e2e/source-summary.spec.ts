import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const catalog = JSON.parse(readFileSync('public/data/places.json', 'utf8')).places;
const portal = catalog.find((place: { name: string }) => place.name === 'Portal');
const single = { ...catalog[0], id: 910002, name: 'One source venue', tags: ['Allt om Mat'], sourceFacts: [], evidenceLabel: '',
  sourceName: '', latitude: 59.30, longitude: 18.09 };

test.use({ viewport: { width: 390, height: 844 } });

test('a place with six sources shows "6 källor" on its card and a ranked source summary', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('motkarta_preloader_seen', 'true');
    localStorage.setItem('motkarta_onboarded', 'true');
  });
  const places = [portal, single];
  await page.route('**/data/places.json', (route) => route.fulfill({ json: { places } }));
  await page.route('**/api/places**', (route) => route.fulfill({ json: { places } }));
  await page.route('**/api/photos**', (route) => route.fulfill({ json: { source: 'd1', photos: [] } }));
  await page.goto('/');
  await page.locator('.floating-view-toggle-btn').click({ timeout: 15000 });

  const portalCard = page.locator('.mobile-photo-card').filter({ hasText: 'Portal' });
  await expect(portalCard.locator('.source-count-chip')).toHaveText(/6 källor/);
  await expect(portalCard.locator('.verified-source-more-badge')).toHaveCount(0); // the chip carries the count
  const singleCard = page.locator('.mobile-photo-card').filter({ hasText: 'One source venue' });
  await expect(singleCard.locator('.source-count-chip')).toHaveCount(0);
  await expect(singleCard.locator('.verified-source-pill')).toHaveText(/Allt om Mat/);

  await portalCard.click();
  const summary = page.locator('.source-summary');
  await expect(summary.locator('.source-summary-title')).toHaveText('Utvald av 6 oberoende källor');
  const names = summary.locator('.source-summary-name');
  await expect(names).toHaveText(['White Guide', 'Husa Guide', 'Allt om Mat']);
  await summary.getByRole('button', { name: 'Visa alla 6' }).click();
  await expect(names).toHaveText(['White Guide', 'Husa Guide', 'Allt om Mat', 'Sveriges Bästa', 'Visit Stockholm', 'Thatsup']);
  await expect(summary.locator('a').first()).toHaveAttribute('href', 'https://whiteguide.com');
});

test('the Fresh pick pill sits above the name and opens the Fresh picks list', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('motkarta_preloader_seen', 'true');
    localStorage.setItem('motkarta_onboarded', 'true');
  });
  const places = [portal, single];
  await page.route('**/data/places.json', (route) => route.fulfill({ json: { places } }));
  await page.route('**/api/places**', (route) => route.fulfill({ json: { places } }));
  await page.route('**/api/photos**', (route) => route.fulfill({ json: { source: 'd1', photos: [] } }));
  await page.goto('/');
  await page.locator('.floating-view-toggle-btn').click({ timeout: 15000 });
  await page.locator('.mobile-photo-card').filter({ hasText: 'Portal' }).click();

  const identity = page.locator('.place-detail-identity');
  const pill = identity.getByRole('button', { name: /Färskt tips/ });
  await expect(pill).toBeVisible();
  const pillBox = await pill.boundingBox();
  const titleBox = await identity.locator('.place-detail-title').boundingBox();
  expect(pillBox!.y).toBeLessThan(titleBox!.y);
  await expect(page.locator('.place-detail-fresh-pick')).toHaveCount(0);

  await pill.click();
  await expect(page.locator('.place-detail-identity')).toBeHidden();
  await expect(page.locator('.mobile-photo-card').filter({ hasText: 'Portal' })).toBeVisible();
  await expect(page.locator('.mobile-photo-card').filter({ hasText: 'One source venue' })).toHaveCount(0);
});
