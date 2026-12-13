import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { SL_TRANSIT_LINE_DEFINITIONS, buildSlTransitLineGeometries } from "../src/app/sl-transit-lines.ts";

const stationsJson = JSON.parse(
  fs.readFileSync(path.resolve("data/stockholm-transit-stations.json"), "utf8"),
);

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
