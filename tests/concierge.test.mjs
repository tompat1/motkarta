import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { extractStructuredFilters, processConciergeQuery, retrieveAndSynthesize } from "../functions/api/concierge.ts";
import { parseConciergeAnswer } from "../lib/concierge-parser.ts";

const rawPlacesData = JSON.parse(await readFile(new URL("../public/data/places.json", import.meta.url), "utf8"));
const livePlaces = rawPlacesData.places ?? rawPlacesData;

test("extractStructuredFilters parses family-run, Polish/Eastern European, not expensive, outside tourist centre query", () => {
  const query = "I want something family-run, Polish or Eastern European, not expensive, near public transport and outside the tourist centre.";
  const filters = extractStructuredFilters(query);

  assert.deepEqual(filters.cuisines, ["polish", "eastern_european"]);
  assert.equal(filters.price_max, 250);
  assert.equal(filters.independent_preferred, true);
  assert.equal(filters.tourist_centre, false);
  assert.equal(filters.near_public_transport, true);
});

test("extractStructuredFilters detects Wi-Fi requests in Swedish and English", () => {
  assert.equal(extractStructuredFilters("wifi café").wifi, true);
  assert.equal(extractStructuredFilters("café med trådlöst internet").wifi, true);
  assert.equal(extractStructuredFilters("coffee shop with free Wi-Fi").wifi, true);
});

test("extractStructuredFilters canonicalizes bilingual cuisine filter words", () => {
  assert.deepEqual(extractStructuredFilters("Belgian").cuisines, ["belgian"]);
  assert.deepEqual(extractStructuredFilters("Belgisk").cuisines, ["belgian"]);
  assert.deepEqual(extractStructuredFilters("Chinese").cuisines, ["chinese"]);
  assert.deepEqual(extractStructuredFilters("Kinesiskt").cuisines, ["chinese"]);
  assert.deepEqual(extractStructuredFilters("French").cuisines, ["french"]);
  assert.deepEqual(extractStructuredFilters("Franskt").cuisines, ["french"]);
  assert.deepEqual(extractStructuredFilters("German").cuisines, ["german"]);
  assert.deepEqual(extractStructuredFilters("Tyskt").cuisines, ["german"]);
});

test("RAG retrieveAndSynthesize ranks relevant places and synthesizes grounded answer", () => {
  const result = retrieveAndSynthesize("cardamom bun and filter coffee", livePlaces);

  assert.ok(result.answer.toLowerCase().includes("based on our auditable open dataset"));
  assert.ok(result.recommendedPlaces.length > 0);
  assert.ok(result.recommendedPlaces.length <= 5);
  assert.ok(result.recommendedPlaces[0].id);
  assert.ok(result.recommendedPlaces[0].name);
});

test("RAG retrieveAndSynthesize excludes commercial chains Nespresso and Kahls and prioritizes specialty venues", () => {
  const mockPlaces = [
    { id: 99, name: "Nespresso", kind: "Specialty coffee", area: "Central Stockholm", note: "Chain", tags: [], evidenceLabel: "OSM", ratingAverage: 4.0, reliableRatingCount: 100, reviewCount: 100, categoryMeanRating: 4.0, categoryPopularityRaw: 0.5, localPopularityPercentile: 0, ageDays: 100, daysSinceFreshEvidence: 10, evidence: { specialistGuide: 0, independentEditorial: 0, verifiedUserRating: 0.5, repeatVisits: 10, recentReviews: 10, credibleReviewers: 10, inspectionStatus: 50, verifiedAttributes: 0, dataFreshness: 50, confidence: "Low" } },
    { id: 98, name: "Kahls Kaffe", kind: "Specialty coffee", area: "Central Stockholm", note: "Chain", tags: [], evidenceLabel: "OSM", ratingAverage: 4.0, reliableRatingCount: 100, reviewCount: 100, categoryMeanRating: 4.0, categoryPopularityRaw: 0.5, localPopularityPercentile: 0, ageDays: 100, daysSinceFreshEvidence: 10, evidence: { specialistGuide: 0, independentEditorial: 0, verifiedUserRating: 0.5, repeatVisits: 10, recentReviews: 10, credibleReviewers: 10, inspectionStatus: 50, verifiedAttributes: 0, dataFreshness: 50, confidence: "Low" } },
    ...livePlaces,
  ];

  const result = retrieveAndSynthesize("specialty coffee", mockPlaces);
  const recommendedNames = result.recommendedPlaces.map((p) => p.name);

  assert.equal(recommendedNames.includes("Nespresso"), false);
  assert.equal(recommendedNames.includes("Kahls Kaffe"), false);
  assert.ok(
    recommendedNames.some((n) =>
      [
        "Pascal",
        "Lykke",
        "Drop Coffee",
        "Solkant",
        "Volca",
        "Muttley",
        "Johan & Nyström",
        "A.B.Café",
        "Nordic Brew Lab",
        "Standout",
        "Gast",
        "Café Blom",
        "Kaffe",
        "Rosteri",
      ].some((s) => n.includes(s)),
    ),
  );
});

test("RAG retrieveAndSynthesize ranks Polish restaurants for 'food from Poland' query", () => {
  const result = retrieveAndSynthesize("I want to eat food from Poland", livePlaces);
  const recommendedNames = result.recommendedPlaces.map((p) => p.name);

  assert.ok(recommendedNames.some((n) => n.includes("85 Kvadrat") || n.includes("Polish") || n.includes("Polsk") || n.includes("Piastowska")));
  assert.equal(recommendedNames.some((n) => n.includes("Burger") || n.includes("Pizza")), false);
});

test("RAG retrieveAndSynthesize ranks Mexican places for 'Mexican food' query", () => {
  const result = retrieveAndSynthesize("Mexican food", livePlaces);
  const recommendedNames = result.recommendedPlaces.map((p) => p.name);

  assert.ok(recommendedNames.some((n) => n.includes("YUC") || n.includes("Taco") || n.includes("Chelas") || n.includes("La Neta") || n.includes("MXCO")));
  assert.ok(result.cards.length <= 5, "Concierge answer should still highlight at most 5 venues");
  assert.ok(
    result.recommendedPlaces.length > result.cards.length,
    "Cuisine browse should expose all catalog matches on the map, not only answer cards",
  );
  assert.match(result.intro, /alla|all|bekräftade|confirmed/i);
});

test("RAG retrieveAndSynthesize ranks Spanish places for 'Spanish tapas' query", () => {
  const result = retrieveAndSynthesize("Spanish tapas", livePlaces);
  const recommendedNames = result.recommendedPlaces.map((p) => p.name);

  assert.ok(recommendedNames.some((n) => n.includes("Tapas") || n.includes("Caliente") || n.includes("Xarcuteria") || n.includes("Boqueria") || n.includes("Ramblas")));
});

test("RAG retrieveAndSynthesize ranks Thai places for 'Best thai place in Stockholm' query and never returns coffee places", () => {
  const result = retrieveAndSynthesize("Best thai place in Stockholm", livePlaces);
  const recommendedNames = result.recommendedPlaces.map((p) => p.name);

  assert.ok(recommendedNames.some((n) => n.includes("Thai") || n.includes("Wok") || n.includes("Koh Phangan")));
  assert.equal(recommendedNames.some((n) => n.includes("Pascal") || n.includes("Lykke") || n.includes("Drop Coffee")), false);
});

test("RAG retrieveAndSynthesize returns strictly Södermalm Thai landmark venues for 'bästa thai ställena på söder'", () => {
  const result = retrieveAndSynthesize("bästa thai ställena på söder", livePlaces);
  const recommendedPlaces = result.recommendedPlaces;

  assert.ok(recommendedPlaces.length > 0, "Should return at least 1 Södermalm Thai restaurant");
  assert.ok(
    recommendedPlaces.every((p) => (p.area || "").toLowerCase().includes("södermalm") || (p.area || "").toLowerCase().includes("söder")),
    "All returned places must be strictly in Södermalm",
  );
  const names = recommendedPlaces.map((p) => p.name);
  assert.ok(
    names.some((n) => ["Koh Phangan", "Pat's Place", "Thaiboat", "Elefantpojken", "Chao Na"].includes(n)),
    `Expected landmark Södermalm Thai spot, got: ${names.join(", ")}`,
  );
});


test("parseConciergeAnswer parses markdown output into structured cards and charter", () => {
  const markdown = `Based on our database:

### **Drop Coffee**
• **Why it matches**: Matches discovery criteria
• **Area / Location**: Mariatorget
• **Price confidence**: Medium
• **Opening-hours confidence**: High confidence
• **Data sources & License**: OpenStreetMap (ODbL)

--- ETHICAL & TECHNICAL CHARTER ---
• Unbiased & Plural
• Grounded Facts`;

  const parsed = parseConciergeAnswer(markdown);

  assert.equal(parsed.cards.length, 1);
  assert.equal(parsed.cards[0].name, "Drop Coffee");
  assert.equal(parsed.cards[0].area, "Mariatorget");
  assert.equal(parsed.cards[0].hoursConfidence, "High confidence");
  assert.equal(parsed.charter.length, 2);
  assert.equal(parsed.charter[0], "Unbiased & Plural");
});

test("parseConciergeAnswer parses legacy inline bullets into structured cards", () => {
  const legacyText = `Based on our auditable dataset for "specialty coffee":
• Bönor och Blad (Specialty coffee in Central Stockholm) — 43 recommendation score
• Stockholm Roast (Specialty coffee in Central Stockholm) — 43 recommendation score
Recommendations prioritize transparent quality and discovery signals over raw review volume.`;

  const parsed = parseConciergeAnswer(legacyText);

  assert.equal(parsed.cards.length, 2);
  assert.equal(parsed.cards[0].name, "Bönor och Blad");
  assert.equal(parsed.cards[0].area, "Central Stockholm");
  assert.equal(parsed.cards[1].name, "Stockholm Roast");
  assert.ok(parsed.charter.length > 0);
});

// Constraint behavior is tested on explicit source facts, rather than expecting
// unrelated real-catalog results when the requested dish/location is absent.
const fixturePlaces = JSON.parse(await readFile(new URL('./fixtures/concierge/places.json', import.meta.url), 'utf8')).places;
for (const [query, ids] of [
  ['specialty coffee och kardemummabulle på Södermalm', [4]],
  ['best Mexican tacos in Vasastan', [2]],
  ['fransk bistro i Gamla Stan', [3]],
  ['artisan bakery with sourdough bread in Zinkensdamm', [5]],
  ['polska pierogi i Södermalm', [1]],
  ['handmade Polish pierogi in Gamla Stan', []],
  ['hidden gems for dinner near me', []],
  ['dolda pärlor för middag nära mig', []],
]) {
  test(`grounded constraints: ${query}`, () => {
    const result = retrieveAndSynthesize(query, fixturePlaces);
    assert.deepEqual(result.recommendedPlaces.map((p) => p.id), ids);
    assert.equal(result.status, ids.length ? 'ok' : 'clarification');
  });
}

test("extractStructuredFilters parses Swedish cuisine keywords", () => {
  const filters = extractStructuredFilters("mexikanska tacos och familjeägd restaurang till rimligt pris");
  assert.ok(filters.cuisines.includes("mexican"), "Should detect Mexican cuisine from 'mexikanska'");
  assert.equal(filters.independent_preferred, true, "Should detect 'familjeägd' as independent");
  assert.equal(filters.price_max, 250, "Should detect 'rimligt pris' as affordable");
});

test("extractStructuredFilters parses Swedish burger keywords (burgare, burgaren, hamburgare)", () => {
  assert.deepEqual(extractStructuredFilters("bästa burgaren i stan").cuisines, ["burger"]);
  assert.deepEqual(extractStructuredFilters("hamburgare på söder").cuisines, ["burger"]);
  assert.deepEqual(extractStructuredFilters("best burger in town").cuisines, ["burger"]);
});

test("RAG retrieveAndSynthesize returns top burger spots and deduplicates establishments for 'bästa burgaren i stan'", () => {
  const resultSv = retrieveAndSynthesize("bästa burgaren i stan", livePlaces, { language: "sv" });
  const resultEn = retrieveAndSynthesize("best burger in town", livePlaces, { language: "en" });

  assert.ok(resultSv.recommendedPlaces.length > 0, "Swedish burger search should return results");
  assert.ok(resultEn.recommendedPlaces.length > 0, "English burger search should return results");

  const namesSv = resultSv.recommendedPlaces.map((p) => p.name);
  const namesEn = resultEn.recommendedPlaces.map((p) => p.name);

  // Both should prioritize top-rated independent burger venues like Franky's or Lily's or Bun Meat Bun
  assert.ok(namesSv.some((n) => n.includes("Franky") || n.includes("Lily") || n.includes("Bun Meat Bun")), `Expected top burger venue in Swedish, got: ${namesSv.join(", ")}`);
  assert.ok(namesEn.some((n) => n.includes("Franky") || n.includes("Lily") || n.includes("Bun Meat Bun")), `Expected top burger venue in English, got: ${namesEn.join(", ")}`);

  // Burgerdudes-verified venues are prioritized in top cards
  const topBurgerCards = resultSv.cards.map((c) => c.name);
  assert.ok(topBurgerCards.some((n) => n.includes("Franky") || n.includes("Lily") || n.includes("Rockin Grill") || n.includes("Bun Meat Bun") || n.includes("Curbside") || n.includes("Stekt") || n.includes("Funky Chicken")));

  const idsSv = resultSv.recommendedPlaces.map((place) => place.id);
  assert.equal(idsSv.length, new Set(idsSv).size, "Should not return duplicate place ids in results");
  assert.ok(resultSv.recommendedPlaces.length > resultSv.cards.length, "Burger cuisine browse should list all matches on the map");

  // Commercial chain O'Learys should be excluded
  assert.equal(namesSv.some((n) => n.toLowerCase().includes("o'learys") || n.toLowerCase().includes("olearys")), false);
  assert.equal(namesEn.some((n) => n.toLowerCase().includes("o'learys") || n.toLowerCase().includes("olearys")), false);
});

test("concierge search input has exact aria-label and top-nav CONCIERGE and OnboardingModal focus input", async () => {
  const appSource = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");

  assert.equal(
    appSource.includes('aria-label={lang === "sv" ? "Sök ställe, kök, område eller fråga" : "Search place, cuisine, region or ask"}'),
    true,
  );
  assert.equal(appSource.includes("focusSearchInput()"), true);
  assert.equal(appSource.includes('onOpenConcierge={focusSearchInput}'), true);
  assert.equal(appSource.includes('href="#concierge"'), true);
});

test("RAG retrieveAndSynthesize lists ALL places in region when user writes Gamla Stan, gamlastan, or any district", () => {
  const resultGamlaStan = retrieveAndSynthesize("Gamla Stan", livePlaces, { language: "sv" });
  const resultGamlaStanLower = retrieveAndSynthesize("gamla stan", livePlaces, { language: "sv" });
  const resultGamlastan = retrieveAndSynthesize("gamlastan", livePlaces, { language: "sv" });

  // With Vapiano commercial chain excluded and Thatsup/Visit Stockholm Open API openings added, there are 136 eligible independent places in Gamla Stan.
  const gamlaStanCount = 136;
  assert.equal(resultGamlaStan.cards.length, gamlaStanCount, `Should return all ${gamlaStanCount} places in Gamla Stan`);
  assert.equal(resultGamlaStanLower.cards.length, gamlaStanCount, "Case-insensitive query should also return all places");
  assert.equal(resultGamlastan.cards.length, gamlaStanCount, "Compound word gamlastan should also return all places");
  assert.equal(resultGamlaStan.recommendedPlaces.length, gamlaStanCount);

  assert.ok(
    resultGamlaStan.intro.includes(`alla ${gamlaStanCount} ställen i Gamla Stan`),
    `Intro should state all ${gamlaStanCount} places in Gamla Stan, got: ${resultGamlaStan.intro}`,
  );

  // Riddarholmen (4 places: Riddaren Mat & Catering, Mälardrottningen Brasserie Hutton, Lilla Gästabud, Gamla Riksarkivet)
  const resultRiddarholmen = retrieveAndSynthesize("Riddarholmen", livePlaces, { language: "sv" });
  assert.equal(resultRiddarholmen.cards.length, 4, "Should return all 4 places in Riddarholmen");
  assert.ok(resultRiddarholmen.intro.includes("alla 4 ställen i Riddarholmen"));

  // Skeppsholmen (2 places: Café Skeppsholmen, Harö Krog)
  const resultSkeppsholmen = retrieveAndSynthesize("Skeppsholmen", livePlaces, { language: "sv" });
  assert.equal(resultSkeppsholmen.cards.length, 2, "Should return all 2 places in Skeppsholmen");
  assert.ok(resultSkeppsholmen.intro.includes("alla 2 ställen i Skeppsholmen"));

  // Gärdet (39 places)
  const resultGardet = retrieveAndSynthesize("Gärdet", livePlaces, { language: "sv" });
  assert.equal(resultGardet.cards.length, 39, "Should return all 39 places in Gärdet");
  assert.ok(resultGardet.intro.includes("alla 39 ställen i Gärdet"));

  // Kransen (49 places with Midsommarkransen restored from Södermalm)
  const resultKransen = retrieveAndSynthesize("Kransen", livePlaces, { language: "sv" });
  assert.equal(resultKransen.cards.length, 49, "Should return all 49 places in Kransen");
  assert.ok(resultKransen.intro.includes("alla 49 ställen i Kransen"));

  // Norra Djurgården (62 places in KTH, Albano, Frescati, Bergianska, Stora Skuggan, Norra Djurgårdsstaden; Taste by Nordrest corporate canteen excluded)
  const resultNorraDjurgarden = retrieveAndSynthesize("Norra Djurgården", livePlaces, { language: "sv" });
  assert.equal(resultNorraDjurgarden.cards.length, 62, "Should return all 62 places in Norra Djurgården");
  assert.ok(resultNorraDjurgarden.intro.includes("alla 62 ställen i Norra Djurgården"));

  // Vasastan (406 unique branches including Birkastan, curated Bord, Soyokaze, Thatsup, Visit Stockholm Open API, Bishops Arms, and Molly Malone's Odenplan; true same-street duplicates like Ritorno Odengatan 80-82 are deduplicated)
  const resultVasastan = retrieveAndSynthesize("Vasastan", livePlaces, { language: "sv" });
  assert.equal(resultVasastan.cards.length, 406, "Should return all 406 unique Vasastan branches");

  // Non-cuisine browse query still capped at 5 on map and in answer
  const resultGeneric = retrieveAndSynthesize("cardamom bun and filter coffee", livePlaces);
  assert.ok(resultGeneric.cards.length <= 5, "Non-cuisine browse queries must remain capped at top 5 recommendations");
  assert.ok(resultGeneric.recommendedPlaces.length <= 5, "Non-cuisine browse queries must not expand the map pin set");
});

test("extractStructuredFilters parses Swedish Chinese cuisine keywords", () => {
  assert.deepEqual(extractStructuredFilters("kinaställen på kungsholmen").cuisines, ["chinese"]);
  assert.deepEqual(extractStructuredFilters("kinaställe kungsholmen").cuisines, ["chinese"]);
  assert.deepEqual(extractStructuredFilters("bästa kinastället i stan").cuisines, ["chinese"]);
  assert.deepEqual(extractStructuredFilters("kinarestauranger i stockholm").cuisines, ["chinese"]);
  assert.deepEqual(extractStructuredFilters("kinakrog på söder").cuisines, ["chinese"]);
  assert.deepEqual(extractStructuredFilters("kinamat").cuisines, ["chinese"]);
  assert.deepEqual(extractStructuredFilters("dumplings och dim sum").cuisines, ["chinese"]);
});

test("RAG retrieveAndSynthesize returns all Chinese places on Kungsholmen for 'kinaställen på kungsholmen'", () => {
  const result = retrieveAndSynthesize("kinaställen på kungsholmen", livePlaces, { language: "sv" });

  assert.equal(result.status, "ok");
  assert.ok(result.cards.length >= 11, `Should return all confirmed Chinese places on Kungsholmen, got ${result.cards.length}`);
  assert.ok(result.intro.includes(`alla ${result.cards.length} ställen i Kungsholmen`));

  const names = result.cards.map((c) => c.name);
  assert.ok(names.includes("Eat East"));
  assert.ok(names.includes("Restaurang Hong Kong"));
  assert.ok(names.includes("Plus 86"));
  assert.ok(names.includes("Hangchow"));
  assert.ok(names.includes("China Corner"));
  assert.ok(names.includes("Lao Wai"));
  assert.ok(names.includes("Stråket"));
  assert.ok(names.includes("Ox Lan"));
  assert.ok(names.includes("Weidao"));

  for (const card of result.cards) {
    assert.equal(card.area, "Kungsholmen");
  }
});

test("RAG retrieveAndSynthesize matches '450 Gradi' for '450 grader' without false matching '800 Grader'", () => {
  const result = retrieveAndSynthesize("450 grader", livePlaces, { language: "sv" });

  assert.equal(result.status, "ok");
  const names = result.recommendedPlaces.map((p) => p.name);
  assert.ok(names.includes("450 Gradi"), "Should match 450 Gradi");
  assert.equal(names.includes("800 Grader") || names.includes("800 grader"), false, "Must not false-match 800 Grader");
});

test("RAG retrieveAndSynthesize matches '450 Gradi' for '450 gradi' without false-matching 'Gradi'", () => {
  const result = retrieveAndSynthesize("450 gradi", livePlaces, { language: "sv" });

  assert.equal(result.status, "ok");
  const names = result.recommendedPlaces.map((p) => p.name);
  assert.ok(names.includes("450 Gradi"), "Should match 450 Gradi");
  assert.equal(names.includes("Gradi"), false, "Must not false-match Gradi on 450 gradi query");
});

test("RAG retrieveAndSynthesize matches '800 Grader' for '800 grader' without matching '450 Gradi'", () => {
  const result = retrieveAndSynthesize("800 grader", livePlaces, { language: "sv" });

  assert.equal(result.status, "ok");
  const names = result.recommendedPlaces.map((p) => p.name);
  assert.ok(names.includes("800 Grader") || names.includes("800 grader"), "Should match 800 Grader");
  assert.equal(names.includes("450 Gradi"), false, "Must not false-match 450 Gradi");
});

test("RAG retrieveAndSynthesize provides webSearch fallback when 450 Gradi is absent", () => {
  const placesWithout450 = livePlaces.filter((p) => p.id !== 450000001);
  const result = retrieveAndSynthesize("450 grader", placesWithout450, { language: "sv" });

  assert.equal(result.status, "clarification");
  assert.equal(result.recommendedPlaces.length, 0);
  assert.ok(result.webSearch, "Web search fallback must trigger when no catalog place matches");
  assert.equal(result.webSearch.query, "450 grader");
  assert.ok(result.webSearch.links.length >= 3);
});

test("RAG retrieveAndSynthesize handles semantic bar and drinks retrieval for 'Bästa baren i stan'", () => {
  const result = retrieveAndSynthesize("Bästa baren i stan", livePlaces, { language: "sv" });
  assert.equal(result.status, "ok");
  assert.ok(result.recommendedPlaces.length >= 20, `Expected at least 20 bars on map, got ${result.recommendedPlaces.length}`);
  assert.equal(result.cards.length, 5, "Card picks should be capped at top 5 recommendations");

  const topCardNames = result.cards.map((c) => c.name);
  // Ensure top picks are real, curated Stockholm drinking spots
  const knownTopBars = [
    "A Bar Called Gemma",
    "Lucy's Flower Shop",
    "Tjoget",
    "Bar Montan",
    "Savant Bar",
    "Tyge & Sessil",
    "Röda Huset",
    "Pharmarium",
    "Grus Grus",
    "Restaurant Akkurat",
    "Erlands",
    "Bar Agrikultur",
    "Riche Fenix",
  ];
  const matchedTopBars = topCardNames.filter((name) => knownTopBars.includes(name));
  assert.ok(matchedTopBars.length >= 3, `Expected at least 3 renowned bars in top 5, got: ${topCardNames.join(", ")}`);

  // Verify non-drinking venues (salad bar, etc.) are excluded
  const allNames = result.recommendedPlaces.map((p) => p.name.toLowerCase());
  assert.equal(allNames.some((name) => name.includes("mix'n'go") || name.includes("salad bar")), false, "Must never return salad bars for bar queries");

  assert.ok(result.intro.includes("bekräftade barer och pubar"), `Intro should mention bars and pubs, got: ${result.intro}`);
});

test("RAG retrieveAndSynthesize handles cocktail bars and wine bars queries conceptually", () => {
  const cocktails = retrieveAndSynthesize("Bästa cocktailbaren i stan", livePlaces, { language: "sv" });
  assert.equal(cocktails.status, "ok");
  const cocktailCardNames = cocktails.cards.map((c) => c.name);
  assert.ok(cocktailCardNames.includes("A Bar Called Gemma") || cocktailCardNames.includes("Lucy's Flower Shop") || cocktailCardNames.includes("Tjoget"));
  assert.ok(cocktails.intro.includes("cocktailbarer"));

  const wineBars = retrieveAndSynthesize("Vinbar i Stockholm", livePlaces, { language: "sv" });
  assert.equal(wineBars.status, "ok");
  const wineCardNames = wineBars.cards.map((c) => c.name);
  assert.ok(wineCardNames.includes("Savant Bar") || wineCardNames.includes("Tyge & Sessil") || wineCardNames.includes("Grus Grus") || wineCardNames.includes("Folie"));
  assert.ok(wineBars.intro.includes("vinbarer"));
});

test("extractStructuredFilters and intent morphological stemming handles Swedish inflected forms", () => {
  const barFilter = extractStructuredFilters("bästa baren i stan");
  assert.deepEqual(barFilter.cuisines, ["bar"]);

  const pubFilter = extractStructuredFilters("trevliga puben");
  assert.deepEqual(pubFilter.cuisines, ["pub"]);

  const pizzaFilter = extractStructuredFilters("bästa pizzerian");
  assert.deepEqual(pizzaFilter.cuisines, ["pizza"]);

  const burgerFilter = extractStructuredFilters("godaste burgaren");
  assert.deepEqual(burgerFilter.cuisines, ["burger"]);
});

test("RAG retrieveAndSynthesize handles Swedish definite concept queries like Ölen, Vinet, Krogen, Pizzan, Hamburgaren, Puben, Kinesiska", () => {
  const olen = retrieveAndSynthesize("Ölen", livePlaces, { language: "sv" });
  assert.equal(olen.status, "ok");
  assert.ok(olen.recommendedPlaces.length >= 5);
  assert.ok(olen.intro.includes("pubar och ölbarer"));

  const vinet = retrieveAndSynthesize("Vinet", livePlaces, { language: "sv" });
  assert.equal(vinet.status, "ok");
  assert.ok(vinet.recommendedPlaces.length >= 5);
  assert.ok(vinet.intro.includes("vinbarer"));

  const pizzan = retrieveAndSynthesize("Pizzan", livePlaces, { language: "sv" });
  assert.equal(pizzan.status, "ok");
  assert.ok(pizzan.recommendedPlaces.length >= 50);

  const burgaren = retrieveAndSynthesize("Hamburgaren", livePlaces, { language: "sv" });
  assert.equal(burgaren.status, "ok");
  assert.ok(burgaren.recommendedPlaces.length >= 20);

  const krogen = retrieveAndSynthesize("Krogen", livePlaces, { language: "sv" });
  assert.equal(krogen.status, "ok");
  assert.ok(krogen.recommendedPlaces.length >= 10);
});

test("RAG retrieveAndSynthesize guides user with helpful follow-up question when RAG is not sure", () => {
  const result = retrieveAndSynthesize("hittaintehär12345", livePlaces, { language: "sv" });
  assert.equal(result.status, "clarification");
  assert.equal(result.abstentionReason, "no_verified_match");
  assert.equal(result.recommendedPlaces.length, 0);
  assert.ok(result.intro.includes("Jag förstod sökningen men hittade ingen verifierad träff"));
});

test("RAG full-text search indexes editorial notes and complex descriptive queries across catalog", () => {
  const husman = retrieveAndSynthesize("husmanskost", livePlaces, { language: "sv" });
  assert.equal(husman.status, "ok");
  assert.ok(husman.cards.length >= 1, "Must return venues offering husmanskost");

  const caskAle = retrieveAndSynthesize("cask ale", livePlaces, { language: "sv" });
  assert.equal(caskAle.status, "ok");
  assert.ok(caskAle.cards.some((c) => c.name === "Tudor Arms" || c.name === "Restaurant Akkurat"), "Must find British/ale pubs mentioned in editorial notes");

  const neapolitan = retrieveAndSynthesize("napolitansk surdegspizza", livePlaces, { language: "sv" });
  assert.equal(neapolitan.status, "ok");
  assert.ok(neapolitan.cards.length >= 3, "Must return authentic Neapolitan pizza spots like 450 Gradi");
  assert.ok(neapolitan.cards.some((c) => c.name.includes("450 Gradi") || c.name.includes("Napolitanska") || c.name.includes("800 Grader")));
});

test("Dirty Taco is included in Mexican cuisine and recommended for best tacos queries", () => {
  const tacoRes = retrieveAndSynthesize("bästa tacos i stan", livePlaces, { language: "sv" });
  assert.equal(tacoRes.status, "ok");
  assert.ok(tacoRes.cards.length >= 3);
  assert.ok(tacoRes.cards.some((c) => c.name === "Dirty Taco"), "Must recommend Dirty Taco for best tacos queries");
  assert.equal(tacoRes.cards[0].name, "Dirty Taco", "Dirty Taco must be prioritized in top recommendations for best tacos");
});

test("Curated sources and awards queries prioritize recognized fine dining & award winners", () => {
  const michelinRes = retrieveAndSynthesize("Guide Michelin", livePlaces, { language: "sv" });
  assert.equal(michelinRes.status, "ok");
  assert.ok(michelinRes.cards.length >= 3);
  assert.ok(
    michelinRes.cards.some((c) => ["Operakällaren", "Ekstedt", "Allegrine", "Frantzén", "AIRA"].includes(c.name)),
    "Must recommend top verified Michelin venues for Guide Michelin queries",
  );

  const svdRes = retrieveAndSynthesize("SvD", livePlaces, { language: "sv" });
  assert.equal(svdRes.status, "ok");
  assert.ok(svdRes.cards.length >= 3);

  const dnRes = retrieveAndSynthesize("Dagens Nyheter", livePlaces, { language: "sv" });
  assert.equal(dnRes.status, "ok");
  assert.ok(dnRes.cards.length >= 3);
});

test("Fish and seafood queries (SV & EN) return seafood restaurants beyond literal name matches", () => {
  for (const query of ["äta fisk", "I want to eat fish", "bra fiskrestaurang"]) {
    const res = retrieveAndSynthesize(query, livePlaces, { language: query.startsWith("I ") ? "en" : "sv" });
    assert.equal(res.status, "ok", `Expected ok status for "${query}"`);
    assert.ok(res.cards.length >= 3, `Expected at least 3 cards for "${query}"`);
    assert.ok(
      res.cards.some((c) => c.name === "Sturehof" || c.name === "Wasahof"),
      `Expected seafood classics without literal "fish/fisk" in name (Sturehof/Wasahof) for "${query}", got: ${res.cards.map((c) => c.name).join(", ")}`,
    );
  }
});

test("Meat, vegetarian, vegan, husman/Swedish, Greek, Spanish, Italian, Lebanese, and Ethiopian queries return rich results", () => {
  const cases = [
    { query: "Jag vill äta kött", lang: "sv" },
    { query: "I want to eat meat", lang: "en" },
    { query: "äta vegetariskt", lang: "sv" },
    { query: "vegansk restaurang", lang: "sv" },
    { query: "äta grekiskt", lang: "sv" },
    { query: "äta husman", lang: "sv" },
    { query: "äta svenskt", lang: "sv" },
    { query: "äta spanskt", lang: "sv" },
    { query: "äta italienskt", lang: "sv" },
    { query: "äta libanesiskt", lang: "sv" },
    { query: "äta etiopiskt", lang: "sv" },
  ];
  for (const { query, lang } of cases) {
    const res = retrieveAndSynthesize(query, livePlaces, { language: lang });
    assert.equal(res.status, "ok", `Expected ok status for "${query}"`);
    assert.ok(res.cards.length >= 3, `Expected at least 3 cards for "${query}", got ${res.cards.length}`);
  }
  const husmanRes = retrieveAndSynthesize("äta husman", livePlaces, { language: "sv" });
  const svensktRes = retrieveAndSynthesize("äta svenskt", livePlaces, { language: "sv" });
  assert.deepEqual(
    husmanRes.cards.map((c) => c.name),
    svensktRes.cards.map((c) => c.name),
    "äta husman and äta svenskt should map to the same Swedish/husman cuisine ranking",
  );
});

test("Waterfront queries ('Jag vill ha sjöutsikt', 'sjöutsikt', 'waterfront restaurant') return real Stockholm waterfront venues with coordinates", () => {
  for (const query of ["Jag vill ha sjöutsikt", "sjöutsikt", "waterfront restaurant"]) {
    const res = retrieveAndSynthesize(query, livePlaces, { language: "sv" });
    assert.equal(res.status, "ok", `Expected ok status for "${query}"`);
    assert.ok(res.cards.length >= 3, `Expected at least 3 waterfront cards for "${query}", got ${res.cards.length}`);
    for (const card of res.cards) {
      assert.equal(typeof card.latitude, "number", `${card.name} should have latitude`);
      assert.equal(typeof card.longitude, "number", `${card.name} should have longitude`);
      assert.ok(!/boulebar|mister york/i.test(card.name), `"${query}" must not match unrelated venue "${card.name}"`);
    }
  }
  const sjoutsikt = retrieveAndSynthesize("sjöutsikt", livePlaces, { language: "sv" });
  assert.ok(
    sjoutsikt.cards.some((c) => /fotografiska|fåfängan|stallmästaregården|thaiboat|mälarpaviljongen|djurgårdsbrunn/i.test(c.name)),
    "sjöutsikt should include iconic Stockholm waterfront venues",
  );
});

test("processConciergeQuery falls back to ASSETS snapshot without 503 when heavy D1 join fails but publication visibility succeeds", async () => {
  const sampleWaterfront = livePlaces.filter((p) => /fotografiska|djurgårdsbrunn|stallmästaregården/i.test(p.name));
  const DB = {
    prepare(query) {
      return {
        async all() {
          if (/validation_label\s*=\s*'closed_wrong_category'/i.test(query)) {
            return { results: [] };
          }
          throw new Error("D1 heavy join timeout");
        },
      };
    },
  };
  const env = {
    DB,
    ASSETS: { fetch: async () => Response.json({ places: sampleWaterfront }) },
  };
  const response = await processConciergeQuery("Jag vill ha sjöutsikt", env, { language: "sv" }, false, "https://motkarta.test");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, "ok");
  assert.ok(body.cards.length >= 1);
});

test("all 6 top EN and SV popular Concierge prompts return real Stockholm results including Vasastan tacos, Zinkensdamm bakeries, and Gamla Stan bistros", async () => {
  const { DEFAULT_CONCIERGE_PROMPTS, DEFAULT_CONCIERGE_PROMPTS_EN } = await import("../lib/db-sources-prompts.ts");
  const stockholmLocation = { latitude: 59.3326, longitude: 18.0649 };

  for (const prompt of DEFAULT_CONCIERGE_PROMPTS_EN.slice(0, 6)) {
    const res = retrieveAndSynthesize(prompt, livePlaces, {
      language: "en",
      ...(prompt.includes("near me") ? { location: stockholmLocation } : {}),
    });
    assert.equal(res.status, "ok", `Expected ok status for EN prompt "${prompt}", got ${res.status}`);
    assert.ok(res.cards.length >= 2, `Expected >= 2 cards for EN prompt "${prompt}", got ${res.cards.length}`);
  }

  for (const prompt of DEFAULT_CONCIERGE_PROMPTS.slice(0, 6)) {
    const res = retrieveAndSynthesize(prompt, livePlaces, {
      language: "sv",
      ...(prompt.includes("nära mig") ? { location: stockholmLocation } : {}),
    });
    assert.equal(res.status, "ok", `Expected ok status for SV prompt "${prompt}", got ${res.status}`);
    assert.ok(res.cards.length >= 2, `Expected >= 2 cards for SV prompt "${prompt}", got ${res.cards.length}`);
  }

  const vasastanTacos = retrieveAndSynthesize("best Mexican tacos in Vasastan", livePlaces, { language: "en" });
  const tacoNames = vasastanTacos.cards.map((c) => c.name);
  assert.ok(tacoNames.some((n) => /xulo/i.test(n)), `Expected Xulo in Vasastan tacos, got ${tacoNames.join(", ")}`);
  assert.ok(tacoNames.some((n) => /yono sabo/i.test(n)), `Expected Yono Sabo in Vasastan tacos, got ${tacoNames.join(", ")}`);
  assert.ok(tacoNames.some((n) => /the border/i.test(n)), `Expected The Border in Vasastan tacos, got ${tacoNames.join(", ")}`);

  const svBistro = retrieveAndSynthesize("familjeägd fransk bistro med bra vin i Gamla Stan", livePlaces, { language: "sv" });
  assert.ok(svBistro.cards.some((c) => /pastis/i.test(c.name)), "Expected Pastis for SV Gamla Stan French bistro with great wine");
  assert.ok(svBistro.cards.some((c) => /bistro marie/i.test(c.name)), "Expected Bistro Marie for SV Gamla Stan French bistro with great wine");

  const zinkenBakery = retrieveAndSynthesize("artisan bakery with sourdough bread in Zinkensdamm", livePlaces, { language: "en" });
  assert.ok(zinkenBakery.cards.some((c) => /svedjan bageri/i.test(c.name)), "Expected Svedjan Bageri for Zinkensdamm sourdough bakery");
  assert.equal(zinkenBakery.cards.some((c) => /bageri petrus/i.test(c.name)), false, "Permanently closed Bageri Petrus must not be recommended");
});





