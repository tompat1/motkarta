import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

import {
  openingHoursFact,
  priceFact,
  curatedAttributeTags,
  visibleTagLabels,
  wifiFact,
} from "../src/app/place-card-facts.ts";
import { isInternalDiagnosticNote, getPublicPlaceNote, ownRoasteryLabel, placeFactLine } from "../src/app/shared.ts";

test("place card facts render placeholders without inventing missing facts", () => {
  assert.deepEqual(openingHoursFact({}, "en"), {
    label: "Hours unknown",
    title: "Verified opening hours are missing",
    isPlaceholder: true,
  });

  assert.deepEqual(priceFact({ priceLevel: 4 }, "en"), {
    label: "Price unknown",
    title: "Verified price information is missing",
    isPlaceholder: true,
  });

  assert.deepEqual(wifiFact({ tags: [] }, "en"), {
    label: "Wi-Fi unknown",
    title: "Verified Wi-Fi information is missing",
    isPlaceholder: true,
  });
});

test("place card facts display sourced values and hide duplicate Wi-Fi tags", () => {
  assert.equal(openingHoursFact({ openingHours: "Mo-Sa 17:00-23:00" }, "sv").label, "Mo-Sa 17:00-23:00");
  assert.equal(priceFact({ priceSEK: "145 SEK" }, "sv").label, "$ · 145 SEK");
  assert.equal(wifiFact({ tags: ["Wi-Fi", "Free Wi-Fi", "Bakery"] }, "en").label, "Free Wi-Fi");
  assert.deepEqual(visibleTagLabels(["Wi-Fi", "Free Wi-Fi", "Bakery"]), ["Bakery"]);
});

test("curatedAttributeTags strips pipeline noise, districts, source duplicates, and bilingual duplicates", () => {
  const noisy = [
    "Café",
    "Central Stockholm",
    "Coffee Shop",
    "Dog friendly",
    "Filter",
    "Hundvänligt",
    "OpenStreetMap",
    "Opening hours",
    "Own roastery",
    "Single origin",
    "Specialty Coffee Sweden Registry",
    "Specialty coffee",
    "Tasstipset",
    "White Guide",
    "White Guide Nordic",
    "Curated",
    "Anders Husa",
    "World's 50 Best Discovery",
    "Visit Stockholm",
  ];
  assert.deepEqual(curatedAttributeTags(noisy, "en"), [
    "Dog friendly",
    "Filter",
    "Own roastery",
    "Single origin",
    "Specialty coffee",
  ]);
  assert.deepEqual(curatedAttributeTags(noisy, "sv"), [
    "Hundvänligt",
    "Filter",
    "Own roastery",
    "Single origin",
    "Specialty coffee",
  ]);
});

test("isInternalDiagnosticNote identifies backend pipeline and import messages", () => {
  assert.equal(isInternalDiagnosticNote("Bakery imported from OpenStreetMap. Needs source enrichment before quality scoring."), true);
  assert.equal(isInternalDiagnosticNote("Restaurant imported from OpenStreetMap at Sveavägen 10."), true);
  assert.equal(isInternalDiagnosticNote("Added through Google Places sync"), true);
  assert.equal(isInternalDiagnosticNote("Bakery from OpenStreetMap."), true);
  assert.equal(isInternalDiagnosticNote("Pending community submission · not independently verified"), true);

  assert.equal(isInternalDiagnosticNote("Hyllad och prisbelönt napolitansk pizzeria grundad av Jesper Blomqvist."), false);
  assert.equal(isInternalDiagnosticNote("Oberoende bageri med surdegsbröd och kardemummabullar."), false);
  assert.equal(isInternalDiagnosticNote(undefined), true);
  assert.equal(isInternalDiagnosticNote(""), true);
});

test("getPublicPlaceNote hides internal pipeline notes and provides clean user-facing copy", () => {
  const dogBakeryWithDiagnostic = {
    name: "Dog Bakery",
    kind: "Bakery",
    area: "Kungsholmen",
    note: "Bakery imported from OpenStreetMap. Needs source enrichment before quality scoring.",
  };
  // No real description: the line is built from facts, never from ranking reasons.
  assert.equal(getPublicPlaceNote(dogBakeryWithDiagnostic, "sv"), "Bageri i Kungsholmen.");
  assert.equal(getPublicPlaceNote(dogBakeryWithDiagnostic, "en"), "Bakery in Kungsholmen.");

  const genuinePlace = {
    name: "Lillebrors Bageri",
    kind: "Bakery",
    area: "Vasastan",
    note: "Känt för sina nygräddade kardemummabullar och surdegsbröd.",
  };
  assert.equal(getPublicPlaceNote(genuinePlace, "sv"), "Känt för sina nygräddade kardemummabullar och surdegsbröd.");
});

test("mobile photo card CSS does not center no-photo content or cause horizontal clipping", async () => {
  const css = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");

  // .mobile-photo-card-no-photo should not override align-items or justify-content to center
  const noPhotoMatch = css.match(/\.mobile-photo-card-no-photo\s*\{([^}]+)\}/);
  assert.ok(noPhotoMatch, ".mobile-photo-card-no-photo rule must exist");
  const noPhotoRules = noPhotoMatch[1];
  assert.equal(/align-items\s*:\s*center/i.test(noPhotoRules), false, "Must not set align-items: center on no-photo card container");
  assert.equal(/justify-content\s*:\s*center/i.test(noPhotoRules), false, "Must not set justify-content: center on no-photo card container");

  // .mobile-photo-card-content must stretch 100% width
  const contentMatch = css.match(/\.mobile-photo-card-content\s*\{([^}]+)\}/);
  assert.ok(contentMatch, ".mobile-photo-card-content rule must exist");
  assert.match(contentMatch[1], /width\s*:\s*100%/);
});

test("roasting coffee places say so on the card, and the roastery note stays visible", () => {
  assert.equal(ownRoasteryLabel({ specialty: { ownRoastery: true } }, "sv"), "Eget rosteri");
  assert.equal(ownRoasteryLabel({ tags: ["Own roastery"] }, "en"), "Own roastery");
  assert.equal(ownRoasteryLabel({ specialty: { ownRoastery: false }, tags: [] }, "sv"), null);
  const note = "Micro-roastery and coffee shop on Hauptvägen in Hökarängen. Roasts its own coffee on site.";
  assert.equal(isInternalDiagnosticNote(note), false);
  assert.equal(getPublicPlaceNote({ note, discoveryReasons: ["it appears independent"] }, "en"), note);
});

test("cards without a description get a fact line instead of a ranking reason", () => {
  const grill = {
    kind: "Restaurant", cuisine: "turkish;kebab", address: "Svartlösavägen 52, Stockholm", area: "Söderort",
    note: "Restaurant from OpenStreetMap.", discoveryReasons: ["it appears independent"],
  };
  assert.equal(getPublicPlaceNote(grill, "en"), "Turkish and kebab on Svartlösavägen.");
  assert.equal(getPublicPlaceNote(grill, "sv"), "Turkiskt och kebab på Svartlösavägen.");
  const roaster = { kind: "Specialty coffee", cuisine: "coffee_shop", specialty: { ownRoastery: true }, address: "Torsgatan 2", area: "Vasastan" };
  assert.equal(placeFactLine(roaster, "sv"), "Specialkaffe med eget rosteri på Torsgatan.");
  assert.equal(placeFactLine(roaster, "en"), "Specialty coffee with its own roastery on Torsgatan.");
  const noStreet = { kind: "Café", address: "Central Stockholm, Stockholm", area: "Central Stockholm",
    nearestTransit: [{ name: "Rådhuset", distanceM: 300 }] };
  assert.equal(placeFactLine(noStreet, "sv"), "Café nära Rådhuset.");
  const farStation = { ...noStreet, nearestTransit: [{ name: "Rådhuset", distanceM: 1500 }] };
  assert.equal(placeFactLine(farStation, "en"), "Café in Central Stockholm.");
  // A cuisine with no Swedish label is left out of the Swedish line rather than shown in English.
  assert.equal(placeFactLine({ kind: "Restaurant", cuisine: "gastropub", address: "Svartlösavägen 52" }, "sv"), "Restaurang på Svartlösavägen.");
  for (const lang of ["sv", "en"]) assert.doesNotMatch(placeFactLine(grill, lang), /independent|oberoende/i);
});
