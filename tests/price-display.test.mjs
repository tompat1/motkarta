import assert from 'node:assert/strict';
import test from 'node:test';
import { knownPriceLevel, placePriceDisplay, priceDisplay } from '../lib/price-display.ts';
import { placePriceLevelForScoring, relevanceScore } from '../lib/scoring.ts';
import { priceFact } from '../src/app/place-card-facts.ts';

test('price symbols use explicit tiers or average SEK amounts; unknown remains unknown', () => {
  for (const symbol of ['$', '$$', '$$$', '$$$$']) assert.deepEqual(priceDisplay(symbol), { symbol });
  assert.equal(priceDisplay('145 SEK').symbol, '$');
  assert.equal(priceDisplay('100–700').symbol, '$$$');
  assert.equal(priceDisplay('950').symbol, '$$$$');
  for (const value of [undefined, '', 'unknown', '4', '400–100', '$$$$$']) assert.equal(priceDisplay(value), null);
});

test('a stored price level shows when there is no price text; unknown stays unknown', () => {
  assert.deepEqual(placePriceDisplay({ sourcePriceLevel: 3 }), { symbol: '$$$' });
  assert.equal(placePriceDisplay({ priceSEK: '125–595 kr', sourcePriceLevel: 1 }).amount, '125–595 SEK'); // text wins
  for (const level of [null, undefined, 0, 5, 2.5]) assert.equal(placePriceDisplay({ sourcePriceLevel: level }), null);
  assert.equal(knownPriceLevel('2'), null);
  assert.equal(priceFact({ sourcePriceLevel: 2 }, 'sv').label, '$$');
  assert.equal(priceFact({ sourcePriceLevel: null }, 'sv').label, 'Pris okänt');
});

test('the price preference ignores unknown prices instead of treating them as "$$" or 0', () => {
  const base = { id: 1, name: 'X', kind: 'Restaurant', area: 'Södermalm', tags: [], note: '', evidenceLabel: '',
    ratingAverage: 4.1, reliableRatingCount: 0, reviewCount: 0, categoryMeanRating: 4.1, categoryPopularityRaw: 0,
    localPopularityPercentile: 0.5, mainstreamExposure: 0, ageDays: 0, daysSinceFreshEvidence: 0, x: 0, y: 0,
    evidence: {}, engagement: {} };
  assert.equal(placePriceLevelForScoring({ priceLevel: 2, sourcePriceLevel: null }), null); // D1 default
  assert.equal(placePriceLevelForScoring({ priceLevel: 0 }), null); // static unknown
  assert.equal(placePriceLevelForScoring({ priceLevel: 2, sourcePriceLevel: 3 }), 3);
  assert.equal(placePriceLevelForScoring({ priceLevel: 4 }), 4);

  const wants = { priceLevel: 2 };
  const unknownD1 = relevanceScore({ ...base, priceLevel: 2, sourcePriceLevel: null }, wants);
  const knownMatch = relevanceScore({ ...base, priceLevel: 2, sourcePriceLevel: 2 }, wants);
  const noPreference = relevanceScore({ ...base, priceLevel: 2, sourcePriceLevel: null });
  assert.equal(unknownD1, noPreference);
  assert.ok(knownMatch > unknownD1);
});
