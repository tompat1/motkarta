import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { allCuisines, kindFilterLabel, listContextLabel } from "../src/app/shared.ts";
import { extractStructuredFilters } from "../lib/concierge/filters.ts";
import {
  getPlaceDrinkCategory,
} from "../src/lib/drinkCategories.ts";

const rawPlacesData = JSON.parse(await readFile(new URL("../public/data/places.json", import.meta.url), "utf8"));
const livePlaces = rawPlacesData.places ?? rawPlacesData;

test("Fresh picks uses clean label without hardcoded emoji", () => {
  assert.equal(kindFilterLabel("Fresh", "sv"), "Färska tips");
  assert.equal(kindFilterLabel("Fresh", "en"), "Fresh picks");
});

test("result list header describes the active list context", () => {
  const base = { lang: "en", cuisine: allCuisines, selectedTags: [], hasQuery: false };

  assert.equal(listContextLabel({ ...base, kind: "Fresh" }), "Fresh picks");
  assert.equal(listContextLabel({ ...base, kind: "Restaurant" }), "Restaurant");
  assert.equal(listContextLabel({ ...base, kind: "Bakery" }), "Bakery");
  assert.equal(
    listContextLabel({ ...base, kind: "All places", seasonalLabel: "Julbord" }),
    "Julbord",
  );
  assert.equal(
    listContextLabel({ ...base, kind: "Restaurant", cuisine: "italian" }),
    "Italian",
  );
});

test("Fresh picks button renders Lightning icon instead of AI Sparkle icon", async () => {
  const mobileSource = await readFile(new URL("../src/components/MobileFilterBottomSheet.tsx", import.meta.url), "utf8");
  const desktopSource = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");

  // Mobile bottom sheet uses Lightning for Fresh picks, not Sparkle (hidden gems)
  assert.match(mobileSource, /item === "Fresh" \? \(\s*<Lightning/);
  // Desktop chips use Lightning for Fresh picks, not Sparkle
  assert.match(desktopSource, /item === "Fresh" \? <Lightning/);
});

test("Bar and drink sub-filters are exposed in desktop and mobile controls", async () => {
  const mobileSource = await readFile(new URL("../src/components/MobileFilterBottomSheet.tsx", import.meta.url), "utf8");
  const desktopSource = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");

  assert.match(mobileSource, /selectedTags\.includes\("Wine bar"\)/);
  assert.match(mobileSource, /selectedTags\.includes\("Cocktail bar"\)/);
  assert.match(mobileSource, /selectedTags\.includes\("Pub & beer"\)/);

  assert.match(desktopSource, /selectedTags\.includes\("Wine bar"\)/);
  assert.match(desktopSource, /selectedTags\.includes\("Cocktail bar"\)/);
  assert.match(desktopSource, /selectedTags\.includes\("Pub & beer"\)/);
});

test("Wine bar filter matches curated wine venues in Stockholm", () => {
  const wineBars = livePlaces.filter((p) => {
    const searchStr = [p.name, p.kind, p.cuisine || "", ...(p.tags || []), p.note || ""].join(" ").toLowerCase();
    const placeTags = (p.tags ?? []).map((t) => t.toLowerCase());
    return (
      searchStr.includes("wine bar") ||
      searchStr.includes("vinbar") ||
      searchStr.includes("wine") ||
      searchStr.includes("vin") ||
      placeTags.some((pt) => ["vinbar", "wine bar", "vin", "wine", "natural wine", "naturvin"].includes(pt) || pt.includes("vin") || pt.includes("wine"))
    );
  });

  assert.ok(wineBars.length >= 10, `Expected at least 10 wine bars, found ${wineBars.length}`);
  const names = wineBars.map((p) => p.name.toLowerCase());
  assert.ok(names.some((n) => n.includes("savant bar")));
  assert.ok(names.some((n) => n.includes("grus grus")));
  assert.ok(names.some((n) => n.includes("ambar")));
  assert.ok(names.some((n) => n.includes("bar montan")));
});

test("Cocktail bar filter matches curated cocktail venues in Stockholm", () => {
  const cocktailBars = livePlaces.filter((p) => {
    const searchStr = [p.name, p.kind, p.cuisine || "", ...(p.tags || []), p.note || ""].join(" ").toLowerCase();
    const placeTags = (p.tags ?? []).map((t) => t.toLowerCase());
    return (
      searchStr.includes("cocktail") ||
      searchStr.includes("drink") ||
      placeTags.some((pt) => ["cocktail", "cocktails", "cocktail bar", "cocktailbar", "drinkar"].includes(pt) || pt.includes("cocktail"))
    );
  });

  assert.ok(cocktailBars.length >= 20, `Expected at least 20 cocktail bars, found ${cocktailBars.length}`);
  const names = cocktailBars.map((p) => p.name.toLowerCase());
  assert.ok(names.some((n) => n.includes("tjoget")));
  assert.ok(names.some((n) => n.includes("lucy")));
  assert.ok(names.some((n) => n.includes("gemma")));
  assert.ok(names.some((n) => n.includes("röda huset")));
  assert.ok(names.some((n) => n.includes("pharmarium")));
  assert.ok(names.some((n) => n.includes("hernö gin bar")));
  assert.ok(names.some((n) => n.includes("cadierbaren")));
  assert.ok(names.some((n) => n.includes("tiki room")));
  assert.ok(names.some((n) => n.includes("bar brahe")));
});

test("Pub & beer filter matches curated beer and pub venues in Stockholm", () => {
  const pubVenues = livePlaces.filter((p) => {
    const searchStr = [p.name, p.kind, p.cuisine || "", ...(p.tags || []), p.note || ""].join(" ").toLowerCase();
    const placeTags = (p.tags ?? []).map((t) => t.toLowerCase());
    return (
      searchStr.includes("pub") ||
      searchStr.includes("öl") ||
      searchStr.includes("beer") ||
      searchStr.includes("brewery") ||
      searchStr.includes("bryggeri") ||
      placeTags.some((pt) => ["pub", "öl", "beer", "craft beer", "bryggeri", "brewery", "starköl"].includes(pt) || pt.includes("pub") || pt.includes("beer"))
    );
  });

  assert.ok(pubVenues.length >= 35, `Expected at least 35 pubs/beer bars, found ${pubVenues.length}`);
  const names = pubVenues.map((p) => p.name.toLowerCase());
  assert.ok(names.some((n) => n.includes("svejk")));
  assert.ok(names.some((n) => n.includes("akkurat")));
  assert.ok(names.some((n) => n.includes("stigberget")));
  assert.ok(names.some((n) => n.includes("tudor arms")));
  assert.ok(names.some((n) => n.includes("oliver twist")));
  assert.ok(names.some((n) => n.includes("the churchill arms")));
  assert.ok(names.some((n) => n.includes("tritonia")));
  assert.ok(names.some((n) => n.includes("katarina ölkafé")));
  assert.ok(names.some((n) => n.includes("omaka")));
  assert.ok(names.some((n) => n.includes("stockholm brewing")));
  assert.ok(names.some((n) => n.includes("the bishops arms bellmansgatan")));
  assert.ok(names.some((n) => n.includes("the bishops arms palace sankt eriksgatan")));
  assert.ok(names.some((n) => n.includes("the bishops arms vasagatan")));
  assert.ok(names.some((n) => n.includes("the bishops arms gamla stan")));
  assert.ok(names.some((n) => n.includes("the bishops arms sundbyberg")));
  assert.ok(names.some((n) => n.includes("the bishops arms odengatan")));
  const bishops = pubVenues.filter((p) => p.name.toLowerCase().includes("bishops arms"));
  assert.equal(bishops.length, 6);
  assert.ok(bishops.every((p) => p.priceSEK === "$$"), "All Bishops Arms should have $$ price tier from Thatsup");
});

test("Concierge filters ground vinbar and cocktailbar queries", () => {
  const vinbarFilters = extractStructuredFilters("bästa vinbar på söder");
  assert.ok(vinbarFilters.cuisines.some((t) => ["wine bar", "vinbar", "wine", "vin"].includes(t)));

  const cocktailFilters = extractStructuredFilters("mysig cocktailbar i vasastan");
  assert.ok(cocktailFilters.cuisines.some((t) => ["cocktail", "cocktails", "cocktail bar", "cocktailbar"].includes(t)));
});

test("FoodMap and BarAndPubIcons correctly classify and assign map icons for bars and pubs", async () => {
  const svejk = livePlaces.find((p) => p.name.toLowerCase().includes("svejk"));
  assert.ok(svejk, "Soldaten Svejk should exist in places");
  assert.equal(getPlaceDrinkCategory(svejk), "pub");

  const gemma = livePlaces.find((p) => p.name.toLowerCase().includes("a bar called gemma"));
  assert.ok(gemma, "A Bar Called Gemma should exist in places");
  assert.equal(getPlaceDrinkCategory(gemma), "bar");

  const ambar = livePlaces.find((p) => p.name.toLowerCase().includes("ambar"));
  assert.ok(ambar, "Ambar should exist in places");
  assert.equal(getPlaceDrinkCategory(ambar), "bar");

  // Verify FoodMap.tsx contains the pub and bar marker SVGs
  const foodMapSource = await readFile(new URL("../src/components/FoodMap.tsx", import.meta.url), "utf8");
  assert.match(foodMapSource, /PUB_BEER_STEIN_SVG_CONTENT/);
  assert.match(foodMapSource, /BAR_MARTINI_SVG_CONTENT/);
  assert.match(foodMapSource, /kind-\$\{drinkCategory\}/);

  // Exclude non-alcohol food counters from bar/pub classification
  assert.equal(getPlaceDrinkCategory({ name: "Sushi Bar Kirin", kind: "Restaurant" }), null);
  assert.equal(getPlaceDrinkCategory({ name: "Taco Bar Kungsgatan", kind: "Restaurant" }), null);
  assert.equal(getPlaceDrinkCategory({ name: "Joe & The Juice Bar", kind: "Café" }), null);
});

test("bar chips match whole words, not letters inside other words", async () => {
  const { matchesBarFeature, barFeatureFor } = await import("../src/app/bar-filters.ts");
  const anatolia = rawPlacesData.places.find((p) => p.name === "Anatolia Kolgrill");
  const lavin = rawPlacesData.places.find((p) => p.name === "Restaurang Lavin");
  assert.ok(anatolia && lavin, "fixture places exist");
  // "serving" and "Lavin" contain the letters v-i-n; neither is a wine bar.
  assert.equal(matchesBarFeature(anatolia, "Wine bar"), false);
  assert.equal(matchesBarFeature(lavin, "Wine bar"), false);
  assert.equal(matchesBarFeature({ note: "A public square, follow the path." }, "Pub & beer"), false);
  assert.equal(matchesBarFeature({ note: "Food and drinks all day." }, "Cocktail bar"), false);
  assert.equal(matchesBarFeature({ tags: ["Wine bar"] }, "Wine bar"), true);
  assert.equal(matchesBarFeature({ note: "Liten vinbar med naturviner." }, "Wine bar"), true);
  const omnipollo = rawPlacesData.places.find((p) => p.name === "Omnipollos Flora");
  assert.equal(matchesBarFeature(omnipollo, "Pub & beer"), true);
  assert.equal(matchesBarFeature({ note: "Hantverksöl och pizza." }, "Pub & beer"), false);
  // A restaurant that serves wine or beer is not a wine bar or a pub.
  const ateljen = rawPlacesData.places.find((p) => p.name === "Ateljéns Pizza Slakthusområdet");
  assert.ok(ateljen?.note.includes("vin och öl"));
  assert.equal(matchesBarFeature(ateljen, "Wine bar"), false);
  assert.equal(matchesBarFeature(ateljen, "Pub & beer"), false);
  assert.equal(matchesBarFeature({ note: "Klassiska cocktails till maten." }, "Cocktail bar"), false);
  assert.equal(matchesBarFeature({ tags: ["Bar", "Cocktails"] }, "Cocktail bar"), true);
  assert.equal(matchesBarFeature({ tags: ["Restaurant", "Cocktails"] }, "Cocktail bar"), false);
  assert.equal(matchesBarFeature({ name: "Kasten Bistro & Vinbar" }, "Wine bar"), true);
  // Strict: serving wine or cocktails does not make a restaurant a bar.
  assert.equal(matchesBarFeature({ name: "Carls Food & Wine", tags: ["Restaurant"] }, "Wine bar"), false);
  assert.equal(matchesBarFeature({ tags: ["Restaurant"], note: "Fin vinlista och sommelier." }, "Wine bar"), false);
  assert.equal(matchesBarFeature({ name: "Bar Montan", tags: ["Bar", "Natural Wine"] }, "Wine bar"), true);
  assert.equal(matchesBarFeature({ note: "Cozy wine bar Alba welcomed its first guests." }, "Wine bar"), true);
  // A description naming another venue does not count.
  assert.equal(matchesBarFeature({ note: "Fem år tog det för gänget bakom vinbaren Savant att hitta rätt lokal." }, "Wine bar"), false);
  assert.equal(matchesBarFeature({ note: "A laid-back speakeasy with late-night energy." }, "Cocktail bar"), true);
  assert.equal(barFeatureFor("Vinbar"), "Wine bar");
  assert.equal(barFeatureFor("Dog friendly"), null);
  const wineBars = rawPlacesData.places.filter((p) => matchesBarFeature(p, "Wine bar"));
  assert.ok(wineBars.length > 30, "real wine bars still match");
  assert.ok(wineBars.some((p) => p.name === "Kungsholmens Vinbar"));
});
