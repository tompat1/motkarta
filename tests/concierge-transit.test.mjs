import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { STOCKHOLM_LANDMARKS, findLandmarkAnchor } from "../lib/concierge/geography.ts";
import { placeFacts, documentHash } from "../lib/concierge/facts.ts";
import { extractStructuredFilters } from "../lib/concierge/filters.ts";
import { retrieveAndSynthesize } from "../lib/concierge/response.ts";

const rawCatalog = JSON.parse(await readFile(new URL("../public/data/places.json", import.meta.url), "utf8"));
const livePlaces = rawCatalog.places ?? rawCatalog;
const slStations = JSON.parse(await readFile(new URL("../data/stockholm-transit-stations.json", import.meta.url), "utf8"));

test("SL transit dataset covers Stockholm Tunnelbana, Pendeltåg, and Lokalbana stations", () => {
  assert.ok(slStations.count >= 250, `Expected >= 250 SL rail stations, got ${slStations.count}`);
  assert.ok(slStations.byMode.tunnelbana >= 95, `Expected >= 95 Tunnelbana stations, got ${slStations.byMode.tunnelbana}`);
  assert.ok(slStations.byMode.pendeltag >= 40, `Expected >= 40 Pendeltåg stations, got ${slStations.byMode.pendeltag}`);
  const names = new Set(slStations.stations.map((s) => s.name.toLowerCase()));
  for (const required of ["odenplan", "slussen", "skanstull", "årstaberg", "sundbyberg", "solna"]) {
    assert.ok(names.has(required), `Missing SL station ${required}`);
  }
});

test("STOCKHOLM_LANDMARKS merges SL Tunnelbana and Pendeltåg stations as geo anchors", () => {
  assert.ok(STOCKHOLM_LANDMARKS.length >= 250, `Expected >= 250 merged landmarks, got ${STOCKHOLM_LANDMARKS.length}`);
  const arstaberg = findLandmarkAnchor("kaffe nära Årstaberg pendeltåg");
  assert.ok(arstaberg, "Expected Årstaberg pendeltåg to resolve as a geo anchor");
  assert.match(arstaberg.name, /årstaberg/i);

  const sundbyberg = findLandmarkAnchor("restaurang vid Sundbyberg station");
  assert.ok(sundbyberg, "Expected Sundbyberg station to resolve as a geo anchor");
  assert.match(sundbyberg.name, /sundbyberg/i);
});

test("near_public_transport queries in SV and EN return verified Stockholm venues with transit facts", () => {
  assert.equal(extractStructuredFilters("kaffe nära pendeltåg").near_public_transport, true);
  assert.equal(extractStructuredFilters("restaurant near subway station").near_public_transport, true);
  assert.equal(extractStructuredFilters("middag vid t-bana").near_public_transport, true);

  const tbana = retrieveAndSynthesize("restaurang nära tunnelbanan", livePlaces, { language: "sv" });
  assert.ok(tbana.cards.length > 0, "Expected verified Stockholm restaurants near tunnelbanan");
  assert.ok(
    tbana.cards.every((c) => c.citations.some((f) => f.field === "transit")),
    "Every returned venue for near_public_transport must carry a verified transit fact",
  );

  const pendel = retrieveAndSynthesize("coffee near pendeltåg", livePlaces, { language: "en" });
  assert.ok(pendel.cards.length > 0, "Expected verified cafés near pendeltåg");

  const skanstull = retrieveAndSynthesize("bar inom 500 m från Skanstull", livePlaces, { language: "sv" });
  assert.ok(skanstull.cards.length > 0, "Expected bars within 500m of Skanstull");
  assert.ok(
    skanstull.cards.every((c) => c.distanceKm !== undefined && c.distanceKm <= 0.55),
    "All returned bars must respect the 500m radius around Skanstull",
  );
});

test("adding nearestTransit metadata preserves Vectorize documentHash without causing index drift", async () => {
  const basePlace = {
    id: 999001,
    name: "Test Bistro",
    kind: "Restaurant",
    area: "Södermalm",
    cuisine: "french",
    tags: ["bistro", "wine"],
    chainStatus: "independent",
    latitude: 59.317,
    longitude: 18.063,
  };
  const withTransit = {
    ...basePlace,
    nearestTransit: [{ name: "Mariatorget", modes: ["tunnelbana"], distanceM: 120 }],
  };

  const f1 = placeFacts(basePlace);
  const f2 = placeFacts(withTransit);
  assert.equal(f2.facts.some((f) => f.field === "transit" && f.value.includes("Mariatorget")), true);
  assert.equal(await documentHash(f1.document), await documentHash(f2.document));
});
