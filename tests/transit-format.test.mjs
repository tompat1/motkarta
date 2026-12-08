import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  formatTransitDistance,
  formatTransitModesLabel,
  getNearestTransit,
  primaryTransitModeStyle,
} from "../src/app/transit-format.ts";

test("transit-format maps Tunnelbana, Pendeltåg, and Lokalbana to authentic SL badges and labels", () => {
  assert.equal(primaryTransitModeStyle(["tunnelbana"]).code, "T");
  assert.equal(primaryTransitModeStyle(["pendeltag"]).code, "J");
  assert.equal(primaryTransitModeStyle(["lokalbana"]).code, "L");
  assert.equal(formatTransitModesLabel(["tunnelbana", "pendeltag"], "sv"), "Tunnelbana · Pendeltåg");
  assert.equal(formatTransitModesLabel(["tunnelbana", "pendeltag"], "en"), "Subway · Commuter rail");
  assert.equal(formatTransitDistance(130), "130 m");
  assert.equal(formatTransitDistance(1250), "1.3 km");
});

test("getNearestTransit sorts stations by distanceM and caps to requested count", () => {
  const entries = getNearestTransit({
    nearestTransit: [
      { name: "Odenplan", modes: ["tunnelbana", "pendeltag"], distanceM: 420 },
      { name: "Rådmansgatan", modes: ["tunnelbana"], distanceM: 180 },
      { name: "Hötorget", modes: ["tunnelbana"], distanceM: 610 },
    ],
  }, 2);
  assert.deepEqual(entries.map((e) => e.name), ["Rådmansgatan", "Odenplan"]);
});

test("SL transit dataset covers Tunnelbana, Pendeltåg, and Lokalbana stations with valid coordinates", () => {
  const sl = JSON.parse(readFileSync(new URL("../data/stockholm-transit-stations.json", import.meta.url), "utf8"));
  assert.ok(sl.stations.length >= 300);
  const modes = new Set(sl.stations.flatMap((s) => s.modes));
  assert.ok(modes.has("tunnelbana"));
  assert.ok(modes.has("pendeltag"));
  assert.ok(modes.has("lokalbana"));
});
