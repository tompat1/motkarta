import { extractStructuredFilters } from "../../lib/concierge/filters.ts";
import {
  allCuisines,
  cuisineLabel,
  kindFilterLabel,
  type CuisineFilter,
  type EstablishmentFilter,
  type Language,
} from "./shared.ts";

export interface ActiveFilterSnapshot {
  kind: EstablishmentFilter;
  cuisine: CuisineFilter;
  selectedTags: string[];
  seasonalFilterActive: boolean;
  seasonalLabel?: string;
  selectedSourceLabel?: string | null;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const KIND_ALIGNMENT_PATTERNS: Record<string, RegExp> = {
  "Specialty coffee": /\b(coffee|kaffe|cafe|kafe|fika|espresso|latte|roastery|rosteri|specialty|specialkaffe)\b/i,
  Café: /\b(coffee|kaffe|cafe|kafe|fika|espresso|latte|roastery|rosteri|specialty|specialkaffe|konditori|bulle|bun)\b/i,
  Bakery: /\b(bakery|bageri|bagerier|konditori|sourdough|surdeg|bread|brod|bun|buns|bulle|bullar|kardemumma|cardamom|kanelbulle|cinnamon|pastry|pastries|croissant|semla)\b/i,
  Restaurant: /\b(restaurant|restaurang|restauranger|dinner|middag|lunch|brunch|bistro|brasserie|trattoria|krog|eat|ata|food|mat|taco|tacos|pizza|pasta|burger|sushi|ramen|dumpling|pierogi|husman)\b/i,
  Curated: /\b(curated|utvalda|guide|white guide|michelin|visit stockholm)\b/i,
  Latest: /\b(latest|senaste|nyoppnat|new opening|nytt)\b/i,
};

const TAG_ALIGNMENT_PATTERNS: Record<string, RegExp> = {
  "dog friendly": /\b(dog|dogs|hund|hundar|hundvanlig\w*|tasstipset)\b/i,
  "wi-fi": /\b(wifi|wi-fi|internet|work|jobba|plugga|laptop)\b/i,
  "hidden gems": /\b(hidden gem|hidden gems|dold parla|dolda parlor|underestimated|underrated|overlooked)\b/i,
  "wine bar": /\b(wine|vin|vinbar|naturvin|natural wine)\b/i,
  "cocktail bar": /\b(cocktail|cocktails|drink|drinkar|speakeasy)\b/i,
  "pub & beer": /\b(pub|beer|ol|olbar|olhall|craft beer|hantverksol|taproom)\b/i,
};

const CUISINE_DISH_ALIGNMENT_PATTERNS: Record<string, RegExp> = {
  italian: /\b(pasta|pastan|pizza|pizzan|pizzeria|trattoria|osteria|risotto|lasagne|gnocchi|napolitansk|neapolitan)\b/i,
  mexican: /\b(taco|tacos|burrito|burritos|taqueria|mezcal|quesadilla|nachos)\b/i,
  japanese: /\b(sushi|ramen|izakaya|yakitori|omakase|gyoza|matcha)\b/i,
  french: /\b(bistro|brasserie|croissant|crepe|crepes|bouillabaisse)\b/i,
  swedish: /\b(husman|husmanskost|kottbullar|meatballs|smorgasbord|sill|skagen)\b/i,
  indian: /\b(curry|naan|tandoori|biryani|tikka|masala)\b/i,
  thai: /\b(pad thai|thaiboat|tom yum|green curry|red curry)\b/i,
  chinese: /\b(dumpling|dumplings|dim sum|noodles|nudlar|sichuan|cantonese)\b/i,
  korean: /\b(bibimbap|kimchi|bulgogi|korean bbq)\b/i,
  polish: /\b(pierogi|piroger)\b/i,
};

const SEASONAL_ALIGNMENT_PATTERN = /\b(julbord|christmas|semla|semlor|uteservering|terrace|patio|outdoor|sommar|summer|vinter|winter|host|autumn|var|spring)\b/i;

export function hasActiveConciergeLimitingFilters(snapshot: ActiveFilterSnapshot): boolean {
  return (
    (snapshot.kind !== "All places" && snapshot.kind !== "Saved") ||
    snapshot.cuisine !== allCuisines ||
    snapshot.selectedTags.length > 0 ||
    snapshot.seasonalFilterActive ||
    Boolean(snapshot.selectedSourceLabel)
  );
}

export function getActiveFilterLabels(snapshot: ActiveFilterSnapshot, lang: Language): string[] {
  const labels: string[] = [];
  if (snapshot.kind !== "All places" && snapshot.kind !== "Saved") {
    labels.push(kindFilterLabel(snapshot.kind, lang));
  }
  if (snapshot.cuisine !== allCuisines) {
    labels.push(cuisineLabel(snapshot.cuisine, lang));
  }
  for (const tag of snapshot.selectedTags) {
    if (tag === "Dog friendly") labels.push(lang === "sv" ? "Hundvänligt" : "Dog friendly");
    else if (tag === "Hidden gems") labels.push(lang === "sv" ? "Dolda pärlor" : "Hidden gems");
    else if (tag === "Wine bar") labels.push(lang === "sv" ? "Vinbar" : "Wine bar");
    else if (tag === "Cocktail bar") labels.push(lang === "sv" ? "Cocktailbar" : "Cocktail bar");
    else if (tag === "Pub & beer") labels.push(lang === "sv" ? "Pub & öl" : "Pub & beer");
    else labels.push(tag);
  }
  if (snapshot.seasonalFilterActive) {
    labels.push(snapshot.seasonalLabel || (lang === "sv" ? "Säsong" : "Seasonal"));
  }
  if (snapshot.selectedSourceLabel) {
    labels.push(snapshot.selectedSourceLabel);
  }
  return labels;
}

export function queryAlignsWithActiveFilters(queryText: string, snapshot: ActiveFilterSnapshot): boolean {
  const normQuery = normalizeText(queryText);
  if (!normQuery) return true;

  const extracted = extractStructuredFilters(queryText);
  const extractedCuisines = new Set(extracted.cuisines.map((c) => normalizeText(c)));

  if (snapshot.cuisine !== allCuisines) {
    const activeCuisineNorm = normalizeText(snapshot.cuisine);
    const activeCuisineSv = normalizeText(cuisineLabel(snapshot.cuisine, "sv"));
    const dishPattern = CUISINE_DISH_ALIGNMENT_PATTERNS[activeCuisineNorm];
    const matchesCuisine =
      extractedCuisines.has(activeCuisineNorm) ||
      normQuery.includes(activeCuisineNorm) ||
      (activeCuisineSv.length >= 3 && normQuery.includes(activeCuisineSv)) ||
      Boolean(dishPattern?.test(normQuery));
    if (!matchesCuisine) return false;
  }

  if (snapshot.kind !== "All places" && snapshot.kind !== "Saved") {
    const pattern = KIND_ALIGNMENT_PATTERNS[snapshot.kind];
    const hasMealCuisine = snapshot.kind === "Restaurant" && extractedCuisines.size > 0;
    if (pattern && !pattern.test(normQuery) && !hasMealCuisine) {
      return false;
    }
  }

  for (const tag of snapshot.selectedTags) {
    const tagNorm = normalizeText(tag);
    const pattern = TAG_ALIGNMENT_PATTERNS[tagNorm];
    if (pattern) {
      if (!pattern.test(normQuery)) return false;
    } else if (!normQuery.includes(tagNorm)) {
      return false;
    }
  }

  if (snapshot.seasonalFilterActive) {
    const seasonNorm = snapshot.seasonalLabel ? normalizeText(snapshot.seasonalLabel) : "";
    if (!SEASONAL_ALIGNMENT_PATTERN.test(normQuery) && (!seasonNorm || !normQuery.includes(seasonNorm))) {
      return false;
    }
  }

  if (snapshot.selectedSourceLabel) {
    const sourceNorm = normalizeText(snapshot.selectedSourceLabel);
    if (!sourceNorm || !normQuery.includes(sourceNorm)) {
      return false;
    }
  }

  return true;
}

export function shouldPromptFilterReset(queryText: string, snapshot: ActiveFilterSnapshot): boolean {
  if (queryText.trim().length < 3) return false;
  if (!hasActiveConciergeLimitingFilters(snapshot)) return false;
  return !queryAlignsWithActiveFilters(queryText, snapshot);
}
