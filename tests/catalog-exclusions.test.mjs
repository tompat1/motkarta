import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { isExcludedCatalogName, isExcludedCatalogPlace } from "../lib/catalog-exclusions.ts";
import { sanitizeAndAugmentPlaces } from "../src/app/place-sanitization.ts";
import { onRequestGet as getPlaces } from "../functions/api/places.ts";
import { eligiblePlace } from "../lib/concierge/gates.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/catalog-exclusions.json", import.meta.url), "utf8"));
const names = [...fixture.excluded, ...fixture.nonFood, ...fixture.included];
const places = names.map((name, id) => ({ id, name, kind: "Restaurant", area: "Södermalm", tags: [], chainStatus: "unknown" }));

test("excluded chains and hostels are removed before list/map/search/saved results", () => {
  assert.deepEqual(sanitizeAndAugmentPlaces(places).map((place) => place.name), fixture.included);
  assert.deepEqual(places.filter(eligiblePlace).map((place) => place.name), fixture.included);
});

test("published catalog and SQL seeds contain no O'Learys entries or dependent rows", () => {
  const catalog = JSON.parse(readFileSync(new URL("../public/data/places.json", import.meta.url), "utf8"));
  assert.equal(catalog.places.some(isExcludedCatalogPlace), false);
  assert.equal(catalog.totalPlaces, catalog.places.length);
  for (const file of ["seeds/seed-places.sql", "seeds/seed-osm.sql"]) {
    const sql = readFileSync(new URL(`../drizzle/${file}`, import.meta.url), "utf8");
    assert.equal(isExcludedCatalogName(sql), false);
    assert.doesNotMatch(sql, /\b(?:1745655804|2454920710|870110783|710212268|1707636603|11993313340|1622348307|4133378355|2447090758|3774966806|2530965667)\b/);
  }
});

test("seasonal kiosks and institutional facilities are excluded by isExcludedCatalogName", () => {
  assert.equal(isExcludedCatalogName("Kiosk, Cafe, snabbmat"), true);
  assert.equal(isExcludedCatalogName("Minigolf kiosk"), true);
  assert.equal(isExcludedCatalogName("Kanaans Bangolf & Café"), true);
  assert.equal(isExcludedCatalogName("Äldreboendet Trekanten"), true);
  assert.equal(isExcludedCatalogName("Sköndals Skola"), true);
  assert.equal(isExcludedCatalogName("Bromma Gymnasium Köket"), true);
  assert.equal(isExcludedCatalogName("Dalahöjdens Äldreboende"), true);
  assert.equal(isExcludedCatalogName("Academica Förskolan Vinterelvan"), true);

  // Legitimate establishments must remain included
  assert.equal(isExcludedCatalogName("Apotekskiosken"), false);
  assert.equal(isExcludedCatalogName("Brokiosken"), false);
  assert.equal(isExcludedCatalogName("Matteus Kiosk & Grill"), false);
  assert.equal(isExcludedCatalogName("Flitiga Lisa"), false);
  assert.equal(isExcludedCatalogName("Sköndals Konditori"), false);
});

test("bathing places, outdoor swimming spots, and public baths are excluded by isExcludedCatalogName", () => {
  const bathingSpots = [
    "Badplats",
    "Flatenbadet badplats",
    "Farsta strandbad",
    "Fredhälls klippbad",
    "Eriksdals friluftsbad",
    "Hellasgårdens sjöbad",
    "Motalaparkens plaskdamm",
    "Tessinparkens plaskdamm",
    "Strandbad",
    "Klippbadet",
  ];
  for (const spot of bathingSpots) {
    assert.equal(isExcludedCatalogName(spot), true, `Expected ${spot} to be excluded`);
  }

  // Legitimate food places mentioning baths or adjacent to them must remain included
  const legitimateVenues = [
    "Badcafét",
    "Ecobaren (Centralbadet)",
    "Sjöcafé Lövstabadet",
    "Restaurang Eriksdalsbadet",
    "Krogen vid Klippbadet",
  ];
  for (const venue of legitimateVenues) {
    assert.equal(isExcludedCatalogName(venue), false, `Expected ${venue} to remain included`);
  }
});

test("ATMs, Bankomat, and cash machines are excluded by isExcludedCatalogName", () => {
  const cashMachines = [
    "Bankomat",
    "Bankomaten",
    "Uttagsautomat",
    "Kontantautomat",
    "ATM",
    "Euronet ATM",
    "Växlingskontor",
  ];
  for (const poi of cashMachines) {
    assert.equal(isExcludedCatalogName(poi), true, `Expected ${poi} to be excluded`);
  }
});

test("commercial chains like Pizza Hut, Max, McDonalds, and Subway are excluded by isExcludedCatalogName", () => {
  const chains = [
    "Pizza Hut",
    "Subway",
    "McDonald's",
    "McDonalds",
    "MAX",
    "Max Burgers",
    "Burger King",
    "KFC",
    "Taco Bell",
    "Domino's Pizza",
    "Vapiano",
    "Pinchos",
    "Espresso House",
    "Starbucks",
    "Wayne's Coffee",
    "Joe & The Juice",
    "Nespresso",
    "Kahls",
    "Bönor och Blad",
    "Hemmakväll",
    "Hemmakvall",
  ];
  for (const chain of chains) {
    assert.equal(isExcludedCatalogName(chain), true, `Expected ${chain} to be excluded`);
  }

  // Legitimate independent places must remain included
  assert.equal(isExcludedCatalogName("Café Två Bönor"), false);
  assert.equal(isExcludedCatalogName("Sibyllans Kaffe & Tehandel"), false);
  assert.equal(isExcludedCatalogName("Pizzeria Domino"), false);
  assert.equal(isExcludedCatalogName("Soldaten Svejk"), false);
  assert.equal(isExcludedCatalogName("Bastard Burgers"), false);
});

test("Tasstipset-only venues stay excluded while existing venues keep dog-friendly provenance", () => {
  assert.equal(isExcludedCatalogPlace({ id: 1015019099, name: "Scandic Continental" }), true);
  assert.equal(isExcludedCatalogPlace({ id: 1015019099, name: "Unrelated D1 venue" }), false);
  assert.equal(isExcludedCatalogPlace({ id: 123, name: "New Venue", sourceName: "Tasstipset" }), true);
  assert.equal(isExcludedCatalogPlace({ id: 123, name: "Existing Venue", sourceName: "OpenStreetMap", tags: ["Tasstipset", "Dog friendly"] }), false);
});

for (const mode of ["unbound", "empty", "populated", "failed"]) {
  test(`places API excludes O'Learys with ${mode} D1 and asset fallback`, async () => {
    const DB = mode === "unbound" ? undefined : {
      prepare: (query) => ({ all: async () => {
        if (mode === "failed") throw new Error("D1 unavailable");
        return { results: mode === "populated" && query.includes("FROM establishments")
          ? names.map((name, id) => ({ id, name, type: "Restaurant", district: "Södermalm", chain_status: "unknown" }))
          : [] };
      } }),
    };
    const response = await getPlaces({
      request: new Request("https://motkarta.test/api/places"),
      env: { DB, ASSETS: { fetch: async () => Response.json({ places }) } },
    });
    assert.equal(response.status, mode === "failed" ? 503 : 200);
    assert.deepEqual((await response.json()).places.map((place) => place.name), mode === "failed" ? [] : fixture.included);
  });
}

test("Max branches named after their place are excluded, independents starting with Max are not", () => {
  for (const branch of ["Max Odenplan", "Max på Torsplan", "Max Hamburgerrestaurang", "MAX vid Kungsträdgården", "Max Hötorget", "Max Hammarby Sjöstad"]) {
    assert.equal(isExcludedCatalogName(branch), true, `Expected ${branch} to be excluded`);
  }
  for (const independent of ["Maxi grillen", "Maxos", "Max Kök", "Maximilian", "Maxim Bistro", "Café Max"]) {
    assert.equal(isExcludedCatalogName(independent), false, `Expected ${independent} to stay`);
  }
});
