import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { SL_TRANSIT_LINE_DEFINITIONS, buildSlTransitLineGeometries } from "../src/app/sl-transit-lines.ts";
import { primaryTransitModeStyle } from "../src/app/transit-format.ts";
import { matchesSearchQuery } from "../src/app/place-filtering.ts";

const stationsJson = JSON.parse(
  fs.readFileSync(path.resolve("data/stockholm-transit-stations.json"), "utf8"),
);

test("subway (Tunnelbana) station badge uses distinct dark slate color instead of POI blue", () => {
  const style = primaryTransitModeStyle(["tunnelbana"]);
  assert.equal(style.code, "T");
  assert.equal(style.color, "#1E293B");
  assert.notEqual(style.color.toLowerCase(), "#0072ce");
});

test("matchesSearchQuery matches places by nearestTransit station names like Mariatorget and Fridhemsplan", () => {
  const fakePlace = {
    id: 999999,
    name: "Test Bistro",
    area: "Södermalm",
    kind: "Restaurant",
    tags: [],
    nearestTransit: [{ name: "Mariatorget", modes: ["tunnelbana"], distanceM: 120 }],
  };
  assert.equal(matchesSearchQuery(fakePlace, "Mariatorget"), true);
  assert.equal(matchesSearchQuery(fakePlace, "Fridhemsplan"), false);
});

test("every SL rail line resolves all stations against stockholm-transit-stations.json", () => {
  const geometries = buildSlTransitLineGeometries(stationsJson.stations);
  assert.equal(geometries.length, SL_TRANSIT_LINE_DEFINITIONS.length);

  for (let i = 0; i < SL_TRANSIT_LINE_DEFINITIONS.length; i += 1) {
    const def = SL_TRANSIT_LINE_DEFINITIONS[i];
    const geom = geometries[i];
    assert.equal(
      geom.coordinates.length,
      def.stations.length,
      `Line ${def.id} had missing stations (${geom.coordinates.length}/${def.stations.length})`,
    );
  }
});

test("SL rail lines cover tunnelbana, pendeltag, and lokalbana with valid Stockholm coordinates", () => {
  const geometries = buildSlTransitLineGeometries(stationsJson.stations);
  const modes = new Set(geometries.map((g) => g.mode));
  assert.deepEqual(modes, new Set(["tunnelbana", "pendeltag", "lokalbana"]));

  for (const geom of geometries) {
    for (const [lat, lon] of geom.coordinates) {
      assert.ok(lat >= 58.8 && lat <= 60.0, `Unexpected lat ${lat} on ${geom.id}`);
      assert.ok(lon >= 17.3 && lon <= 18.8, `Unexpected lon ${lon} on ${geom.id}`);
    }
  }
});
