import type { PlaceInput, ScoredPlace } from "../../lib/scoring";
import { getAreaAliases, STOCKHOLM_REGIONS } from "../../lib/stockholm-regions.ts";
import type { EstablishmentFilter } from "./shared";
import { freshPickKey, type FreshRankEntry } from "../../lib/fresh-picks.ts";

export function normalizeSearchKey(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export function findDuplicatePlace<T extends PlaceInput>(
  name: string,
  area: string = "",
  places: T[],
): T | null {
  const cleanName = name.trim().toLowerCase();
  if (!cleanName) return null;

  const normTargetName = normalizeSearchKey(cleanName);
  if (!normTargetName) return null;

  const cleanArea = area.trim().toLowerCase();
  const normTargetArea = normalizeSearchKey(cleanArea);

  for (const p of places) {
    const pName = p.name.trim().toLowerCase();
    const pNormName = normalizeSearchKey(pName);

    // 1. Exact case-insensitive match
    if (pName === cleanName) return p;

    // 2. Normalized alphanumeric match (ignores accents, symbols, spaces: "Café Pascal" == "cafe pascal")
    if (pNormName === normTargetName) return p;

    // 3. OSM aliases match
    if (p.osmAliases && Array.isArray(p.osmAliases)) {
      for (const alias of p.osmAliases) {
        if (alias.trim().toLowerCase() === cleanName || normalizeSearchKey(alias) === normTargetName) {
          return p;
        }
      }
    }

    // 4. If area is provided and matches, match substring (e.g. "Belgobaren" in "City" matching "Belgobaren City")
    const pNormArea = p.area ? normalizeSearchKey(p.area) : "";
    if (normTargetArea && pNormArea && (pNormArea.includes(normTargetArea) || normTargetArea.includes(pNormArea))) {
      if (normTargetName.length >= 4 && (pNormName.includes(normTargetName) || normTargetName.includes(pNormName))) {
        return p;
      }
    }

    // 5. Target name contains existing place name + area (e.g. "Café Pascal Vasastan" matching "Café Pascal" in "Vasastan")
    if (pNormArea && pNormName.length >= 4 && normTargetName.includes(pNormName) && normTargetName.includes(pNormArea)) {
      return p;
    }
  }

  return null;
}

export function matchesEstablishmentFilter(
  place: ScoredPlace,
  kind: EstablishmentFilter,
  savedPlaceIds: number[],
  freshRanking: ReadonlyMap<string, FreshRankEntry> = new Map(),
) {
  if (kind === "All places") {
    return true;
  }
  if (kind === "Curated") {
    return isCuratedPlace(place);
  }
  if (kind === "Saved") {
    return savedPlaceIds.includes(place.id);
  }
  if (kind === "Fresh") {
    return freshRanking.has(freshPickKey(place));
  }
  return place.kind === kind;
}

export function isCuratedPlace(place: ScoredPlace) {
  const evidenceLabel = (place.evidenceLabel ?? "").toLowerCase();
  const sourceName = (place.sourceName ?? "").toLowerCase();
  return (
    place.evidence.specialistGuide === 1 ||
    place.evidence.independentEditorial === 1 ||
    evidenceLabel.includes("guide") ||
    evidenceLabel.includes("specialist") ||
    evidenceLabel.includes("visit stockholm") ||
    evidenceLabel.includes("visitstockholm") ||
    evidenceLabel.includes("officiella stadsguiden") ||
    sourceName.includes("husa") ||
    sourceName.includes("visit stockholm") ||
    sourceName.includes("visitstockholm") ||
    sourceName.includes("officiella stadsguiden")
  );
}

const EXACT_DISTRICT_ALIAS_MAP: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  const add = (alias: string, canonical: string) => {
    map.set(alias.toLowerCase().trim(), canonical.toLowerCase());
  };
  for (const region of STOCKHOLM_REGIONS) {
    add(region, region);
  }
  add("gamlastan", "Gamla Stan");
  add("gamla staden", "Gamla Stan");
  add("old town", "Gamla Stan");
  add("söder", "Södermalm");
  add("soder", "Södermalm");
  add("sodermalm", "Södermalm");
  add("vasastaden", "Vasastan");
  add("ostermalm", "Östermalm");
  add("djurgarden", "Djurgården");
  add("norra djurgarden", "Norra Djurgården");
  add("gardet", "Gärdet");
  add("midsommarkransen", "Kransen");
  add("soderort", "Söderort");
  add("vasterort", "Västerort");
  add("vastermalm", "Västermalm");
  return map;
})();

export function resolveExactDistrictQuery(query: string): string | null {
  const cleaned = query
    .trim()
    .toLowerCase()
    .replace(/\b(hidden gems?|dolda pärlor|dolda parlor|dold pärla|dold parla)\b/gi, "")
    .replace(/^[,\s?.!]+|[,\s?.!]+$/g, "");
  if (!cleaned) return null;
  return EXACT_DISTRICT_ALIAS_MAP.get(cleaned) ?? null;
}

const SEARCH_STOP_WORDS = new Set([
  "och", "på", "i", "med", "för", "från", "till", "av", "som", "är", "en", "ett", "den", "det", "de",
  "mest", "bortom", "eller", "var", "vad", "finns", "bästa", "bra", "ställen", "ställe", "stockholm",
  "and", "in", "on", "with", "for", "from", "to", "of", "the", "a", "an", "or", "where", "best", "good", "places", "place", "near",
]);

export function matchesSearchQuery(place: ScoredPlace, query: string): boolean {
  const qClean = query.trim().toLowerCase();
  if (!qClean) return true;
  const isHiddenGemSearch = /\b(hidden gems?|dolda pärlor|dolda parlor|dold pärla|dold parla)\b/i.test(qClean);
  if (isHiddenGemSearch && !place.hiddenGem?.eligible) return false;

  // When searching for a specific Stockholm district (e.g. clicking the "Gamla Stan" pill),
  // match strictly on the place's resolved district so mentions like "views of Gamla Stan"
  // or "gamla originalrecept" in editorial notes never leak non-district venues.
  const exactDistrict = resolveExactDistrictQuery(qClean);
  if (exactDistrict) {
    return (place.area ?? "").trim().toLowerCase() === exactDistrict;
  }

  const isSuburbanSector = /^(söderort|soderort|västerort|vasterort|norrort|stockholm)$/i.test(place.area?.trim() ?? "");
  const areaAliases = isSuburbanSector
    ? [place.area?.toLowerCase() ?? ""]
    : getAreaAliases(place.area);
  const transitNames = Array.isArray(place.nearestTransit)
    ? place.nearestTransit.map((entry) => entry?.name ?? "").join(" ")
    : "";
  const placeSearchText = `${place.name} ${place.area ?? ""} ${areaAliases.join(" ")} ${place.address ?? ""} ${place.cuisine ?? ""} ${place.kind} ${place.note ?? ""} ${place.tags.join(" ")} ${transitNames}`.toLowerCase();
  if (placeSearchText.includes(qClean)) return true;
  const rawTokens = qClean
    .replace(/\b(hidden gems?|dolda pärlor|dolda parlor|dold pärla|dold parla)\b/gi, "")
    .split(/[,\s?.!]+/)
    .filter(Boolean);
  if (rawTokens.length === 0) return true;
  const contentTokens = rawTokens.length > 1
    ? rawTokens.filter((token) => !SEARCH_STOP_WORDS.has(token) && token.length > 1)
    : rawTokens;
  const queryTokens = contentTokens.length > 0 ? contentTokens : rawTokens;
  return queryTokens.every((token) => placeSearchText.includes(token));
}
