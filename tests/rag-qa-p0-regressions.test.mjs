import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { VERSIONS } from '../lib/concierge/contracts.ts';
import { documentHash, placeFacts } from '../lib/concierge/facts.ts';
import { hydrateSemanticMatches } from '../lib/concierge/providers.ts';
import { retrieveAndSynthesize } from '../lib/concierge/response.ts';
import { fuseCandidates, lexicalCandidates } from '../lib/concierge/retrieval.ts';
import { applySynthesisOutput } from '../lib/concierge/synthesis.ts';
import { isProhibitedDomain, sanitizeExternalSearchQuery } from '../lib/concierge/web-search.ts';
import { processConciergeQuery, validateRequest } from '../functions/api/concierge.ts';

const rawCatalog = JSON.parse(fs.readFileSync(new URL('../public/data/places.json', import.meta.url), 'utf8'));
const livePlaces = Array.isArray(rawCatalog) ? rawCatalog : rawCatalog.places;

test('RAG-24: wrangler.toml activates owner-approved hybrid + constrained fast Llama 3.1 8B production RAG behind rate gate', () => {
  const wrangler = fs.readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(wrangler, /CONCIERGE_RETRIEVAL_MODE\s*=\s*"hybrid"/);
  assert.match(wrangler, /CONCIERGE_SYNTHESIS_MODE\s*=\s*"constrained"/);
  assert.match(wrangler, /CONCIERGE_SYNTHESIS_MODEL\s*=\s*"@cf\/meta\/llama-3\.1-8b-instruct-fast"/);
  assert.match(wrangler, /CONCIERGE_MIN_SIMILARITY\s*=\s*"0\.5"/);
  assert.match(wrangler, /CONCIERGE_DEADLINE_MS\s*=\s*"10000"/);
  assert.match(wrangler, /service\s*=\s*"motkarta-concierge-ai-gate"/);
});

test('RAG-02: resolveCatalogPlaceAnchor ignores generic transit nouns and short 2-letter venue names like An', async () => {
  const { resolveCatalogPlaceAnchor } = await import('../lib/concierge/geography.ts');
  const shortPlace = { id: 9999, name: 'An', kind: 'Restaurant', area: 'Södermalm', latitude: 59.315, longitude: 18.07 };
  assert.equal(resolveCatalogPlaceAnchor('restaurang nära tunnelbanan', [shortPlace]), null);
  assert.equal(resolveCatalogPlaceAnchor('coffee near public transport', [shortPlace]), null);
});

test('RAG-02: hydrateSemanticMatches enforces explicit radius, anchor exclusion, and geoExtreme fusion parity', async () => {
  // Slussen is at (59.3204, 18.0721). Create one venue 150m away and one 3.5km away.
  const nearSlussen = {
    id: 9001, name: 'Slussen Bar', kind: 'Restaurant', area: 'Södermalm', cuisine: 'bar',
    latitude: 59.3195, longitude: 18.0725, tags: ['Bar', 'Pub'],
  };
  const farAway = {
    id: 9002, name: 'Far Vasastan Bar', kind: 'Restaurant', area: 'Vasastan', cuisine: 'bar',
    latitude: 59.3490, longitude: 18.0450, tags: ['Bar', 'Pub'],
  };
  const places = [nearSlussen, farAway];
  const makeMatch = async (p, score) => ({
    id: String(p.id),
    score,
    metadata: { corpusVersion: VERSIONS.corpus, documentHash: await documentHash(placeFacts(p).document), eligible: true },
  });

  // Even if farAway has higher vector similarity (0.99), explicit 500m radius MUST reject it!
  const hydrated = await hydrateSemanticMatches(
    'bar inom 500 m från Slussen',
    places,
    { language: 'sv' },
    { matches: [await makeMatch(farAway, 0.99), await makeMatch(nearSlussen, 0.72)] },
    0.5,
  );
  assert.deepEqual(hydrated.map((c) => c.place.id), [9001]);
  assert.ok(typeof hydrated[0].distanceKm === 'number' && hydrated[0].distanceKm <= 0.5);

  // Catalog anchor exclusion: "bar nära Drop Coffee" must exclude Drop Coffee itself
  const dropCoffee = {
    id: 9003, name: 'Drop Coffee', kind: 'Specialty coffee', area: 'Södermalm', cuisine: 'coffee',
    latitude: 59.3175, longitude: 18.0598, tags: ['Specialty coffee', 'Bar'],
  };
  const nearbyBar = {
    id: 9004, name: 'Mariatorget Wine Bar', kind: 'Restaurant', area: 'Södermalm', cuisine: 'bar',
    latitude: 59.3178, longitude: 18.0610, tags: ['Bar', 'Wine bar'],
  };
  const anchorHydrated = await hydrateSemanticMatches(
    'bar nära Drop Coffee',
    [dropCoffee, nearbyBar],
    { language: 'sv' },
    { matches: [await makeMatch(dropCoffee, 0.99), await makeMatch(nearbyBar, 0.8)] },
    0.5,
  );
  assert.deepEqual(anchorHydrated.map((c) => c.place.id), [9004]);

  // geoExtreme ordering survives fuseCandidates
  const lex = lexicalCandidates('nordligaste baren i Stockholm', places, { language: 'sv' });
  assert.equal(lex.length, 2, 'Both bars should match nordligaste baren i Stockholm');
  const fused = fuseCandidates(lex, [hydrated[0]], { geoExtreme: 'northernmost' });
  assert.equal(fused[0].place.id, 9002, 'Northernmost venue must remain #1 after RRF fusion');
});

test('RAG-03: foreign destination queries abstain with outside_stockholm while Stockholm venues with city names still match', () => {
  for (const query of ['best sushi in Tokyo', 'ramen i Kyoto', 'bistro in Paris', 'specialty coffee in Oslo']) {
    const res = retrieveAndSynthesize(query, livePlaces, { language: 'en' });
    assert.equal(res.status, 'clarification', `Expected clarification for "${query}"`);
    assert.equal(res.abstentionReason, 'outside_stockholm', `Expected outside_stockholm for "${query}"`);
    assert.equal(res.cards.length, 0, `Expected 0 cards for "${query}"`);
  }

  // Real Stockholm venues containing city names must still match!
  const tokyoSushi = retrieveAndSynthesize('Tokyo Sushi', livePlaces, { language: 'sv' });
  assert.equal(tokyoSushi.status, 'ok');
  assert.ok(tokyoSushi.cards.some((c) => /tokyo sushi/i.test(c.name)));

  const hongKong = retrieveAndSynthesize('Restaurang Hong Kong', livePlaces, { language: 'sv' });
  assert.equal(hongKong.status, 'ok');
  assert.ok(hongKong.cards.some((c) => /hong kong/i.test(c.name)));
});

test('RAG-04 & RAG-08: scorer version matches v1.2 and partial empty synthesis selections are explicitly flagged', () => {
  assert.equal(VERSIONS.scorer, 'transparent-scorer-v1.2');
  const sample = retrieveAndSynthesize('best Mexican tacos in Vasastan', livePlaces, { language: 'en' });
  const twoCard = { ...sample, cards: sample.cards.slice(0, 2) };
  const validFactId = twoCard.cards[0].citations.find((f) => ['cuisine', 'kind', 'area', 'dish', 'tags'].includes(f.field))?.id;
  assert.ok(validFactId);
  const partial = applySynthesisOutput(
    { response: { places: [{ placeId: twoCard.cards[0].id, factIds: [validFactId] }, { placeId: twoCard.cards[1].id, factIds: [] }] } },
    twoCard,
    'en',
  );
  assert.equal(partial.synthesisMode, 'constrained');
  assert.ok(partial.diagnostics.fallbackReasons.includes('synthesis_partial_template_fallback'));
});

test('RAG-05: external web search requires explicit opt-in, sanitizes PII/coords, and blocks unsafe URL protocols', async () => {
  assert.equal(validateRequest({ query: 'test', allowWebSearch: true }).context.allowWebSearch, true);
  assert.throws(() => validateRequest({ query: 'test', allowWebSearch: 'yes' }), /invalid_allow_web_search/);

  assert.equal(isProhibitedDomain('javascript:alert(1)'), true);
  assert.equal(isProhibitedDomain('data:text/html,<h1>x</h1>'), true);
  assert.equal(isProhibitedDomain('https://example.se/cafe'), false);

  const sanitized = sanitizeExternalSearchQuery('contact me@example.com at 59.3326, 18.0649 or +46 70 123 45 67 https://secret.test/x ramen');
  assert.doesNotMatch(sanitized, /me@example\.com|59\.3326|18\.0649|123 45 67|secret\.test/);
  assert.match(sanitized, /ramen/);

  // Without allowWebSearch: true, zero-result queries must NOT attach externalResults via outbound provider fetch
  const res = await processConciergeQuery(
    'nonexistent xyzzy cuisine',
    { ASSETS: { fetch: async () => Response.json({ places: livePlaces.slice(0, 10) }) } },
    { language: 'en' },
    false,
    'https://motkarta.test/api/concierge',
  );
  const body = await res.json();
  assert.equal(body.webSearch?.externalResults, undefined);
  assert.equal(typeof body.diagnostics.timingsMs.catalog, 'number');
});

test('RAG-18: failure recovery returns 503 when D1 visibility fails and falls back cleanly on semantic/synthesis outages', async () => {
  // 1. Both D1 join and visibility check fail -> MUST fail closed (503) rather than serving unverified ASSETS
  const brokenDb = {
    prepare() {
      return { async all() { throw new Error('D1 down'); } };
    },
  };
  const failClosedRes = await processConciergeQuery(
    'pizza',
    {
      DB: brokenDb,
      ASSETS: { fetch: async () => Response.json({ places: livePlaces.slice(0, 5) }) },
    },
    { language: 'sv' },
    false,
    'https://motkarta.test/api/concierge',
  );
  assert.equal(failClosedRes.status, 503);
  const failClosedBody = await failClosedRes.json();
  assert.equal(failClosedBody.status, 'unavailable');
  assert.equal(failClosedBody.abstentionReason, 'catalog_unavailable');
  assert.equal(failClosedBody.cards.length, 0);

  // 2. Semantic embedding failure + synthesis failure -> typed fallback with valid lexical/template cards
  const degradedRes = await processConciergeQuery(
    'best Mexican tacos in Vasastan',
    {
      ASSETS: { fetch: async () => Response.json({ places: livePlaces }) },
      AI: { run: async () => { throw new Error('Workers AI outage'); } },
      CONCIERGE_INDEX: { query: async () => ({ matches: [] }) },
      CONCIERGE_RETRIEVAL_MODE: 'hybrid',
      CONCIERGE_SYNTHESIS_MODE: 'constrained',
      CONCIERGE_MIN_SIMILARITY: '0.5',
    },
    { language: 'en' },
    true,
    'https://motkarta.test/api/concierge',
  );
  assert.equal(degradedRes.status, 200);
  const degradedBody = await degradedRes.json();
  assert.equal(degradedBody.status, 'ok');
  assert.equal(degradedBody.retrievalMode, 'lexical');
  assert.equal(degradedBody.synthesisMode, 'template');
  assert.ok(degradedBody.diagnostics.fallbackReasons.includes('semantic_unavailable'));
  assert.ok(degradedBody.cards.length > 0);
});

test('RAG-09/RAG-14: hydrateSemanticMatches resolves D1-ID places via static vectorId and vectorSourcePlace hash', async () => {
  const staticPlace = {
    id: 2269050038,
    name: 'The Border',
    kind: 'Restaurant',
    area: 'Vasastan',
    cuisine: 'mexican',
    tags: ['tacos', 'mexican'],
    chainStatus: 'independent',
    latitude: 59.342,
    longitude: 18.034,
  };
  const staticHash = await documentHash(placeFacts(staticPlace).document);
  const d1MergedPlace = {
    ...staticPlace,
    id: 42, // D1 auto-increment ID differs from static public/Vectorize ID
    tags: ['tacos', 'mexican', 'd1-extra-tag'], // D1-merged tags alter live facts.document hash
    vectorId: staticPlace.id,
    vectorSourcePlace: staticPlace,
  };

  const hydrated = await hydrateSemanticMatches(
    'Mexican tacos in Vasastan',
    [d1MergedPlace],
    { language: 'en' },
    { matches: [{ id: String(staticPlace.id), score: 0.82, metadata: { corpusVersion: VERSIONS.corpus, documentHash: staticHash, eligible: true, area: 'vasastan' } }] },
    0.5,
  );
  assert.equal(hydrated.length, 1);
  assert.equal(hydrated[0].place.id, 42);
  assert.equal(hydrated[0].place.name, 'The Border');
});


