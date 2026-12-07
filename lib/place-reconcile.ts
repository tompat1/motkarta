import type { Confidence, PlaceInput } from "./scoring.ts";

/**
 * Deterministic evidence-confidence and discovery-signal reconciliation.
 * Mirrors `motkarta/catalog_reconcile.py` so static catalog builds, curated
 * syncs, live D1 merges, and runtime frontend sanitization always agree.
 */

export const LOW_VISIBILITY_REASON = "it has lower local visibility";
export const VERIFIED_OPEN_REASON = "opening hours are listed";
export const COMPLETE_PROFILE_REASON = "address, opening hours, website and coordinates are present";

const GENERIC_ADDRESS_TOKENS = new Set([
  "",
  "stockholm",
  "central stockholm",
  "central stockholm, stockholm",
  "north stockholm",
  "north stockholm, stockholm",
  "south stockholm",
  "south stockholm, stockholm",
  "södermalm, stockholm",
  "norrmalm, stockholm",
  "östermalm, stockholm",
  "vasastan, stockholm",
  "kungsholmen, stockholm",
  "gamla stan, stockholm",
  "djurgården, stockholm",
  "söderort, stockholm",
  "västerort, stockholm",
  "norrort, stockholm",
  "bromma, stockholm",
  "hägersten, stockholm",
  "farsta, stockholm",
  "enskede, stockholm",
  "johanneshov, stockholm",
  "kista, stockholm",
  "skärholmen, stockholm",
  "vällingby, stockholm",
  "spånga, stockholm",
]);

const CONFIDENCE_RANK: Record<Confidence, number> = { Low: 1, Medium: 2, High: 3 };

const INDEPENDENT_CURATED_SOURCE_RULES: ReadonlyArray<readonly [string, string, ReadonlyArray<string>]> = [
  ["white_guide", "White Guide", ["white guide", "white guide nordic"]],
  ["michelin", "Michelin", ["michelin", "guide michelin", "bib gourmand", "michelin selected"]],
  ["burgerdudes", "Burgerdudes", ["burgerdudes", "sveriges bästa burgare", "sveriges basta burgare"]],
  ["visit_stockholm", "Visit Stockholm", ["visit stockholm"]],
  ["dn", "DN", ["dn", "dagens nyheter", "dn krogkommissionen", "dn på stan"]],
  ["svd", "SvD", ["svd", "svenska dagbladet", "svd krogguiden"]],
  ["allt_om_mat", "Allt om Mat", ["allt om mat"]],
  ["vagabond", "Vagabond", ["vagabond"]],
  ["spotted_by_locals", "Spotted by Locals", ["spotted by locals"]],
  ["anders_husa", "Anders Husa", ["anders husa", "anders husa & kaitlin orr"]],
  ["specialty_coffee_sweden", "Specialty Coffee Sweden", ["specialty coffee sweden", "european coffee trip"]],
  ["svenska_gastronomipriset", "Svenska Gastronomipriset", ["stora restaurangpriset", "svenska gastronomipriset"]],
  ["sveriges_basta", "Sveriges Bästa", ["sveriges bästa", "sveriges basta", "sveriges bästa bord", "sveriges bästa barer"]],
  ["50_top_pizza", "50 Top Pizza", ["50 top pizza"]],
  ["star_wine_list", "Star Wine List", ["star wine list"]],
  ["krogguiden", "Krogguiden", ["krogguiden"]],
];

function cleanText(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

export function isGenericOsmNote(note: unknown): boolean {
  const text = cleanText(note);
  if (!text) return true;
  const lower = text.toLowerCase();
  return (
    lower.includes("from openstreetmap") ||
    lower.includes("imported from openstreetmap") ||
    lower.includes("needs source enrichment")
  );
}

export function hasSpecificStreetAddress(address: unknown): boolean {
  const text = cleanText(address);
  if (!text) return false;
  const lower = text.toLowerCase();
  if (GENERIC_ADDRESS_TOKENS.has(lower)) return false;
  if (/\d/.test(text)) return true;
  if (lower.endsWith(", stockholm") && text.split(",")[0].trim().split(/\s+/).length <= 2) {
    return false;
  }
  return text.length >= 5;
}

export type ReconcilablePlace = PlaceInput & {
  sourceFacts?: Array<{ source?: unknown }>;
};

export function independentCuratedSources(place: ReconcilablePlace): Array<[string, string]> {
  const candidates: string[] = [];
  for (const tag of place.tags ?? []) {
    if (typeof tag === "string" && tag.trim()) {
      candidates.push(tag.trim().toLowerCase());
    }
  }
  for (const fact of place.sourceFacts ?? []) {
    const src = cleanText(fact?.source).toLowerCase();
    if (src) candidates.push(src);
  }
  const sourceName = cleanText(place.sourceName).toLowerCase();
  if (sourceName) candidates.push(sourceName);

  const found = new Map<string, string>();
  for (const token of candidates) {
    if (token.includes("sveriges bästa burgare") || token.includes("sveriges basta burgare") || token.includes("burgerdudes")) {
      if (!found.has("burgerdudes")) found.set("burgerdudes", "Burgerdudes");
      continue;
    }
    if (token.includes("svd krogguiden") || token === "svd" || token.includes("svenska dagbladet")) {
      if (!found.has("svd")) found.set("svd", "SvD");
      continue;
    }
    for (const [sourceId, displayName, patterns] of INDEPENDENT_CURATED_SOURCE_RULES) {
      if (found.has(sourceId)) continue;
      if (patterns.some((pat) => token === pat || (pat.length >= 4 && token.includes(pat)))) {
        found.set(sourceId, displayName);
      }
    }
  }
  return Array.from(found.entries());
}

export function reconcilePlaceEvidenceAndSignals(place: PlaceInput): PlaceInput {
  const sources = independentCuratedSources(place);
  const curatedCount = sources.length;
  const hasAddress = hasSpecificStreetAddress(place.address);
  const hasHours = Boolean(cleanText(place.openingHours));
  const hasWebsite = Boolean(cleanText(place.website));
  const hasCoords = place.latitude !== undefined && place.latitude !== null && place.longitude !== undefined && place.longitude !== null;

  const completeness = ((hasAddress ? 1 : 0) + (hasHours ? 1 : 0) + (hasWebsite ? 1 : 0)) / 3;

  const existingConf: Confidence =
    place.evidence?.confidence && place.evidence.confidence in CONFIDENCE_RANK
      ? place.evidence.confidence
      : "Low";

  let derivedConf: Confidence = "Low";
  if (curatedCount >= 2) {
    derivedConf = "High";
  } else if (curatedCount >= 1 && hasAddress && (hasWebsite || hasHours)) {
    derivedConf = "High";
  } else if (completeness >= 0.6) {
    derivedConf = "High";
  } else if (curatedCount >= 1 || completeness >= 0.3) {
    derivedConf = "Medium";
  }

  const nextConfidence: Confidence =
    CONFIDENCE_RANK[derivedConf] > CONFIDENCE_RANK[existingConf] ? derivedConf : existingConf;

  const derivedAttrs = Math.round(completeness * 85 * 100) / 100;
  const nextEvidence = place.evidence
    ? {
        ...place.evidence,
        confidence: nextConfidence,
        verifiedAttributes: Math.max(place.evidence.verifiedAttributes ?? 0, derivedAttrs),
      }
    : place.evidence;

  const evLabel = cleanText(place.evidenceLabel);
  const nextEvidenceLabel =
    curatedCount >= 1 && (!evLabel || evLabel.toLowerCase() === "openstreetmap verified open data")
      ? `Curated (${sources.slice(0, 3).map(([, name]) => name).join(", ")}) & OpenStreetMap verified`
      : place.evidenceLabel;

  const lowLocalVisibility = !hasWebsite && curatedCount === 0;
  const verifiedOpen = hasHours;
  const completeProfile = hasAddress && hasHours && hasWebsite && hasCoords;

  const nextSignals = place.discoverySignals
    ? {
        ...place.discoverySignals,
        low_local_visibility: lowLocalVisibility,
        verified_open: verifiedOpen,
        complete_profile: completeProfile,
      }
    : place.discoverySignals;

  let nextReasons = place.discoveryReasons;
  if (Array.isArray(place.discoveryReasons)) {
    const reasons = place.discoveryReasons.filter((r): r is string => typeof r === "string" && r.trim().length > 0);
    const filtered = reasons.filter((r) => {
      if (!lowLocalVisibility && r === LOW_VISIBILITY_REASON) return false;
      if (!verifiedOpen && r === VERIFIED_OPEN_REASON) return false;
      if (!completeProfile && r === COMPLETE_PROFILE_REASON) return false;
      return true;
    });
    if (verifiedOpen && !filtered.includes(VERIFIED_OPEN_REASON)) {
      filtered.push(VERIFIED_OPEN_REASON);
    }
    if (completeProfile && !filtered.includes(COMPLETE_PROFILE_REASON)) {
      filtered.push(COMPLETE_PROFILE_REASON);
    }
    nextReasons = filtered;
  }

  return {
    ...place,
    evidence: nextEvidence,
    evidenceLabel: nextEvidenceLabel,
    discoverySignals: nextSignals,
    discoveryReasons: nextReasons,
  };
}
