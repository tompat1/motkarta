import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { formatDistance, distanceFromPoint } from "../lib/mobile-filters.ts";

const rawPlacesData = JSON.parse(await readFile(new URL("../public/data/places.json", import.meta.url), "utf8"));
const livePlaces = rawPlacesData.places ?? rawPlacesData;

test("formatDistance formats meters and kilometers cleanly for mobile UI", () => {
  assert.equal(formatDistance(0.45, "sv"), "450 m");
  assert.equal(formatDistance(0.9, "sv"), "900 m");
  assert.equal(formatDistance(1.23, "sv"), "1.2 km");
  assert.equal(formatDistance(2.2, "sv"), "2.2 km");
  assert.equal(formatDistance(Number.POSITIVE_INFINITY, "sv"), "");
});

test("distanceFromPoint calculates real distances in Stockholm", () => {
  const dropCoffee = livePlaces.find((p) => p.name.includes("Drop Coffee"));
  assert.ok(dropCoffee, "Drop Coffee should exist in live dataset");
  const mariatorgetLoc = { latitude: 59.3174, longitude: 18.062 };
  const distKm = distanceFromPoint(dropCoffee, mariatorgetLoc);
  assert.ok(distKm < 0.1); // within 100 meters of Mariatorget
});

test("Savoj is present in live places with correct attributes", () => {
  const savoj = livePlaces.find((p) => p.name.toLowerCase().includes("savoj"));
  assert.ok(savoj, "Savoj should be in live places");
  assert.equal(savoj.kind, "Restaurant");
  assert.ok(savoj.cuisine?.includes("pizza"));
});

test("unified search query matches places by name, cuisine, region or tags", () => {
  const query = "pizza";
  const terms = query.toLowerCase().split(/\s+/);
  const matched = livePlaces.filter((p) =>
    terms.every(
      (term) =>
        p.name.toLowerCase().includes(term) ||
        (p.area && p.area.toLowerCase().includes(term)) ||
        (p.cuisine && p.cuisine.toLowerCase().includes(term)) ||
        (Array.isArray(p.tags) && p.tags.some((t) => t.toLowerCase().includes(term)))
    )
  );
  assert.ok(matched.length > 0);
  assert.ok(matched.some((p) => p.name.toLowerCase().includes("savoj") || p.name.toLowerCase().includes("pizza")));
});

test("dog friendly filter returns verified venues across Stockholm", () => {
  const dogVenues = livePlaces.filter((p) => {
    const tags = (p.tags ?? []).map((t) => t.toLowerCase());
    return tags.includes("dog friendly") || tags.includes("hundvänligt") || tags.includes("tasstipset");
  });
  assert.ok(dogVenues.length >= 100, `Expected at least 100 dog friendly venues, found ${dogVenues.length}`);
  const sampleNames = dogVenues.map((p) => p.name.toLowerCase());
  assert.ok(sampleNames.some((n) => n.includes("drop coffee") || n.includes("bambino") || n.includes("kvarnen")));
});

test("Wi-Fi and Hidden gems feature filters are exposed in desktop and mobile controls", async () => {
  const appSource = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
  const mobileSource = await readFile(new URL("../src/components/MobileFilterBottomSheet.tsx", import.meta.url), "utf8");

  assert.match(appSource, /selectedTags\.includes\("Wi-Fi"\)/);
  assert.match(appSource, /toggleFeatureFilter\("Wi-Fi"\)/);
  assert.match(appSource, /selectedTags\.includes\("Hidden gems"\)/);
  assert.match(appSource, /toggleFeatureFilter\("Hidden gems"\)/);
  assert.match(mobileSource, /onToggleFeature: \(feature: "Dog friendly" \| "Wi-Fi" \| "Hidden gems"/);
  assert.match(mobileSource, /<span>Wi-Fi<\/span>/);
  assert.match(mobileSource, /<span>\{lang === "sv" \? "Dolda pärlor" : "Hidden gems"\}<\/span>/);
});

test("mobile search and category pills stay pinned under the top bar", async () => {
  const { readFile } = await import("node:fs/promises");
  const css = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
  const rule = css.slice(css.indexOf("  .controls.countermap-controls {\n    position: sticky;"));
  assert.match(rule.slice(0, 200), /position: sticky;\s+top: 54px;/, "pinned 54px down, under the sticky top bar");
  // The pills row itself still scrolls sideways.
  assert.match(css, /\.mobile-controls-scroll \{[^}]*overflow-x: auto;/);
  // Over page content (map scrolled away) the bar gets a solid backdrop so text does not show through.
  assert.match(css, /\.controls\.countermap-controls\.is-over-content \{[^}]*background: var\(--color-paper\)/);
  assert.match(app, /controlsOverContent \? "is-over-content" : ""/);
});
