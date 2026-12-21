import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { confirmedSourceHits, findCatalogMatches, nameMatch, scanCuratedSources } from "../lib/place-lookup.ts";
import { CURATED_SOURCE_LISTS } from "../lib/curated-source-lists.ts";
import { mockGeocode, nominatimSearchUrl, parseNominatimResults } from "../lib/geocode.ts";
import { makesHandpicked, placeFromCreated } from "../src/app/fresh-place.ts";
import { getPlaceVerifiedSources } from "../src/app/verified-sources.ts";
import { isCuratedPlace } from "../src/app/place-filtering.ts";
import { evaluateHiddenGemGates, scorePlace } from "../lib/scoring.ts";
import { onRequestPost as postAdminCandidate } from "../functions/api/admin/candidates.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

// --- Is it already on the map? -------------------------------------------------

test("name matching ignores accents and generic words but never matches letter fragments", () => {
  assert.equal(nameMatch("Restaurang Frantzen", "Frantzén"), "exact");
  assert.equal(nameMatch("Bar Agrikultur", "Agrikultur"), "exact");
  assert.equal(nameMatch("Drop Coffee", "Drop Coffee Roasters"), "partial");
  assert.equal(nameMatch("Drop Coffee Roasters", "Stockholm Roast"), null, "no substring-of-letters match");
  assert.equal(nameMatch("Helt Påhittat Ställe", "Allé"), null);
});

test("catalog check finds the same venue, aliases and close look-alikes, not distant namesakes", () => {
  const places = [
    { id: 1, name: "Frantzén", area: "Norrmalm", latitude: 59.3365, longitude: 18.0618 },
    { id: 2, name: "Pelikan", area: "Södermalm", latitude: 59.3127, longitude: 18.0805, osmAliases: ["Restaurang Pelikan"] },
    { id: 3, name: "Café Pascal Vasastan", area: "Vasastan", latitude: 59.3433, longitude: 18.0503 },
    { id: 4, name: "Pascal Bistro", area: "Kungsholmen", latitude: 59.33, longitude: 18.03 },
  ];
  assert.deepEqual(findCatalogMatches({ name: "frantzen" }, places).map((m) => [m.place.id, m.match]), [[1, "exact"]]);
  assert.equal(findCatalogMatches({ name: "Restaurang Pelikan" }, places)[0].place.id, 2);
  // A loose name overlap only counts when the pin is close to it.
  const near = findCatalogMatches({ name: "Pascal Kaffebar", latitude: 59.3434, longitude: 18.0505 }, places);
  assert.deepEqual(near.map((m) => [m.place.id, m.match]), [[3, "nearby"]]);
  assert.equal(findCatalogMatches({ name: "Helt Nytt Ställe" }, places).length, 0);
});

// --- Is it in our curated sources? --------------------------------------------

test("source scan finds a guide-listed place that is missing from the map", () => {
  const hits = scanCuratedSources({ name: "Sankt Paul Bageri", area: "Södermalm" }, CURATED_SOURCE_LISTS);
  const ids = hits.map((hit) => hit.sourceId);
  for (const id of ["white-guide", "husa-guide", "visit-stockholm"]) assert.ok(ids.includes(id), `missing ${id}`);
  assert.ok(hits.every((hit) => hit.suggested), "exact names in the same district are pre-ticked");
  assert.equal(scanCuratedSources({ name: "Helt Påhittat Ställe" }, CURATED_SOURCE_LISTS).length, 0);
});

test("Tasstipset is never a source that can create venues or add guide evidence", () => {
  assert.equal(CURATED_SOURCE_LISTS.some((list) => /tasstipset/i.test(`${list.id} ${list.evidenceName}`)), false);
});

test("server keeps only confirmed hits a fresh scan still returns", () => {
  const kept = confirmedSourceHits({ name: "Sankt Paul Bageri", area: "Södermalm" }, ["white-guide", "michelin-guide", 42], CURATED_SOURCE_LISTS);
  assert.deepEqual(kept.map((hit) => hit.sourceId), ["white-guide"], "a forged Michelin id is dropped");
});

// --- What the new place shows ---------------------------------------------------

const draft = { name: "Sankt Paul Bageri", kind: "Bakery", area: "Södermalm", address: "Sankt Paulsgatan 19", website: "", note: "", pin: { latitude: 59.3181, longitude: 18.0717 } };
const hit = (sourceId, evidenceName, evidenceType) => ({ sourceId, evidenceName, evidenceType, url: "https://example.org", scrapedAt: "2026-09-03T08:00:00Z" });

test("confirmed guide sources give the source pills and Handplockat", () => {
  const place = placeFromCreated({ id: 1766400000000, createdAt: "2026-12-22T10:00:00Z", sourceHits: [hit("white-guide", "White Guide", "specialist_guide"), hit("husa-guide", "Anders Husa & Kaitlin Orr", "specialist_guide"), hit("visit-stockholm", "Visit Stockholm", "editorial")] }, draft);
  assert.equal(place.idNamespace, "d1", "pin key matches the D1 row on the next catalog load");
  const pills = getPlaceVerifiedSources(place).map((source) => source.id);
  for (const id of ["white-guide", "husa-guide", "visit-stockholm"]) assert.ok(pills.includes(id), `missing pill ${id}: ${pills}`);
  assert.equal(isCuratedPlace(scorePlace(place)), true);
});

test("without a guide or press source it is a Fresh pick but not Handplockat", () => {
  const none = placeFromCreated({ id: 2, sourceHits: [] }, draft);
  assert.equal(isCuratedPlace(scorePlace(none)), false);
  const listingOnly = placeFromCreated({ id: 3, sourceHits: [hit("thatsup", "Thatsup", "curated_listing")] }, draft);
  assert.equal(makesHandpicked([{ evidenceType: "curated_listing" }]), false);
  assert.equal(isCuratedPlace(scorePlace(listingOnly)), false);
  assert.ok(getPlaceVerifiedSources(listingOnly).some((source) => source.id === "thatsup"), "listing still shows its own pill");
});

test("a fast-tracked place makes no hidden-gem claim", () => {
  const place = placeFromCreated({ id: 4, sourceHits: [] }, draft);
  assert.equal(place.validationLabel, undefined);
  assert.equal(evaluateHiddenGemGates(place).eligible, false);
});

test("pills read every evidence row, not only the three in evidenceLabel", () => {
  const place = { name: "X", evidenceLabel: "Admin Manual Entry · Thatsup · Visit Stockholm", evidenceSources: [{ name: "Admin Manual Entry" }, { name: "Thatsup" }, { name: "Visit Stockholm" }, { name: "Guide Michelin" }] };
  assert.ok(getPlaceVerifiedSources(place).some((source) => source.id === "michelin"));
});

// --- create_place API -------------------------------------------------------------

function fakeD1(existing = []) {
  const inserted = { establishments: [], evidence: [] };
  return {
    inserted,
    prepare(query) {
      return {
        values: [],
        bind(...values) { this.values = values; return this; },
        async all() {
          if (query.includes("FROM establishments")) return { results: existing };
          return { results: [] };
        },
        async run() {
          if (query.includes("INSERT INTO establishments")) inserted.establishments.push(this.values);
          if (query.includes("INSERT INTO evidence_sources")) inserted.evidence.push({ query, values: this.values });
          return { success: true };
        },
      };
    },
  };
}

const post = (db, body) =>
  postAdminCandidate({
    request: new Request("https://motkarta.test/api/admin/candidates", {
      method: "POST",
      headers: { "content-type": "application/json", "x-motkarta-admin-token": "review-secret" },
      body: JSON.stringify(body),
    }),
    env: { DB: db, MOTKARTA_ADMIN_TOKEN: "review-secret" },
  });

test("create_place refuses a venue the catalog already has, in any state, unless overridden", async () => {
  const db = fakeD1([{ id: 9, name: "Sankt Paul Bageri", area: "Södermalm", address: null, latitude: 59.3181, longitude: 18.0717, lifecycleState: "rejected" }]);
  const refused = await post(db, { action: "create_place", name: "Sankt Paul Bageri", area: "Södermalm", latitude: 59.3182, longitude: 18.0716 });
  assert.equal(refused.status, 409);
  const body = await refused.json();
  assert.equal(body.duplicate, true);
  assert.equal(body.matches[0].lifecycleState, "rejected", "hidden/removed rows count too");
  assert.equal(db.inserted.establishments.length, 0);

  const forced = await post(db, { action: "create_place", name: "Sankt Paul Bageri", area: "Södermalm", latitude: 59.3182, longitude: 18.0716, allowDuplicate: true });
  assert.equal(forced.status, 200);
  assert.equal(db.inserted.establishments.length, 1);
});

test("create_place keeps the historic default label when the field is omitted", async () => {
  const db = fakeD1([]);
  const response = await post(db, { action: "create_place", name: "Annat Ställe", area: "Vasastan" });
  assert.equal(response.status, 200);
  assert.equal(db.inserted.establishments[0][11], "known_hidden_gem");
});

test("create_place records only re-verified source hits as evidence", async () => {
  const db = fakeD1([]);
  const response = await post(db, {
    action: "create_place", name: "Sankt Paul Bageri", kind: "Bakery", area: "Södermalm", latitude: 59.3181, longitude: 18.0717,
    lifecycleState: "verified", validationLabel: null, sourceHitIds: ["white-guide", "husa-guide", "michelin-guide"],
  });
  assert.equal(response.status, 200);
  const { candidate } = await response.json();
  assert.deepEqual(candidate.sourceHits.map((h) => h.sourceId).sort(), ["husa-guide", "white-guide"]);
  const sourceRows = db.inserted.evidence.filter((row) => row.values.length === 7);
  assert.deepEqual(sourceRows.map((row) => row.values[1]), ["specialist_guide", "specialist_guide"]);
  assert.ok(sourceRows.every((row) => row.values[2] !== "Guide Michelin"));
  assert.equal(db.inserted.establishments[0][11], null, "explicit null: no label, not the known_hidden_gem default");
});

// --- Address lookup ------------------------------------------------------------------

test("address lookup is bounded to Stockholm and parses results", () => {
  const url = new URL(nominatimSearchUrl("Sankt Paulsgatan 19, Stockholm"));
  assert.equal(url.hostname, "nominatim.openstreetmap.org");
  assert.equal(url.searchParams.get("bounded"), "1");
  assert.equal(url.searchParams.get("countrycodes"), "se");
  const parsed = parseNominatimResults([{ lat: "59.3181", lon: "18.0717", display_name: "19, Sankt Paulsgatan, Södermalm", address: { road: "Sankt Paulsgatan", house_number: "19", suburb: "Södermalm" } }, { lat: "x" }]);
  assert.deepEqual(parsed, [{ label: "Sankt Paulsgatan 19, Södermalm", latitude: 59.3181, longitude: 18.0717, area: "Södermalm" }]);
  assert.equal(mockGeocode("").length, 0);
});

// --- Wiring -------------------------------------------------------------------------

test("admin add-place lives in the Fresh picks manager and pins on create", async () => {
  const manager = await read("src/components/FreshPicks.tsx");
  assert.match(manager, /<FreshPlaceAdd/);
  assert.match(manager, /onPlaceCreated\(place\);\s*cms\.toggleFreshPick\(place\);/);
  assert.match(manager, /Lägg till "\$\{query\}" som nytt ställe/);
  const form = await read("src/components/FreshPlaceAdd.tsx");
  assert.match(form, /validationLabel: null/);
  assert.match(form, /sourceHitIds: confirmedHits\.map/);
  const app = await read("src/App.tsx");
  assert.match(app, /onAdminPlaceCreated=\{handleAdminPlaceCreated\}/);
  assert.match(app, /isFreshPick=\{isFreshPick\}/);
  const geocode = await read("functions/api/admin/geocode.ts");
  assert.match(geocode, /requireAdmin/);
});
