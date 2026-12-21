/**
 * Admin "is it already here?" lookup for adding a new place.
 *
 * Two pure checks that run before an admin creates a venue:
 *  - findCatalogMatches: is the place already on the map (any lifecycle state)?
 *  - scanCuratedSources: does one of our saved curated source lists name it?
 *
 * Source hits are suggestions for the admin to confirm, never evidence by
 * themselves. Only hits the admin confirms (and the server re-derives from the
 * same lists) are written as evidence, so a typo can't mint a Michelin pill.
 * Tasstipset is excluded: it may never create venues (directives/ml_recommendation_system.md).
 */

export type MatchStrength = "exact" | "partial" | "similar";

/** How a confirmed hit is stored in evidence_sources.source_type. */
export type CuratedEvidenceType = "specialist_guide" | "editorial" | "curated_listing";

export type CuratedSourceEntry = {
  name: string;
  area?: string;
  address?: string;
  url?: string;
  category?: string;
  classification?: string;
  stars?: number;
  label?: string;
};

export type CuratedSourceList = {
  id: string;
  /** Stored as evidence_sources.source_name; must contain the name the badge rules look for. */
  evidenceName: string;
  label: string;
  evidenceType: CuratedEvidenceType;
  homepage: string;
  scrapedAt: string;
  entries: CuratedSourceEntry[];
};

export type CuratedSourceHit = {
  sourceId: string;
  evidenceName: string;
  label: string;
  evidenceType: CuratedEvidenceType;
  entryName: string;
  entryArea: string | null;
  detail: string | null;
  url: string;
  scrapedAt: string;
  match: MatchStrength;
  /** Pre-ticked in the form: exact name and no conflicting area. */
  suggested: boolean;
};

export type LookupPlace = {
  id: number;
  idNamespace?: string;
  name: string;
  area?: string;
  address?: string;
  latitude?: number | null;
  longitude?: number | null;
  osmAliases?: string[];
  lifecycleState?: string;
};

export type CatalogMatch<T extends LookupPlace = LookupPlace> = {
  place: T;
  match: MatchStrength | "nearby";
  distanceM: number | null;
};

const GENERIC_WORDS = new Set([
  "restaurang", "restaurant", "bar", "cafe", "kafe", "kaffe", "coffee", "bistro", "bageri", "bakery",
  "krog", "the", "and", "och", "stockholm", "sthlm", "ab", "kitchen", "kok",
]);

export function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function coreTokens(value: string): string[] {
  const tokens = normalizeName(value).split(" ").filter(Boolean);
  const core = tokens.filter((token) => !GENERIC_WORDS.has(token));
  return core.length ? core : tokens;
}

function compact(value: string): string {
  return coreTokens(value).join("");
}

/** A distinctive word (4+ letters, not generic) both names share. */
function sharesWord(a: string, b: string): boolean {
  const tb = new Set(coreTokens(b));
  return coreTokens(a).some((token) => token.length >= 4 && tb.has(token));
}

export function nameMatch(a: string, b: string): MatchStrength | null {
  const ca = compact(a);
  const cb = compact(b);
  if (!ca || !cb) return null;
  if (ca === cb) return "exact";
  const ta = new Set(coreTokens(a));
  const tb = new Set(coreTokens(b));
  // Partial: every word of the shorter name is a whole word of the longer one
  // ("Drop Coffee" in "Drop Coffee Roasters"), never a substring of letters.
  const [few, many] = ta.size <= tb.size ? [ta, tb] : [tb, ta];
  const fewChars = [...few].join("").length;
  if (fewChars >= 4 && [...few].every((token) => many.has(token))) return "partial";
  const shared = [...ta].filter((token) => tb.has(token) && token.length >= 3).length;
  const union = new Set([...ta, ...tb]).size;
  if (shared > 0 && shared / union >= 0.5) return "similar";
  return null;
}

function sameArea(a: string | undefined | null, b: string | undefined | null): boolean | null {
  const na = normalizeName(a ?? "");
  const nb = normalizeName(b ?? "");
  if (!na || !nb || na === "stockholm" || nb === "stockholm") return null;
  return na === nb || na.includes(nb) || nb.includes(na);
}

const STRENGTH_ORDER: Record<string, number> = { exact: 0, partial: 1, nearby: 2, similar: 3 };

export function distanceMeters(
  a: { latitude?: number | null; longitude?: number | null },
  b: { latitude?: number | null; longitude?: number | null },
): number | null {
  if (a.latitude == null || a.longitude == null || b.latitude == null || b.longitude == null) return null;
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)));
}

/**
 * Places already in the catalog that could be the one being added: same or
 * similar name (or alias), or a similar name within 150 m of the chosen pin.
 */
export function findCatalogMatches<T extends LookupPlace>(
  query: { name: string; area?: string; latitude?: number | null; longitude?: number | null },
  places: readonly T[],
  limit = 5,
): CatalogMatch<T>[] {
  if (compact(query.name).length < 2) return [];
  const matches: CatalogMatch<T>[] = [];
  for (const place of places) {
    const names = [place.name, ...(place.osmAliases ?? [])];
    let best: MatchStrength | null = null;
    for (const candidate of names) {
      const strength = nameMatch(query.name, candidate);
      if (strength && (!best || STRENGTH_ORDER[strength] < STRENGTH_ORDER[best])) best = strength;
    }
    const distanceM = distanceMeters(query, place);
    const isClose = distanceM != null && distanceM <= 150;
    if (!best) {
      // One shared distinctive word is enough when the pin is right next to it.
      if (isClose && names.some((candidate) => sharesWord(query.name, candidate))) matches.push({ place, match: "nearby", distanceM });
      continue;
    }
    const areaAgrees = sameArea(query.area, place.area);
    if (best === "similar") {
      // Loose name overlap only counts when it is also physically close.
      if (isClose) matches.push({ place, match: "nearby", distanceM });
      else if (areaAgrees) matches.push({ place, match: "similar", distanceM });
      continue;
    }
    if (best === "partial") {
      // "Pascal" inside "Pascal Bistro" is weak alone: it needs the same district or a close pin.
      const singleWord = Math.min(coreTokens(query.name).length, ...names.map((candidate) => coreTokens(candidate).length)) <= 1;
      const near = distanceM != null && distanceM <= 400;
      if (areaAgrees === false && !near) continue;
      if (singleWord && !areaAgrees && !near) continue;
    }
    matches.push({ place, match: best, distanceM });
  }
  return matches
    .sort((a, b) => STRENGTH_ORDER[a.match] - STRENGTH_ORDER[b.match] || (a.distanceM ?? 1e9) - (b.distanceM ?? 1e9))
    .slice(0, limit);
}

function entryDetail(entry: CuratedSourceEntry): string | null {
  if (entry.classification) return entry.classification;
  if (entry.category) return entry.category;
  if (typeof entry.stars === "number" && entry.stars > 0) return `${entry.stars}★`;
  return entry.label ?? null;
}

/** Every saved curated source list that names this place. */
export function scanCuratedSources(
  query: { name: string; area?: string },
  lists: readonly CuratedSourceList[],
): CuratedSourceHit[] {
  if (compact(query.name).length < 2) return [];
  const hits: CuratedSourceHit[] = [];
  for (const list of lists) {
    let best: { entry: CuratedSourceEntry; match: MatchStrength } | null = null;
    for (const entry of list.entries) {
      if (!entry?.name) continue;
      const match = nameMatch(query.name, entry.name);
      if (!match) continue;
      if (match !== "exact" && sameArea(query.area, entry.area) === false) continue;
      if (match === "similar" && sameArea(query.area, entry.area) !== true) continue;
      if (!best || STRENGTH_ORDER[match] < STRENGTH_ORDER[best.match]) best = { entry, match };
      if (match === "exact") break;
    }
    if (!best) continue;
    const areaAgrees = sameArea(query.area, best.entry.area);
    hits.push({
      sourceId: list.id,
      evidenceName: list.evidenceName,
      label: list.label,
      evidenceType: list.evidenceType,
      entryName: best.entry.name,
      entryArea: best.entry.area ?? null,
      detail: entryDetail(best.entry),
      url: best.entry.url || list.homepage,
      scrapedAt: list.scrapedAt,
      match: best.match,
      suggested: best.match === "exact" && areaAgrees !== false,
    });
  }
  return hits.sort((a, b) => STRENGTH_ORDER[a.match] - STRENGTH_ORDER[b.match]);
}

/**
 * Server-side guard: keep only confirmed source ids that a fresh scan of the
 * same name still returns, so the client cannot attach evidence we don't hold.
 */
export function confirmedSourceHits(
  query: { name: string; area?: string },
  confirmedIds: readonly unknown[],
  lists: readonly CuratedSourceList[],
): CuratedSourceHit[] {
  const wanted = new Set(confirmedIds.filter((id): id is string => typeof id === "string"));
  if (!wanted.size) return [];
  return scanCuratedSources(query, lists).filter((hit) => wanted.has(hit.sourceId));
}
