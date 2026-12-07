import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  COMPLETE_PROFILE_REASON,
  LOW_VISIBILITY_REASON,
  VERIFIED_OPEN_REASON,
  independentCuratedSources,
  reconcilePlaceEvidenceAndSignals,
} from "../lib/place-reconcile.ts";
import { overlayPlaceFromLive } from "../lib/place-catalog-merge.ts";
import { sanitizeAndAugmentPlaces } from "../src/app/place-sanitization.ts";

test("reconcilePlaceEvidenceAndSignals promotes multi-source curated venues and clears stale low visibility", () => {
  const moes = reconcilePlaceEvidenceAndSignals({
    id: 3598919072,
    name: "Moe's Burger",
    kind: "Restaurant",
    area: "Västerort",
    address: "Köpenhamnsgatan 4, 164 42 Kista",
    website: "https://www.instagram.com/moes.burger/",
    latitude: 59.4039877,
    longitude: 17.9406016,
    tags: ["Burger", "Burgerdudes", "Sveriges Bästa Burgare", "Visit Stockholm", "Curated"],
    evidenceLabel: "OpenStreetMap verified open data",
    evidence: {
      specialistGuide: 0.95,
      independentEditorial: 0.95,
      verifiedUserRating: 0.2,
      repeatVisits: 8,
      recentReviews: 10,
      credibleReviewers: 6,
      inspectionStatus: 70,
      verifiedAttributes: 28.33,
      dataFreshness: 80,
      confidence: "Medium",
    },
    discoverySignals: {
      independent_business: true,
      underrepresented_cuisine: false,
      low_local_visibility: true,
      verified_open: false,
      complete_profile: false,
      recently_updated: false,
    },
    discoveryReasons: ["it appears independent", LOW_VISIBILITY_REASON],
  });

  // Burgerdudes + Sveriges Bästa Burgare deduplicate to 1 source; Visit Stockholm is #2
  assert.deepEqual(
    independentCuratedSources(moes).map(([id]) => id),
    ["burgerdudes", "visit_stockholm"],
  );
  assert.equal(moes.evidence?.confidence, "High");
  assert.match(moes.evidenceLabel ?? "", /Burgerdudes/);
  assert.match(moes.evidenceLabel ?? "", /Visit Stockholm/);
  assert.equal(moes.discoverySignals?.low_local_visibility, false);
  assert.equal(moes.discoveryReasons?.includes(LOW_VISIBILITY_REASON), false);
});

test("Thatsup discovery lead alone never promotes sparse venue to High confidence", () => {
  const lead = reconcilePlaceEvidenceAndSignals({
    id: 999001,
    name: "Sparse Lead Bar",
    kind: "Restaurant",
    area: "Södermalm",
    address: "Södermalm, Stockholm",
    tags: ["Bar", "Thatsup"],
    evidence: {
      specialistGuide: 0.25,
      independentEditorial: 0.2,
      verifiedUserRating: 0,
      repeatVisits: 0,
      recentReviews: 0,
      credibleReviewers: 0,
      inspectionStatus: 0,
      verifiedAttributes: 0,
      dataFreshness: 80,
      confidence: "Low",
    },
    discoverySignals: {
      independent_business: true,
      underrepresented_cuisine: false,
      low_local_visibility: true,
      verified_open: false,
      complete_profile: false,
      recently_updated: false,
    },
    discoveryReasons: ["it appears independent", LOW_VISIBILITY_REASON],
  });

  assert.deepEqual(independentCuratedSources(lead), []);
  assert.equal(lead.evidence?.confidence, "Low");
  assert.equal(lead.discoverySignals?.low_local_visibility, true);
});

test("reconcilePlaceEvidenceAndSignals syncs verified_open and complete_profile reasons", () => {
  const enriched = reconcilePlaceEvidenceAndSignals({
    id: 999002,
    name: "Complete Bistro",
    kind: "Restaurant",
    area: "Vasastan",
    address: "Odengatan 42, 113 51 Stockholm",
    openingHours: "Mo-Su 11:00-22:00",
    website: "https://completebistro.se",
    latitude: 59.343,
    longitude: 18.055,
    tags: ["Restaurant"],
    discoverySignals: {
      independent_business: true,
      underrepresented_cuisine: false,
      low_local_visibility: true,
      verified_open: false,
      complete_profile: false,
      recently_updated: false,
    },
    discoveryReasons: ["it appears independent", LOW_VISIBILITY_REASON],
  });

  assert.equal(enriched.discoverySignals?.low_local_visibility, false);
  assert.equal(enriched.discoverySignals?.verified_open, true);
  assert.equal(enriched.discoverySignals?.complete_profile, true);
  assert.ok(enriched.discoveryReasons?.includes(VERIFIED_OPEN_REASON));
  assert.ok(enriched.discoveryReasons?.includes(COMPLETE_PROFILE_REASON));
  assert.equal(enriched.discoveryReasons?.includes(LOW_VISIBILITY_REASON), false);
});

test("overlayPlaceFromLive upgrades generic OSM note and short address from static curated data while preserving admin edits", () => {
  const staticPlace = {
    id: 3598919072,
    name: "Moe's Burger",
    kind: "Restaurant",
    area: "Västerort",
    address: "Köpenhamnsgatan 4, 164 42 Kista",
    note: "Moe's Burger in the suburb of Kista serves high-quality burgers.",
    website: "https://www.instagram.com/moes.burger/",
    tags: ["Burger", "Burgerdudes", "Visit Stockholm", "Curated"],
  };
  const d1OsmBaseline = {
    id: 3598919072,
    name: "Moe's Burger",
    kind: "Restaurant",
    area: "Västerort",
    address: "Köpenhamnsgatan 4",
    note: "Restaurant from OpenStreetMap. Cuisine tag: burger. Address: Köpenhamnsgatan 4.",
    tags: ["Burger"],
  };

  const merged = overlayPlaceFromLive(staticPlace, d1OsmBaseline);
  assert.equal(merged.note, staticPlace.note);
  assert.equal(merged.address, staticPlace.address);

  const adminEdited = {
    ...d1OsmBaseline,
    note: "Admin-verified smash burger destination in Kista.",
  };
  const mergedAdmin = overlayPlaceFromLive(staticPlace, adminEdited);
  assert.equal(mergedAdmin.note, adminEdited.note);

  const sanitized = sanitizeAndAugmentPlaces([merged]);
  assert.equal(sanitized.length, 1);
});

test("published places.json has zero stale low_local_visibility or verified_open contradictions", () => {
  const catalog = JSON.parse(readFileSync(new URL("../public/data/places.json", import.meta.url), "utf8"));
  for (const place of catalog.places) {
    const reasons = place.discoveryReasons ?? [];
    const hasWebsite = Boolean(String(place.website ?? "").trim());
    const hasHours = Boolean(String(place.openingHours ?? "").trim());
    const curatedCount = independentCuratedSources(place).length;

    if (hasWebsite || curatedCount > 0) {
      assert.equal(
        reasons.includes(LOW_VISIBILITY_REASON),
        false,
        `Stale low visibility reason on ${place.name} (${place.id})`,
      );
    }
    if (hasHours && place.discoverySignals) {
      assert.equal(
        place.discoverySignals.verified_open,
        true,
        `Stale verified_open=false on ${place.name} (${place.id})`,
      );
    }
  }
});
