import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { getPlaceVerifiedSources, selectingSources, sortSourcesByWeight, sourceFact, sourceTier } from "../src/app/verified-sources.ts";

test("getPlaceVerifiedSources detects all curated and reference sources across tags, sourceFacts, sourceName, and evidenceLabel", () => {
  const sample = {
    tags: ["Burgerdudes", "Guide Michelin", "White Guide", "Sveriges Bästa", "DN Krog", "SvD Krog", "Tasstipset", "Anders Husa"],
    sourceFacts: [
      { source: "Visit Stockholm" },
      { source: "Spotted by Locals Stockholm" },
      { source: "Allt om Mat" },
      { source: "Vagabond Resemagasin" },
      { source: "Stora Restaurangpriset" },
      { source: "Thatsup Stockholm" },
      { source: "Stockholm City Break" },
    ],
    kind: "Specialty coffee",
  };
  const ids = getPlaceVerifiedSources(sample).map((s) => s.id);
  for (const expected of [
    "burgerdudes",
    "michelin",
    "white-guide",
    "sveriges-basta",
    "dn-krog",
    "svd-krog",
    "specialty-coffee",
    "tasstipset",
    "husa-guide",
    "stora-restaurangpriset",
    "allt-om-mat",
    "vagabond",
    "spotted-by-locals",
    "visit-stockholm",
    "thatsup",
    "stockholm-city-break",
  ]) {
    assert.ok(ids.includes(expected), `Missing curated source badge: ${expected}`);
  }
});

test("getPlaceVerifiedSources matches curated sources from sourceName and evidenceLabel in real catalog", async () => {
  const catalog = JSON.parse(await readFile(new URL("../public/data/places.json", import.meta.url), "utf8"));
  const matchedIds = new Set();
  let badgedPlaces = 0;
  for (const place of catalog.places) {
    const badges = getPlaceVerifiedSources(place);
    if (badges.length > 0) {
      badgedPlaces++;
      for (const b of badges) matchedIds.add(b.id);
    }
  }
  assert.ok(badgedPlaces > 300, `Expected >300 curated-source badged venues, got ${badgedPlaces}`);
  assert.ok(matchedIds.has("visit-stockholm"), "Expected Visit Stockholm badges in catalog");
  assert.ok(matchedIds.has("spotted-by-locals"), "Expected Spotted by Locals badges in catalog");
  assert.ok(matchedIds.has("white-guide"), "Expected White Guide badges in catalog");
  assert.ok(matchedIds.has("burgerdudes"), "Expected Burgerdudes badges in catalog");
  assert.ok(matchedIds.has("thatsup"), "Expected Thatsup badges in catalog");
  assert.ok(matchedIds.has("stockholm-city-break"), "Expected Stockholm City Break badges in catalog");

  const thatsupPubs = catalog.places.filter(
    (p) =>
      getPlaceVerifiedSources(p).some((b) => b.id === "thatsup") &&
      String(p.cuisine ?? "").toLowerCase().split(";").includes("pub"),
  );
  assert.ok(thatsupPubs.length >= 30, `Expected >=30 Thatsup-badged pub/beer venues, got ${thatsupPubs.length}`);

  const thatsupBars = catalog.places.filter(
    (p) =>
      getPlaceVerifiedSources(p).some((b) => b.id === "thatsup") &&
      (p.tags ?? []).some((t) => ["bar", "cocktail bar", "wine bar"].includes(t.toLowerCase())),
  );
  assert.ok(thatsupBars.length >= 25, `Expected >=25 Thatsup-badged bar venues, got ${thatsupBars.length}`);
});

test("getPlaceVerifiedSources awards User Approved badge to user-submitted places", () => {
  const fromSourceType = getPlaceVerifiedSources({ candidateSourceType: "user_submission" });
  assert.ok(fromSourceType.some((s) => s.id === "user-approved" && s.label === "User Approved"));

  const fromTag = getPlaceVerifiedSources({ tags: ["User approved", "swedish"] });
  assert.ok(fromTag.some((s) => s.id === "user-approved"));

  const fromRegularPlace = getPlaceVerifiedSources({ tags: ["swedish"] });
  assert.ok(!fromRegularPlace.some((s) => s.id === "user-approved"));
});

test("VerifiedSourceBadgeList expands all badges when +N button is clicked", async () => {
  const badgeSource = await readFile(new URL("../src/components/VerifiedSourceBadge.tsx", import.meta.url), "utf8");
  assert.match(badgeSource, /const \[expanded, setExpanded\] = useState\(false\);/);
  assert.match(badgeSource, /aria-expanded=\{expanded\}/);
  assert.match(badgeSource, /event\.stopPropagation\(\);/);
  assert.match(badgeSource, /setExpanded\(\(prev\) => !prev\);/);
});

test("sources sort critic guides first and count only sources that selected the place", () => {
  const sources = getPlaceVerifiedSources({
    tags: ["Visit Stockholm", "Thatsup", "Tasstipset", "Allt om Mat", "Sveriges Bästa", "White Guide", "Anders Husa"],
  });
  assert.deepEqual(sortSourcesByWeight(sources).map((s) => s.id), [
    "white-guide", "husa-guide", "allt-om-mat", "sveriges-basta", "visit-stockholm", "thatsup", "tasstipset",
  ]);
  // Dog-friendly is an attribute, not a selection: listed, never counted.
  assert.equal(selectingSources(sources).length, 6);
  assert.equal(sourceTier({ id: "user-approved" }), 4);
});

test("every source has a short fact line that does not hedge", () => {
  const all = getPlaceVerifiedSources({
    tags: ["Burgerdudes", "Guide Michelin", "White Guide", "Sveriges Bästa", "DN Krog", "SvD Krog", "Tasstipset", "Anders Husa"],
    sourceFacts: ["Visit Stockholm", "Spotted by Locals", "Allt om Mat", "Vagabond", "Stora Restaurangpriset", "Thatsup", "Stockholm City Break"]
      .map((source) => ({ source })),
    kind: "Specialty coffee",
    candidateSourceType: "user_submission",
  });
  assert.equal(all.length, 17);
  for (const source of all) {
    for (const lang of ["sv", "en"]) {
      const fact = sourceFact(source, lang);
      assert.ok(fact.length > 0 && fact.length <= 40, `${source.id} ${lang}: ${fact}`);
      assert.doesNotMatch(fact, /\b(or|eller)\b/i, `${source.id} ${lang} should state what is known, not a range`);
    }
  }
});

test("Portal in the catalogue counts six independent sources", async () => {
  const catalog = JSON.parse(await readFile(new URL("../public/data/places.json", import.meta.url), "utf8"));
  const portal = catalog.places.find((place) => place.name === "Portal");
  assert.ok(portal);
  assert.equal(selectingSources(getPlaceVerifiedSources(portal)).length, 6);
});
