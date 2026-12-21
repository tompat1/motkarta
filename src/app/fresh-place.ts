import type { EstablishmentType, PlaceInput } from "../../lib/scoring";

/** A confirmed source hit as create_place returns it. */
export type ServerHit = { sourceId: string; evidenceName: string; evidenceType: string; url: string; scrapedAt: string };

export type FreshPlaceDraft = {
  name: string;
  kind: EstablishmentType;
  area: string;
  address: string;
  website: string;
  note: string;
  pin: { latitude: number; longitude: number };
};

/** Handplockat follows the catalog rule: a specialist guide or editorial source lists it. */
export function makesHandpicked(hits: readonly { evidenceType: string }[]) {
  return hits.some((hit) => hit.evidenceType === "specialist_guide" || hit.evidenceType === "editorial");
}

/** The created venue as the client shows it until the next catalog load returns the D1 row. */
export function placeFromCreated(
  candidate: Record<string, unknown>,
  draft: FreshPlaceDraft,
): PlaceInput {
  const hits = (Array.isArray(candidate.sourceHits) ? candidate.sourceHits : []) as ServerHit[];
  const sourceNames = hits.map((hit) => hit.evidenceName);
  return {
    id: Number(candidate.id),
    idNamespace: "d1",
    name: draft.name,
    kind: draft.kind,
    cuisine: "",
    area: draft.area || "Stockholm",
    address: draft.address || `${draft.area || "Stockholm"}`,
    website: draft.website || undefined,
    note: draft.note || "",
    tags: [...sourceNames, ...(makesHandpicked(hits) ? ["Curated"] : [])],
    evidenceLabel: sourceNames.length ? sourceNames.slice(0, 3).join(" · ") : "Motkarta-redaktionen",
    evidenceSources: [
      ...hits.map((hit) => ({ id: `${candidate.id}:${hit.sourceId}`, name: hit.evidenceName, type: hit.evidenceType, url: hit.url, capturedAt: hit.scrapedAt })),
      { id: `${candidate.id}:admin`, name: "Admin Manual Entry", type: "admin_entry", capturedAt: String(candidate.createdAt ?? new Date().toISOString()) },
    ],
    candidateSourceType: "admin_entry",
    lifecycleState: "verified",
    ratingAverage: 4.1,
    reliableRatingCount: 0,
    reviewCount: 0,
    categoryMeanRating: 4.1,
    categoryPopularityRaw: 0,
    localPopularityPercentile: 0.5,
    priceLevel: 2,
    mainstreamExposure: 0,
    ageDays: 0,
    daysSinceFreshEvidence: 0,
    latitude: draft.pin.latitude,
    longitude: draft.pin.longitude,
    lastUpdated: new Date().toISOString().slice(0, 10),
    evidence: {
      specialistGuide: hits.some((hit) => hit.evidenceType === "specialist_guide") ? 1 : 0,
      independentEditorial: hits.some((hit) => hit.evidenceType === "editorial") ? 1 : 0,
      verifiedUserRating: 0,
      repeatVisits: 0,
      recentReviews: 0,
      credibleReviewers: 0,
      inspectionStatus: 60,
      verifiedAttributes: (1 + hits.length) * 18,
      dataFreshness: 100,
      confidence: hits.length ? "Medium" : "Low",
    },
    engagement: {
      searchImpressions: 0, profileViews: 0, mapMarkerClicks: 0, saves: 0, directionRequests: 0,
      confirmedVisits: 0, repeatVisits: 0, recommendations: 0, recentSaves: 0,
    },
  } as unknown as PlaceInput;
}

