import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { retrieveAndSynthesize } from "../functions/api/concierge.ts";
import {
  distanceToStockholmShorelineKm,
  findLandmarkAnchor,
  parseGeoExtreme,
  parseGeoQuadrant,
  parseGeoRadiusKm,
} from "../lib/concierge/geography.ts";

const rawPlacesData = JSON.parse(await readFile(new URL("../public/data/places.json", import.meta.url), "utf8"));
const livePlaces = rawPlacesData.places ?? rawPlacesData;

test("geography helpers parse landmarks, radii, extremes, quadrants, and shoreline distance", () => {
  const odenplan = findLandmarkAnchor("kaffe nära Odenplan");
  assert.equal(odenplan?.name, "Odenplan");
  assert.equal(parseGeoRadiusKm("ölbar inom 500 m från Slussen"), 0.5);
  assert.equal(parseGeoRadiusKm("within 1.5 km of T-Centralen"), 1.5);
  assert.equal(parseGeoRadiusKm("gångavstånd från Mariatorget"), 0.8);
  assert.equal(parseGeoExtreme("nordligaste kaféet i Stockholm"), "northernmost");
  assert.equal(parseGeoExtreme("southernmost restaurant"), "southernmost");
  assert.equal(parseGeoExtreme("mest centrala bageriet"), "most_central");
  assert.equal(parseGeoQuadrant("restaurang i norra Stockholm"), "north");
  // Mälarpaviljongen (Norr Mälarstrand) is right on the shoreline (< 100 m)
  assert.ok(distanceToStockholmShorelineKm(59.32757, 18.03417) < 0.1);
  // Odenplan is inland (> 500 m from shoreline)
  assert.ok(distanceToStockholmShorelineKm(59.3428, 18.0500) > 0.5);
});

test("RAG handles landmark proximity queries with real distance sorting and cross-district radius", () => {
  const slussenBeers = retrieveAndSynthesize("ölbar inom 500 m från Slussen", livePlaces, { language: "sv" });
  assert.equal(slussenBeers.status, "ok");
  assert.ok(slussenBeers.cards.length >= 3);
  for (const card of slussenBeers.cards) {
    assert.ok(typeof card.distanceKm === "number" && card.distanceKm <= 0.5, `${card.name} should be <= 0.5 km from Slussen`);
    assert.match(card.whyItMatches, /från Slussen/i);
  }

  const odenplanCoffee = retrieveAndSynthesize("kaffe nära Odenplan", livePlaces, { language: "sv" });
  assert.equal(odenplanCoffee.status, "ok");
  assert.ok(odenplanCoffee.cards.length >= 3);
  assert.ok((odenplanCoffee.cards[0].distanceKm ?? 99) <= 0.5);

  const centralPizza = retrieveAndSynthesize("pizza near T-Centralen", livePlaces, { language: "en" });
  assert.equal(centralPizza.status, "ok");
  assert.ok(centralPizza.cards.length >= 3);
  assert.match(centralPizza.cards[0].whyItMatches, /from T-Centralen/i);
  assert.match(centralPizza.intro, /near T-Centralen/i);

  const centralstationenPizza = retrieveAndSynthesize("pizza nära centralstationen", livePlaces, { language: "sv" });
  assert.equal(centralstationenPizza.status, "ok");
  assert.ok(centralstationenPizza.recommendedPlaces.length >= 5);
  assert.match(centralstationenPizza.intro, /nära T-Centralen/i);
  for (const place of centralstationenPizza.recommendedPlaces) {
    assert.ok(typeof place.distanceKm === "number" && place.distanceKm <= 0.9, `${place.name} should be within 900 m of T-Centralen`);
    assert.match(place.geoSummary ?? "", /från T-Centralen/i);
    assert.ok(
      !/maestro kebab|bröd & salt|sthlm city food hall|diwine/i.test(place.name),
      `Non-pizzeria "${place.name}" must not appear in pizza nära centralstationen`,
    );
  }

  const stureplanPubs = retrieveAndSynthesize("best pub close to Stureplan", livePlaces, { language: "en" });
  assert.equal(stureplanPubs.status, "ok");
  assert.ok(stureplanPubs.recommendedPlaces.length >= 5);
  assert.match(stureplanPubs.intro, /near Stureplan/i);
  for (const place of stureplanPubs.recommendedPlaces) {
    assert.ok(typeof place.distanceKm === "number" && place.distanceKm <= 0.9, `${place.name} should be within 900 m of Stureplan`);
    assert.match(place.geoSummary ?? "", /from Stureplan/i);
    assert.notEqual(place.area, "Södermalm", `Södermalm venue ${place.name} must not appear in pub close to Stureplan`);
  }

  const odenplanPubs = retrieveAndSynthesize("bästa puben i odenplan", livePlaces, { language: "sv" });
  assert.equal(odenplanPubs.status, "ok");
  const odenplanNames = odenplanPubs.recommendedPlaces.map((p) => p.name);
  assert.ok(odenplanNames.includes("Molly Malone's Odenplan"), "Odenplan pubs should include Molly Malone's Odenplan");
  assert.ok(odenplanNames.includes("The Flying Horse"), "Odenplan pubs should include The Flying Horse");
  assert.ok(odenplanNames.includes("The Old Brewer Vasastan"), "Odenplan pubs should include The Old Brewer Vasastan");
  const molly = odenplanPubs.recommendedPlaces.find((p) => p.name === "Molly Malone's Odenplan");
  assert.ok(molly && typeof molly.distanceKm === "number" && molly.distanceKm <= 0.2, "Molly Malone's Odenplan should be within 200 m of Odenplan");
  assert.match(molly?.geoSummary ?? "", /från Odenplan/i);
});

test("RAG handles proximity to another catalog venue ('bar nära Drop Coffee') and excludes the anchor venue", () => {
  const res = retrieveAndSynthesize("bar nära Drop Coffee", livePlaces, { language: "sv" });
  assert.equal(res.status, "ok");
  assert.ok(res.cards.length >= 3);
  assert.ok(res.cards.every((c) => !/drop coffee/i.test(c.name)));
  assert.ok((res.cards[0].distanceKm ?? 99) <= 0.5);
  assert.match(res.cards[0].whyItMatches, /från Drop Coffee/i);
});

test("RAG handles geographic extremes (northernmost, southernmost, most central) and compass quadrants", () => {
  const north = retrieveAndSynthesize("nordligaste kaféet i Stockholm", livePlaces, { language: "sv" });
  assert.equal(north.status, "ok");
  assert.ok(north.cards.length >= 3);
  assert.ok((north.cards[0].latitude ?? 0) >= 59.39);
  assert.ok((north.cards[0].latitude ?? 0) >= (north.cards[1].latitude ?? 0));

  const south = retrieveAndSynthesize("sydligaste restaurangen", livePlaces, { language: "sv" });
  assert.equal(south.status, "ok");
  assert.ok(south.cards.length >= 3);
  assert.ok((south.cards[0].latitude ?? 99) <= 59.26);
  assert.ok((south.cards[0].latitude ?? 99) <= (south.cards[1].latitude ?? 99));

  const central = retrieveAndSynthesize("mest centrala bageriet", livePlaces, { language: "sv" });
  assert.equal(central.status, "ok");
  assert.ok(central.cards.length >= 3);
  assert.ok((central.cards[0].distanceKm ?? 99) <= 0.3);

  const northQuad = retrieveAndSynthesize("restaurang i norra Stockholm", livePlaces, { language: "sv" });
  assert.equal(northQuad.status, "ok");
  assert.ok(northQuad.cards.length >= 3);
  assert.ok(northQuad.cards.every((c) => (c.latitude ?? 0) >= 59.340));
});
