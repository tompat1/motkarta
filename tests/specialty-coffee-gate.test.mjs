import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { sanitizeAndAugmentPlaces, cleanStockholmAddress } from "../src/app/place-sanitization.ts";

const raw = JSON.parse(fs.readFileSync(new URL("../public/data/places.json", import.meta.url), "utf8"));
const livePlaces = Array.isArray(raw) ? raw : raw.places;

test("sanitizeAndAugmentPlaces never promotes Seafood Gastro, Gastropol, K-Märkt Hagastaden, or Café Blomma to Specialty coffee", () => {
  const sanitized = sanitizeAndAugmentPlaces(livePlaces);

  for (const name of ["Seafood Gastro", "Gastropol", "K-Märkt Hagastaden", "Café Blomma"]) {
    const place = sanitized.find((p) => p.name === name);
    assert.ok(place, `Expected ${name} to exist in sanitized catalog`);
    assert.notEqual(place.kind, "Specialty coffee", `${name} must not be classified as Specialty coffee`);
    assert.equal(place.specialty, undefined, `${name} must not carry specialty coffee verification metadata`);
  }
});

test("sanitizeAndAugmentPlaces never promotes any Restaurant or Michelin-listed venue to Specialty coffee", () => {
  const origById = new Map(livePlaces.map((p) => [p.id, p]));
  const sanitized = sanitizeAndAugmentPlaces(livePlaces);

  for (const place of sanitized) {
    if (place.kind !== "Specialty coffee") continue;
    const orig = origById.get(place.id);
    assert.notEqual(
      orig?.kind,
      "Restaurant",
      `Restaurant "${place.name}" (id ${place.id}) must never be auto-promoted to Specialty coffee`,
    );
    const hasMichelin = (orig?.tags ?? []).some((t) => /michelin/i.test(t));
    assert.equal(
      hasMichelin,
      false,
      `Michelin venue "${place.name}" (id ${place.id}) must never be classified as Specialty coffee`,
    );
  }
});

test("sanitizeAndAugmentPlaces preserves gold-standard Specialty coffee venues including Gast and Pascal Kaffebar", () => {
  const sanitized = sanitizeAndAugmentPlaces(livePlaces);
  const specialtyNames = new Set(sanitized.filter((p) => p.kind === "Specialty coffee").map((p) => p.name));

  for (const expected of [
    "Gast",
    "Pascal Kaffebar",
    "Drop Coffee Roasters",
    "Solkant",
    "Volca Coffee Roaster",
    "Lykke",
    "Johan & Nyström",
  ]) {
    assert.ok(specialtyNames.has(expected), `Expected gold-standard venue "${expected}" in Specialty coffee list`);
  }
});

test("sanitizeAndAugmentPlaces removes 'Central Stockholm' from addresses and tags, prioritizing Stockholm and boroughs", () => {
  assert.equal(cleanStockholmAddress("Central Stockholm, Stockholm", "Södermalm"), undefined);
  assert.equal(cleanStockholmAddress("Stockholm, Central Stockholm, Stockholm", "Vasastan"), undefined);
  assert.equal(
    cleanStockholmAddress("Wollmar Yxkullsgatan 10, Central Stockholm, Stockholm", "Södermalm"),
    "Wollmar Yxkullsgatan 10, Stockholm",
  );

  const sanitized = sanitizeAndAugmentPlaces(livePlaces);
  for (const place of sanitized) {
    assert.equal(
      /central\s+stockholm/i.test(place.address ?? ""),
      false,
      `Expected no "Central Stockholm" in address for ${place.name}: ${place.address}`,
    );
    assert.equal(
      (place.tags ?? []).some((tag) => /^central\s+stockholm$/i.test(tag.trim())),
      false,
      `Expected no "Central Stockholm" tag for ${place.name}`,
    );
  }
});
