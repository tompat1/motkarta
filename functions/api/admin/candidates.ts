import { syncReviewLabelCheckpoint } from "../../../lib/admin-label-exports.ts";
import { extractWebsiteImageFromHtml } from "../../../lib/website-image-scrape.ts";
import { requireAdmin, type AdminAuthEnv } from "../../../lib/admin-auth.ts";
import { isD1OverloadError, isD1QuotaError } from "../../../lib/admin-d1.ts";
import {
  findDuplicatesInMemory,
  serializeDuplicateMatches,
  type PublishedEstablishmentLookup,
} from "../../../lib/admin-duplicates.ts";
import type { PlaceInput, PlaceLifecycleState } from "../../../lib/scoring.ts";
import { cuisinesFromTagList, parseCuisineInput } from "../../../lib/cuisine-tags.ts";
import {
  sqlEstablishmentCuisineTagsSelect,
  sqlEstablishmentMissingCuisine,
  syncEstablishmentCuisineTags,
} from "../../../lib/establishment-cuisine.ts";
import { resolveStockholmRegion } from "../../../lib/stockholm-regions.ts";
import { normalize } from "../../../lib/concierge/facts.ts";
import { isExcludedCatalogPlace } from "../../../lib/catalog-exclusions.ts";
import { getPlaceVerifiedSources } from "../../../src/app/verified-sources.ts";
import { confirmedSourceHits, findCatalogMatches, type CuratedSourceHit } from "../../../lib/place-lookup.ts";
import { CURATED_SOURCE_LISTS } from "../../../lib/curated-source-lists.ts";

type D1RunResult = {
  success?: boolean;
  meta?: {
    changes?: number;
  };
};

type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<D1RunResult>;
};

type D1Database = {
  prepare(query: string): D1Statement;
};

type EventContext<Env> = {
  request: Request;
  env: Env;
};

type Env = {
  DB?: unknown;
  ASSETS?: { fetch(input: Request | string, init?: RequestInit): Promise<Response> };
} & AdminAuthEnv;

type ValidationLabel = NonNullable<PlaceInput["validationLabel"]>;
type CandidateStateFilter = PlaceLifecycleState | "pending_confirmation" | "queue_needs_data" | "unresolved_region" | "needs_input" | "ml_dashboard" | "all" | "removed";
type AdminAction =
  | "promote"
  | "merge_duplicate"
  | "keep_separate"
  | "update_district"
  | "update_website"
  | "create_place"
  | "update_place"
  | "delete_place"
  | "mark_closed"
  | "mark_commercial";

type CandidateRow = {
  id: number;
  name: string;
  kind: string;
  area: string;
  address: string | null;
  website: string | null;
  priceLevel: number | null;
  priceSEK: string | null;
  latitude: number | null;
  longitude: number | null;
  note: string;
  chainStatus?: string | null;
  lifecycleState: PlaceLifecycleState;
  validationLabel: ValidationLabel | null;
  validationNotes: string | null;
  candidateSourceType: string | null;
  candidateSourceId: string | null;
  candidateReviewStatus: string | null;
  candidateAllowedUse: string | null;
  duplicateResolution: "merged" | "keep_separate" | null;
  mergedIntoEstablishmentId: number | null;
  updatedAt: string | null;
  createdAt: string | null;
  evidenceCount: number | null;
  evidenceSourceTypes: string | null;
  latestEvidenceAt: string | null;
  possibleDuplicateCount: number | null;
  possibleDuplicates: string | null;
  communityNominationCount?: number | null;
  cuisineTags: string | null;
};

type EstablishmentLookupRow = {
  id: number;
  name: string;
  lifecycleState: PlaceLifecycleState;
};

const lifecycleStates: PlaceLifecycleState[] = ["baseline", "candidate", "verified", "featured"];
const stateFilters: CandidateStateFilter[] = [...lifecycleStates, "pending_confirmation", "queue_needs_data", "unresolved_region", "needs_input", "ml_dashboard", "all", "removed"];
const adminActions: AdminAction[] = [
  "promote",
  "merge_duplicate",
  "keep_separate",
  "update_district",
  "update_website",
  "create_place",
  "update_place",
  "delete_place",
  "mark_closed",
  "mark_commercial",
];
const validationLabels: ValidationLabel[] = [
  "known_mainstream",
  "known_hidden_gem",
  "not_enough_evidence",
  "closed_wrong_category",
];
const hiddenGemEvidenceSourceTypes = new Set([
  "osm",
  "osm_baseline",
  "inspection",
  "municipal_unmatched",
  "food_control",
  "serving_permit",
  "official_site",
  "editorial",
  "independent_editorial",
  "specialist_guide",
  "curated_submission",
  "field_visit",
  "verified_user_rating",
  "admin_override",
]);

const jsonHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-cache",
};

export async function onRequestGet(context: EventContext<Env>) {
  try {
    const auth = await requireAdmin(context.request, context.env);
    if (auth) return auth;

    const db = context.env.DB as D1Database | undefined;
    if (!db) {
      return Response.json(
        { source: "unavailable", candidates: [], error: "No production D1 dataset is bound." },
        { headers: jsonHeaders, status: 503 },
      );
    }

    const url = new URL(context.request.url);
    const stateParam = url.searchParams.get("state") ?? "candidate";
    const queryParam = url.searchParams.get("q")?.trim() ?? "";
    if (!isStateFilter(stateParam)) {
      return Response.json(
        { error: `Invalid state '${stateParam}'.` },
        { headers: jsonHeaders, status: 400 },
      );
    }

    const limit = clampLimit(url.searchParams.get("limit"));
    const duplicatesOnly = url.searchParams.get("duplicatesOnly") === "1";
    const includeDuplicates = duplicatesOnly || url.searchParams.get("includeDuplicates") === "1";
    const includeNominations = await tableExists(db, "recommendation_events");
    let rows =
      stateParam === "featured"
        ? await loadFeaturedCandidates(db, limit, queryParam, {
            includeDuplicates,
            includeNominations,
          }, context.env.ASSETS, context.request.url)
        : duplicatesOnly
          ? await loadDuplicateCandidates(db, stateParam, queryParam, {
              includeDuplicates: true,
              includeNominations,
            })
          : await loadCandidates(db, stateParam, limit, queryParam, {
              includeDuplicates,
              includeNominations,
            });
    if (
      stateParam === "candidate" ||
      stateParam === "pending_confirmation" ||
      stateParam === "queue_needs_data" ||
      stateParam === "featured" ||
      duplicatesOnly
    ) {
      rows = rows.filter((row) => !isExcludedCatalogPlace({ id: row.id, name: row.name }));
    }
    if (includeDuplicates && rows.length > 0) {
      await enrichCandidatesWithDuplicates(db, rows);
    }
    if (duplicatesOnly) {
      rows = rows
        .filter((row) => Number(row.possibleDuplicateCount ?? 0) > 0)
        .sort((a, b) => Number(b.possibleDuplicateCount ?? 0) - Number(a.possibleDuplicateCount ?? 0) || (a.name ?? "").localeCompare(b.name ?? "", "sv"))
        .slice(0, limit);
    }

    return Response.json(
      { source: "d1", state: stateParam, query: queryParam, candidates: rows.map(candidateFromRow) },
      { headers: jsonHeaders },
    );
  } catch (error) {
    const isQuota = isD1QuotaError(error);
    const isOverloaded = isD1OverloadError(error);
    console.error("GET /api/admin/candidates failed:", error);
    return Response.json(
      {
        source: "d1",
        candidates: [],
        quotaExceeded: isQuota,
        overloaded: isOverloaded,
        error: error instanceof Error ? error.message : "Could not load review queue.",
      },
      {
        headers: isOverloaded ? { ...jsonHeaders, "retry-after": "3" } : jsonHeaders,
        status: isQuota ? 429 : isOverloaded ? 503 : 500,
      },
    );
  }
}

export async function onRequestPost(context: EventContext<Env>) {
  const auth = await requireAdmin(context.request, context.env);
  if (auth) return auth;

  const db = context.env.DB as D1Database | undefined;
  if (!db) {
    return Response.json(
      { source: "unavailable", error: "No production D1 dataset is bound." },
      { headers: jsonHeaders, status: 503 },
    );
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: "Invalid JSON body." },
      { headers: jsonHeaders, status: 400 },
    );
  }

  const action = normalizeAction(payload.action);
  const validationNotes = normalizeNotes(payload.validationNotes);

  if (action === "create_place") {
    return createPlace(db, payload, validationNotes);
  }

  const id = numericId(payload.id);
  const requestedState = payload.lifecycleState ?? payload.state;
  const lifecycleState = typeof requestedState === "string" && isLifecycleState(requestedState) ? requestedState : null;
  const validationLabel = normalizeValidationLabel(payload.validationLabel);

  if (!id) {
    return Response.json(
      { error: "Missing or invalid establishment id." },
      { headers: jsonHeaders, status: 400 },
    );
  }

  if (!action) {
    return Response.json(
      { error: "Invalid admin review action." },
      { headers: jsonHeaders, status: 400 },
    );
  }

  if (action === "update_place") {
    return updatePlace(db, id, payload, validationNotes);
  }

  if (action === "delete_place") {
    return deletePlace(db, id, validationNotes);
  }

  if (action === "mark_closed") {
    return markClosed(db, id, validationNotes);
  }

  if (action === "mark_commercial") {
    return markCommercial(db, id, validationNotes);
  }

  if (action === "merge_duplicate") {
    return mergeDuplicate(db, id, payload, validationNotes);
  }

  if (action === "keep_separate") {
    return keepSeparate(db, id, validationNotes);
  }

  if (action === "update_district") {
    return updateDistrict(db, id, payload, validationNotes);
  }

  if (action === "update_website") {
    return updateWebsite(db, id, payload, validationNotes);
  }

  if (!lifecycleState) {
    return Response.json(
      { error: "Missing or invalid lifecycle state." },
      { headers: jsonHeaders, status: 400 },
    );
  }

  if (validationLabel === "invalid") {
    return Response.json(
      { error: "Invalid validation label." },
      { headers: jsonHeaders, status: 400 },
    );
  }

  if ((lifecycleState === "verified" || lifecycleState === "featured") && validationLabel === "closed_wrong_category") {
    return Response.json(
      { error: "Closed or wrong-category records cannot be promoted to verified or featured." },
      { headers: jsonHeaders, status: 400 },
    );
  }

  if ((lifecycleState === "verified" || lifecycleState === "featured") && validationLabel === "known_hidden_gem") {
    const adminOverrideHiddenGem = payload.adminOverrideHiddenGem === true;
    const profile = await loadEvidenceProfile(db, id);
    const gate = profile ? evidenceGateProfile(profile) : null;
    if (!adminOverrideHiddenGem && (!gate || gate.independentEvidenceCount < 2)) {
      return Response.json(
        { error: "Hidden-gem promotion requires at least 2 independent non-Google evidence signals." },
        { headers: jsonHeaders, status: 409 },
      );
    }
    if (adminOverrideHiddenGem && !validationNotes) {
      return Response.json(
        { error: "Admin hidden-gem override requires a review note explaining the editorial decision." },
        { headers: jsonHeaders, status: 400 },
      );
    }
    if (adminOverrideHiddenGem) {
      const reviewedAt = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO evidence_sources (establishment_id, source_type, source_name, confidence, captured_at, summary)
           VALUES (?, 'admin_override', 'Admin editorial override', 1.0, ?, ?)`,
        )
        .bind(id, reviewedAt, validationNotes)
        .run()
        .catch(() => {});
    }
  }

  const updatedAt = new Date().toISOString();
  const clearChainFlag =
    validationLabel !== "closed_wrong_category" &&
    (lifecycleState === "baseline" || lifecycleState === "verified" || lifecycleState === "featured");
  const updateResult = await db
    .prepare(
      clearChainFlag
        ? `UPDATE establishments
           SET lifecycle_state = ?, validation_label = ?, validation_notes = ?,
               chain_status = CASE WHEN chain_status = 'chain' THEN 'unknown' ELSE chain_status END,
               updated_at = ?
           WHERE id = ?`
        : `UPDATE establishments
           SET lifecycle_state = ?, validation_label = ?, validation_notes = ?, updated_at = ?
           WHERE id = ?`,
    )
    .bind(lifecycleState, validationLabel, validationNotes, updatedAt, id)
    .run();

  if (updateResult.meta?.changes === 0) {
    return Response.json(
      { error: "Establishment not found." },
      { headers: jsonHeaders, status: 404 },
    );
  }

  await recordReviewEvent(db, {
    establishmentId: id,
    lifecycleState,
    validationLabel,
    validationNotes,
    reviewedAt: updatedAt,
    action: "promote",
  });

  return Response.json(
    {
      success: true,
      id,
      lifecycleState,
      validationLabel,
      validationNotes,
      reviewedAt: updatedAt,
    },
    { headers: jsonHeaders },
  );
}

async function createPlace(db: D1Database, payload: Record<string, unknown>, validationNotes: string | null) {
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  if (!name) {
    return Response.json({ error: "Name is required for a new place." }, { headers: jsonHeaders, status: 400 });
  }

  const kind = typeof payload.kind === "string" && ["Restaurant", "Bakery", "Café", "Specialty coffee"].includes(payload.kind)
    ? payload.kind
    : "Restaurant";
  const area = typeof payload.area === "string" && payload.area.trim() ? payload.area.trim() : "Stockholm";
  const address = typeof payload.address === "string" ? payload.address.trim() : "";
  const website = typeof payload.website === "string" ? payload.website.trim() : "";
  const description = typeof payload.note === "string" ? payload.note.trim() : (typeof payload.description === "string" ? payload.description.trim() : "");
  const lat = typeof payload.latitude === "number" && !Number.isNaN(payload.latitude) ? payload.latitude : 59.3293;
  const lng = typeof payload.longitude === "number" && !Number.isNaN(payload.longitude) ? payload.longitude : 18.0686;
  const lifecycleState = typeof payload.lifecycleState === "string" && isLifecycleState(payload.lifecycleState)
    ? payload.lifecycleState
    : "verified";
  const rawValidationLabel = normalizeValidationLabel(payload.validationLabel);
  if (rawValidationLabel === "invalid") {
    return Response.json(
      { error: "Invalid validation label." },
      { headers: jsonHeaders, status: 400 },
    );
  }
  // An explicit null means "no judgement" (the Fresh picks fast-track): no label is
  // stored or exported. Omitting the field keeps the editor's historic default.
  const validationLabel = payload.validationLabel === null ? null : rawValidationLabel ?? "known_hidden_gem";
  const rawPriceLevel = normalizePriceLevel(payload.priceLevel ?? payload.price_level);
  if (rawPriceLevel === "invalid") {
    return Response.json({ error: "Invalid price level." }, { headers: jsonHeaders, status: 400 });
  }
  const priceLevel = rawPriceLevel;

  // "Is it already here?" Every lifecycle state counts, so a removed or candidate
  // venue is reopened instead of duplicated. The admin can override after checking.
  if (payload.allowDuplicate !== true) {
    const existing = await db
      .prepare("SELECT id, name, district AS area, address, latitude, longitude, lifecycle_state AS lifecycleState FROM establishments")
      .all<{ id: number; name: string; area: string | null; address: string | null; latitude: number | null; longitude: number | null; lifecycleState: string | null }>();
    const hasPin = typeof payload.latitude === "number" && typeof payload.longitude === "number";
    const matches = findCatalogMatches(
      { name, area, latitude: hasPin ? lat : null, longitude: hasPin ? lng : null },
      (existing.results ?? []).map((row) => ({ ...row, area: row.area ?? undefined, address: row.address ?? undefined, lifecycleState: row.lifecycleState ?? undefined })),
    ).filter((match) => match.match !== "similar");
    if (matches.length) {
      const first = matches[0].place;
      return Response.json(
        {
          error: `"${first.name}" (${first.area ?? "Stockholm"}) finns redan i katalogen.`,
          duplicate: true,
          matches: matches.map((match) => ({
            id: match.place.id,
            name: match.place.name,
            area: match.place.area ?? null,
            lifecycleState: match.place.lifecycleState ?? null,
            match: match.match,
            distanceM: match.distanceM,
          })),
        },
        { headers: jsonHeaders, status: 409 },
      );
    }
  }

  // Only source hits a fresh scan of our saved lists still returns are recorded.
  const sourceHits: CuratedSourceHit[] = confirmedSourceHits(
    { name, area },
    Array.isArray(payload.sourceHitIds) ? payload.sourceHitIds : [],
    CURATED_SOURCE_LISTS,
  );

  const now = new Date().toISOString();
  const newId = Date.now();

  await db
    .prepare(
      `INSERT INTO establishments (
        id, name, type, district, address, website, description, latitude, longitude, price_level,
        lifecycle_state, validation_label, validation_notes, candidate_source_type, candidate_source_id,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin_entry', ?, ?, ?)`
    )
    .bind(
      newId, name, kind, area, address || null, website || null, description || null, lat, lng, priceLevel,
      lifecycleState, validationLabel, validationNotes || "Created manually by admin", `admin:${newId}`,
      now, now
    )
    .run();

  await db
    .prepare(
      `INSERT INTO evidence_sources (establishment_id, source_type, source_name, confidence, captured_at, summary)
       VALUES (?, 'admin_entry', 'Admin Manual Entry', 1.0, ?, 'Added directly via admin portal')`
    )
    .bind(newId, now)
    .run()
    .catch(() => {});

  for (const hit of sourceHits) {
    await db
      .prepare(
        `INSERT INTO evidence_sources (establishment_id, source_type, source_name, url, confidence, captured_at, summary)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        newId,
        hit.evidenceType,
        hit.evidenceName,
        hit.url,
        hit.evidenceType === "specialist_guide" ? 0.9 : hit.evidenceType === "editorial" ? 0.8 : 0.5,
        hit.scrapedAt,
        `Listad i ${hit.label}: ${hit.entryName}${hit.detail ? ` · ${hit.detail}` : ""}. Bekräftad av admin vid tillägg.`,
      )
      .run()
      .catch(() => {});
  }

  if (typeof payload.cuisine === "string" && payload.cuisine.trim()) {
    await syncEstablishmentCuisineTags(db, newId, payload.cuisine.trim()).catch(() => {});
  }

  await recordReviewEvent(db, {
    establishmentId: newId,
    lifecycleState,
    validationLabel,
    validationNotes: validationNotes || "Created manually by admin",
    reviewedAt: now,
    action: "create_place",
  });

  return Response.json(
    {
      success: true,
      candidate: {
        id: newId,
        name,
        kind,
        area,
        address: address || null,
        website: website || null,
        priceLevel,
        priceSEK: null,
        note: description,
        latitude: lat,
        longitude: lng,
        lifecycleState,
        validationLabel,
        validationNotes: validationNotes || "Created manually by admin",
        candidateSourceType: "admin_entry",
        candidateSourceId: `admin:${newId}`,
        candidateReviewStatus: "verified",
        candidateAllowedUse: "unrestricted",
        duplicateResolution: null,
        mergedIntoEstablishmentId: null,
        updatedAt: now,
        createdAt: now,
        evidenceCount: 1 + sourceHits.length,
        evidenceSourceTypes: ["admin_entry", ...sourceHits.map((hit) => hit.evidenceType)].join(","),
        sourceHits: sourceHits.map((hit) => ({ sourceId: hit.sourceId, evidenceName: hit.evidenceName, evidenceType: hit.evidenceType, url: hit.url, scrapedAt: hit.scrapedAt })),
        latestEvidenceAt: now,
        possibleDuplicateCount: 0,
        possibleDuplicates: "",
      },
    },
    { headers: jsonHeaders }
  );
}

const placeKinds = ["Restaurant", "Bakery", "Café", "Specialty coffee"] as const;

async function updatePlace(db: D1Database, id: number, payload: Record<string, unknown>, validationNotes: string | null) {
  const existing = await loadEstablishmentDetails(db, id);
  if (!existing) {
    return Response.json({ error: "Establishment not found." }, { headers: jsonHeaders, status: 404 });
  }

  const name = typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : existing.name;
  const kind =
    typeof payload.kind === "string" && placeKinds.includes(payload.kind as (typeof placeKinds)[number])
      ? payload.kind
      : existing.kind;
  const area =
    typeof payload.area === "string" && payload.area.trim()
      ? payload.area.trim()
      : typeof payload.district === "string" && payload.district.trim()
        ? payload.district.trim()
        : existing.area;
  const address = typeof payload.address === "string" ? payload.address.trim() : existing.address ?? "";
  const website = typeof payload.website === "string" ? payload.website.trim() : existing.website ?? "";
  const description =
    typeof payload.note === "string"
      ? payload.note.trim()
      : typeof payload.description === "string"
        ? payload.description.trim()
        : existing.note;
  const latitude =
    typeof payload.latitude === "number" && !Number.isNaN(payload.latitude) ? payload.latitude : existing.latitude;
  const longitude =
    typeof payload.longitude === "number" && !Number.isNaN(payload.longitude) ? payload.longitude : existing.longitude;
  const lifecycleState =
    typeof payload.lifecycleState === "string" && isLifecycleState(payload.lifecycleState)
      ? payload.lifecycleState
      : existing.lifecycleState;
  const rawValidationLabel = payload.validationLabel === undefined ? existing.validationLabel : normalizeValidationLabel(payload.validationLabel);
  if (rawValidationLabel === "invalid") {
    return Response.json({ error: "Invalid validation label." }, { headers: jsonHeaders, status: 400 });
  }
  const validationLabel = rawValidationLabel;
  let priceLevel = existing.priceLevel ?? null;
  if (Object.prototype.hasOwnProperty.call(payload, "priceLevel") || Object.prototype.hasOwnProperty.call(payload, "price_level")) {
    const normalizedPriceLevel = normalizePriceLevel(payload.priceLevel ?? payload.price_level);
    if (normalizedPriceLevel === "invalid") {
      return Response.json({ error: "Invalid price level." }, { headers: jsonHeaders, status: 400 });
    }
    priceLevel = normalizedPriceLevel;
  }

  const updatedAt = new Date().toISOString();
  const notes = joinNotes([validationNotes, "Updated place metadata via admin editor."]);
  const updateResult = await db
    .prepare(
      `UPDATE establishments
       SET name = ?, type = ?, district = ?, address = ?, website = ?, description = ?,
           latitude = ?, longitude = ?, lifecycle_state = ?, validation_label = ?,
           price_level = ?, validation_notes = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      name,
      kind,
      area,
      address || null,
      website || null,
      description || null,
      latitude,
      longitude,
      lifecycleState,
      validationLabel,
      priceLevel,
      notes,
      updatedAt,
      id,
    )
    .run();

  if (updateResult.meta?.changes === 0) {
    return Response.json({ error: "Establishment not found." }, { headers: jsonHeaders, status: 404 });
  }

  let cuisineTags = existing.cuisineTags;
  if (typeof payload.cuisine === "string") {
    const parsedCuisine = parseCuisineInput(payload.cuisine.trim());
    cuisineTags = parsedCuisine.length ? parsedCuisine.join(";") : null;
    await syncEstablishmentCuisineTags(db, id, payload.cuisine.trim()).catch(() => {});
  }

  await recordReviewEvent(db, {
    establishmentId: id,
    lifecycleState,
    validationLabel,
    validationNotes: notes,
    reviewedAt: updatedAt,
    action: "update_place",
  });

  return Response.json(
    {
      success: true,
      action: "update_place",
      id,
      candidate: candidateFromRow({
        ...existing,
        name,
        kind,
        area,
        address: address || null,
        website: website || null,
        priceLevel,
        note: description || "",
        latitude,
        longitude,
        lifecycleState,
        validationLabel,
        validationNotes: notes,
        updatedAt,
        cuisineTags,
      }),
      reviewedAt: updatedAt,
    },
    { headers: jsonHeaders },
  );
}

async function deletePlace(db: D1Database, id: number, validationNotes: string | null) {
  const existing = await loadEstablishmentDetails(db, id);
  if (!existing) {
    return Response.json({ error: "Establishment not found." }, { headers: jsonHeaders, status: 404 });
  }

  const reviewedAt = new Date().toISOString();
  const notes = joinNotes([validationNotes, `Permanently deleted place #${id} (${existing.name}).`]);
  await recordReviewEvent(db, {
    establishmentId: id,
    lifecycleState: existing.lifecycleState,
    validationLabel: existing.validationLabel,
    validationNotes: notes,
    reviewedAt,
    action: "delete_place",
  });

  const deleteResult = await db.prepare(`DELETE FROM establishments WHERE id = ?`).bind(id).run();
  if (deleteResult.meta?.changes === 0) {
    return Response.json({ error: "Establishment not found." }, { headers: jsonHeaders, status: 404 });
  }

  return Response.json(
    {
      success: true,
      action: "delete_place",
      id,
      reviewedAt,
    },
    { headers: jsonHeaders },
  );
}

async function markClosed(db: D1Database, id: number, validationNotes: string | null) {
  const updatedAt = new Date().toISOString();
  const note = validationNotes || "Stängd / Ej längre i drift (Marked closed by admin)";
  await db
    .prepare(
      `UPDATE establishments
       SET lifecycle_state = 'candidate', validation_label = 'closed_wrong_category', validation_notes = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(note, updatedAt, id)
    .run();

  await recordReviewEvent(db, {
    establishmentId: id,
    lifecycleState: "candidate",
    validationLabel: "closed_wrong_category",
    validationNotes: note,
    reviewedAt: updatedAt,
    action: "mark_closed",
  });

  return Response.json(
    {
      success: true,
      id,
      lifecycleState: "candidate",
      validationLabel: "closed_wrong_category",
      validationNotes: note,
      reviewedAt: updatedAt,
    },
    { headers: jsonHeaders }
  );
}

async function markCommercial(db: D1Database, id: number, validationNotes: string | null) {
  const updatedAt = new Date().toISOString();
  const note = validationNotes || "Kommersiell kedja / ej oberoende (Flagged commercial by admin)";
  const updateResult = await db
    .prepare(
      `UPDATE establishments
       SET chain_status = 'chain',
           lifecycle_state = 'candidate',
           validation_label = 'closed_wrong_category',
           validation_notes = ?,
           updated_at = ?
       WHERE id = ?`
    )
    .bind(note, updatedAt, id)
    .run();

  if (updateResult.meta?.changes === 0) {
    return Response.json({ error: "Establishment not found." }, { headers: jsonHeaders, status: 404 });
  }

  await recordReviewEvent(db, {
    establishmentId: id,
    lifecycleState: "candidate",
    validationLabel: "closed_wrong_category",
    validationNotes: note,
    reviewedAt: updatedAt,
    action: "mark_commercial",
  });

  return Response.json(
    {
      success: true,
      action: "mark_commercial",
      id,
      chainStatus: "chain",
      lifecycleState: "candidate",
      validationLabel: "closed_wrong_category",
      validationNotes: note,
      reviewedAt: updatedAt,
    },
    { headers: jsonHeaders }
  );
}

type CandidateQueryOptions = {
  includeDuplicates: boolean;
  includeNominations: boolean;
};

async function tableExists(db: D1Database, table: string) {
  const { results } = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .bind(table)
    .all<{ name: string }>();
  return Boolean(results?.[0]?.name);
}

/**
 * An imported candidate a reviewer cannot decide on yet: no map position, or
 * neither address nor website. It waits in the "missing data" tab, out of the
 * main queue. User tips always stay in the main queue.
 */
export function sqlQueueNeedsData(alias = "e") {
  return `(${alias}.lifecycle_state = 'candidate'
    AND COALESCE(${alias}.candidate_source_type, '') != 'user_submission'
    AND (${alias}.latitude IS NULL OR ${alias}.longitude IS NULL
      OR (COALESCE(TRIM(${alias}.address), '') = '' AND COALESCE(TRIM(${alias}.website), '') = '')))`;
}

const pendingQueueOrder = `
  GROUP BY e.id
  ORDER BY CASE WHEN e.candidate_source_type = 'user_submission' THEN 0 ELSE 1 END ASC,
           CASE WHEN COALESCE(TRIM(e.address), '') != '' AND COALESCE(TRIM(e.website), '') != '' THEN 0 ELSE 1 END ASC,
           CASE WHEN COALESCE(TRIM(e.opening_hours), '') != '' THEN 0 ELSE 1 END ASC,
           COALESCE(e.created_at, e.updated_at, '') DESC,
           e.id DESC
  LIMIT ?
`;

function buildCandidateSelect(options: CandidateQueryOptions) {
  const duplicateCountSql = options.includeDuplicates ? "NULL" : "0";
  const duplicateMatchesSql = options.includeDuplicates ? "NULL" : "''";
  const nominationSql = options.includeNominations ? nominationCountSubquery() : "0";
  return `
    SELECT
      e.id,
      e.name,
      e.type AS kind,
      e.district AS area,
      e.address,
      e.website,
      e.price_level AS priceLevel,
      e.price_sek AS priceSEK,
      e.latitude,
      e.longitude,
      e.description AS note,
      e.chain_status AS chainStatus,
      e.lifecycle_state AS lifecycleState,
      e.validation_label AS validationLabel,
      e.validation_notes AS validationNotes,
      e.candidate_source_type AS candidateSourceType,
      e.candidate_source_id AS candidateSourceId,
      e.candidate_review_status AS candidateReviewStatus,
      e.candidate_allowed_use AS candidateAllowedUse,
      e.duplicate_resolution AS duplicateResolution,
      e.merged_into_establishment_id AS mergedIntoEstablishmentId,
      e.updated_at AS updatedAt,
      e.created_at AS createdAt,
      COUNT(DISTINCT ev.id) AS evidenceCount,
      GROUP_CONCAT(DISTINCT ev.source_type) AS evidenceSourceTypes,
      MAX(ev.captured_at) AS latestEvidenceAt,
      ${duplicateCountSql} AS possibleDuplicateCount,
      ${duplicateMatchesSql} AS possibleDuplicates,
      ${nominationSql} AS communityNominationCount,
      ${sqlEstablishmentCuisineTagsSelect("e", "cuisineTags")}
    FROM establishments e
    LEFT JOIN evidence_sources ev ON ev.establishment_id = e.id
  `;
}

async function loadCandidates(
  db: D1Database,
  state: CandidateStateFilter,
  limit: number,
  query = "",
  options: CandidateQueryOptions = { includeDuplicates: false, includeNominations: false },
) {
  const select = buildCandidateSelect(options);
  const order = `
    GROUP BY e.id
    ORDER BY
      CASE WHEN ${sqlEstablishmentMissingCuisine("e")} THEN 0 ELSE 1 END ASC,
      CASE WHEN MAX(ev.captured_at) IS NULL THEN 1 ELSE 0 END ASC,
      MAX(ev.captured_at) DESC,
      e.updated_at DESC,
      e.name ASC
    LIMIT ?
  `;

  if (state === "ml_dashboard") {
    return [];
  }

  const trimmedQuery = query.trim();

  if (state === "removed") {
    const { results } = await db.prepare(`${select}
      WHERE (e.validation_label = 'closed_wrong_category' OR e.chain_status = 'chain')
        AND (e.name LIKE ? OR e.address LIKE ? OR e.district LIKE ? OR CAST(e.id AS TEXT) = ?)
      ${order}`).bind(`%${trimmedQuery}%`, `%${trimmedQuery}%`, `%${trimmedQuery}%`, trimmedQuery, limit).all<CandidateRow>();
    return results ?? [];
  }

  if (trimmedQuery) {
    const qPattern = `%${trimmedQuery}%`;
    const searchClause = `(
      e.name LIKE ?
      OR e.address LIKE ?
      OR e.district LIKE ?
      OR e.description LIKE ?
      OR CAST(e.id AS TEXT) = ?
    )`;

    if (state === "all") {
      const { results } = await db
        .prepare(`${select} WHERE ${searchClause} ${order}`)
        .bind(qPattern, qPattern, qPattern, qPattern, trimmedQuery, limit)
        .all<CandidateRow>();
      return results ?? [];
    }

    if (state === "pending_confirmation" || state === "queue_needs_data") {
      const pendingWhere = `
        WHERE (${searchClause})
          AND COALESCE(e.validation_label, '') != 'closed_wrong_category'
          AND COALESCE(e.chain_status, '') != 'chain'
          AND COALESCE(e.duplicate_resolution, '') != 'merged'
          AND (e.lifecycle_state = 'candidate' OR e.latitude IS NULL OR e.longitude IS NULL)
          AND ${state === "queue_needs_data" ? "" : "NOT "}${sqlQueueNeedsData("e")}
      `;
      const { results } = await db
        .prepare(`${select} ${pendingWhere} ${pendingQueueOrder}`)
        .bind(qPattern, qPattern, qPattern, qPattern, trimmedQuery, limit)
        .all<CandidateRow>();
      return results ?? [];
    }

    if (state === "unresolved_region") {
      const broadWhere = `
        WHERE (${searchClause})
          AND COALESCE(e.validation_label, '') != 'closed_wrong_category'
          AND COALESCE(e.chain_status, '') != 'chain'
          AND COALESCE(e.duplicate_resolution, '') != 'merged'
          AND (
          e.district IS NULL
          OR e.district = ''
          OR LOWER(e.district) IN ('stockholm', 'central stockholm', 'north stockholm', 'south stockholm', 'east stockholm', 'west stockholm', 'stockholms lan', 'stockholm county', 'stockholms kommun', 'sweden', 'sverige', 'unspecified')
        )
      `;
      const { results } = await db
        .prepare(`${select} ${broadWhere} ${order}`)
        .bind(qPattern, qPattern, qPattern, qPattern, trimmedQuery, limit)
        .all<CandidateRow>();
      return results ?? [];
    }

    if (state === "needs_input") {
      const needsWhere = `
        WHERE (${searchClause})
          AND COALESCE(e.validation_label, '') != 'closed_wrong_category'
          AND COALESCE(e.chain_status, '') != 'chain'
          AND COALESCE(e.duplicate_resolution, '') != 'merged'
          AND (
          ${sqlEstablishmentMissingCuisine("e")}
          OR e.website IS NULL OR e.website = ''
          OR e.address IS NULL OR e.address = ''
          OR e.district IS NULL OR e.district = ''
          OR LOWER(e.district) IN ('stockholm', 'central stockholm', 'north stockholm', 'south stockholm', 'east stockholm', 'west stockholm', 'stockholms lan', 'stockholm county', 'stockholms kommun', 'sweden', 'sverige', 'unspecified')
        )
      `;
      const { results } = await db
        .prepare(`${select} ${needsWhere} ${order}`)
        .bind(qPattern, qPattern, qPattern, qPattern, trimmedQuery, limit)
        .all<CandidateRow>();
      return results ?? [];
    }

    const activeRemovalFilter =
      state === "candidate"
        ? "AND COALESCE(e.validation_label, '') != 'closed_wrong_category' AND COALESCE(e.chain_status, '') != 'chain' AND COALESCE(e.duplicate_resolution, '') != 'merged'"
        : "";
    const { results } = await db
      .prepare(`${select} WHERE e.lifecycle_state = ? ${activeRemovalFilter} AND ${searchClause} ${order}`)
      .bind(state, qPattern, qPattern, qPattern, qPattern, trimmedQuery, limit)
      .all<CandidateRow>();
    return results ?? [];
  }

  if (state === "all") {
    const { results } = await db.prepare(`${select}${order}`).bind(limit).all<CandidateRow>();
    return results ?? [];
  }

  if (state === "pending_confirmation" || state === "queue_needs_data") {
    const pendingWhere = `
      WHERE COALESCE(e.validation_label, '') != 'closed_wrong_category'
        AND COALESCE(e.chain_status, '') != 'chain'
        AND COALESCE(e.duplicate_resolution, '') != 'merged'
        AND (e.lifecycle_state = 'candidate' OR e.latitude IS NULL OR e.longitude IS NULL)
        AND ${state === "queue_needs_data" ? "" : "NOT "}${sqlQueueNeedsData("e")}
    `;
    const { results } = await db.prepare(`${select}${pendingWhere} ${pendingQueueOrder}`).bind(limit).all<CandidateRow>();
    return results ?? [];
  }

  if (state === "unresolved_region") {
    const broadWhere = `
      WHERE COALESCE(e.validation_label, '') != 'closed_wrong_category'
        AND COALESCE(e.chain_status, '') != 'chain'
        AND COALESCE(e.duplicate_resolution, '') != 'merged'
        AND (
          e.district IS NULL
          OR e.district = ''
          OR LOWER(e.district) IN ('stockholm', 'central stockholm', 'north stockholm', 'south stockholm', 'east stockholm', 'west stockholm', 'stockholms lan', 'stockholm county', 'stockholms kommun', 'sweden', 'sverige', 'unspecified')
        )
    `;
    const { results } = await db.prepare(`${select}${broadWhere} ${order}`).bind(limit).all<CandidateRow>();
    return results ?? [];
  }

  if (state === "needs_input") {
    const needsWhere = `
      WHERE COALESCE(e.validation_label, '') != 'closed_wrong_category'
        AND COALESCE(e.chain_status, '') != 'chain'
        AND COALESCE(e.duplicate_resolution, '') != 'merged'
        AND (
          ${sqlEstablishmentMissingCuisine("e")}
          OR e.website IS NULL OR e.website = ''
          OR e.address IS NULL OR e.address = ''
          OR e.district IS NULL OR e.district = ''
          OR LOWER(e.district) IN ('stockholm', 'central stockholm', 'north stockholm', 'south stockholm', 'east stockholm', 'west stockholm', 'stockholms lan', 'stockholm county', 'stockholms kommun', 'sweden', 'sverige', 'unspecified')
        )
    `;
    const { results } = await db.prepare(`${select}${needsWhere} ${order}`).bind(limit).all<CandidateRow>();
    return results ?? [];
  }

  const activeRemovalFilter =
    state === "candidate"
      ? "AND COALESCE(e.validation_label, '') != 'closed_wrong_category' AND COALESCE(e.chain_status, '') != 'chain' AND COALESCE(e.duplicate_resolution, '') != 'merged'"
      : "";
  const { results } = await db
    .prepare(`${select}WHERE e.lifecycle_state = ? ${activeRemovalFilter} ${order}`)
    .bind(state, limit)
    .all<CandidateRow>();
  return results ?? [];
}

async function loadDuplicateCandidates(
  db: D1Database,
  state: CandidateStateFilter,
  query = "",
  options: CandidateQueryOptions = { includeDuplicates: true, includeNominations: false },
): Promise<CandidateRow[]> {
  const select = buildCandidateSelect(options);
  const trimmedQuery = query.trim();
  const activeWhere = `
    COALESCE(e.validation_label, '') != 'closed_wrong_category'
    AND COALESCE(e.chain_status, '') != 'chain'
    AND COALESCE(e.duplicate_resolution, '') = ''
    ${state === "candidate" ? "AND e.lifecycle_state = 'candidate'" : ""}
  `;

  if (trimmedQuery) {
    const qPattern = `%${trimmedQuery}%`;
    const searchClause = `(
      e.name LIKE ?
      OR e.address LIKE ?
      OR e.district LIKE ?
      OR e.description LIKE ?
      OR CAST(e.id AS TEXT) = ?
    )`;
    const { results } = await db
      .prepare(`${select} WHERE ${activeWhere} AND ${searchClause} GROUP BY e.id`)
      .bind(qPattern, qPattern, qPattern, qPattern, trimmedQuery)
      .all<CandidateRow>();
    return results ?? [];
  }

  const { results } = await db
    .prepare(`${select} WHERE ${activeWhere} GROUP BY e.id`)
    .all<CandidateRow>();
  return results ?? [];
}

async function loadAssetBadgeCounts(
  assets: Env["ASSETS"],
  requestUrl: string,
): Promise<{ byId: Map<number, number>; byNameArea: Map<string, number>; byName: Map<string, number> }> {
  const byId = new Map<number, number>();
  const byNameArea = new Map<string, number>();
  const byName = new Map<string, number>();
  if (!assets) return { byId, byNameArea, byName };
  try {
    const res = await assets.fetch(new URL("/data/places.json", requestUrl).toString());
    if (!res.ok) return { byId, byNameArea, byName };
    const json = (await res.json()) as { places?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
    const places = Array.isArray(json) ? json : json.places ?? [];
    for (const place of places) {
      const badgeCount = getPlaceVerifiedSources(place as Parameters<typeof getPlaceVerifiedSources>[0]).length;
      if (badgeCount < 2) continue;
      if (typeof place.id === "number") byId.set(place.id, badgeCount);
      const normName = normalize(String(place.name ?? ""));
      const normArea = normalize(String(place.area ?? ""));
      if (normName && normArea) byNameArea.set(`${normName}::${normArea}`, badgeCount);
      if (normName) byName.set(normName, Math.max(byName.get(normName) ?? 0, badgeCount));
    }
  } catch {
    // ignore asset read errors and fall back to D1 evidence/tags
  }
  return { byId, byNameArea, byName };
}

async function loadFeaturedCandidates(
  db: D1Database,
  limit: number,
  query = "",
  options: CandidateQueryOptions = { includeDuplicates: false, includeNominations: false },
  assets?: Env["ASSETS"],
  requestUrl = "https://motkarta.local/api/admin/candidates",
): Promise<CandidateRow[]> {
  const select = buildCandidateSelect(options);
  const trimmedQuery = query.trim();
  const baseWhere = `
    COALESCE(e.validation_label, '') != 'closed_wrong_category'
    AND COALESCE(e.chain_status, '') != 'chain'
    AND COALESCE(e.duplicate_resolution, '') != 'merged'
  `;

  let rows: CandidateRow[];
  if (trimmedQuery) {
    const qPattern = `%${trimmedQuery}%`;
    const searchClause = `(
      e.name LIKE ?
      OR e.address LIKE ?
      OR e.district LIKE ?
      OR e.description LIKE ?
      OR CAST(e.id AS TEXT) = ?
    )`;
    const { results } = await db
      .prepare(`${select} WHERE ${baseWhere} AND ${searchClause} GROUP BY e.id`)
      .bind(qPattern, qPattern, qPattern, qPattern, trimmedQuery)
      .all<CandidateRow>();
    rows = results ?? [];
  } else {
    const { results } = await db
      .prepare(`${select} WHERE ${baseWhere} GROUP BY e.id`)
      .all<CandidateRow>();
    rows = results ?? [];
  }

  if (!rows.length) return [];

  // Load D1 tags & evidence names in two lightweight queries so D1 badges also count.
  const [tagRes, evRes, assetBadges] = await Promise.all([
    db.prepare("SELECT establishment_id AS id, tag FROM establishment_tags").all<{ id: number; tag: string }>().catch(() => ({ results: [] })),
    db.prepare("SELECT establishment_id AS id, source_type AS sourceType, source_name AS sourceName FROM evidence_sources").all<{ id: number; sourceType: string | null; sourceName: string | null }>().catch(() => ({ results: [] })),
    loadAssetBadgeCounts(assets, requestUrl),
  ]);

  const tagsById = new Map<number, string[]>();
  for (const t of tagRes.results ?? []) {
    if (!t.tag) continue;
    const list = tagsById.get(t.id);
    if (list) list.push(t.tag);
    else tagsById.set(t.id, [t.tag]);
  }

  const evidenceById = new Map<number, Array<{ sourceType?: string; source?: string }>>();
  for (const ev of evRes.results ?? []) {
    const list = evidenceById.get(ev.id);
    const item = { sourceType: ev.sourceType ?? undefined, source: ev.sourceName ?? undefined };
    if (list) list.push(item);
    else evidenceById.set(ev.id, [item]);
  }

  const scored: Array<{ row: CandidateRow; badgeCount: number }> = [];
  for (const row of rows) {
    const d1BadgeCount = getPlaceVerifiedSources({
      tags: tagsById.get(row.id) ?? [],
      evidence: evidenceById.get(row.id) ?? [],
      kind: row.kind,
    }).length;
    const normName = normalize(row.name ?? "");
    const normArea = normalize(row.area ?? "");
    const assetBadgeCount =
      assetBadges.byId.get(row.id) ??
      (normName && normArea ? assetBadges.byNameArea.get(`${normName}::${normArea}`) : undefined) ??
      (normName ? assetBadges.byName.get(normName) : undefined) ??
      0;
    const badgeCount = Math.max(d1BadgeCount, assetBadgeCount);

    if (row.lifecycleState === "featured" || badgeCount >= 2) {
      scored.push({ row, badgeCount });
    }
  }

  scored.sort((a, b) => {
    const aManual = a.row.lifecycleState === "featured" ? 1 : 0;
    const bManual = b.row.lifecycleState === "featured" ? 1 : 0;
    if (aManual !== bManual) return bManual - aManual;
    if (a.badgeCount !== b.badgeCount) return b.badgeCount - a.badgeCount;
    return (a.row.name ?? "").localeCompare(b.row.name ?? "", "sv");
  });

  return scored.slice(0, limit).map((item) => item.row);
}

async function loadEvidenceProfile(db: D1Database, id: number) {
  const { results } = await db
    .prepare(
      `SELECT
        e.id,
        e.website,
        e.candidate_source_type AS candidateSourceType,
        GROUP_CONCAT(DISTINCT ev.source_type) AS evidenceSourceTypes,
        MAX(ev.captured_at) AS latestEvidenceAt
       FROM establishments e
       LEFT JOIN evidence_sources ev ON ev.establishment_id = e.id
       WHERE e.id = ?
       GROUP BY e.id`,
    )
    .bind(id)
    .all<Pick<CandidateRow, "id" | "website" | "candidateSourceType" | "evidenceSourceTypes" | "latestEvidenceAt">>();

  return results?.[0] ?? null;
}

async function loadEstablishmentDetails(db: D1Database, id: number) {
  const { results } = await db
    .prepare(
      `SELECT
        e.id,
        e.name,
        e.type AS kind,
        e.district AS area,
        e.address,
        e.website,
        e.price_level AS priceLevel,
        e.price_sek AS priceSEK,
        e.latitude,
        e.longitude,
        e.description AS note,
        e.lifecycle_state AS lifecycleState,
        e.validation_label AS validationLabel,
        e.validation_notes AS validationNotes,
        e.candidate_source_type AS candidateSourceType,
        e.candidate_source_id AS candidateSourceId,
        e.candidate_review_status AS candidateReviewStatus,
        e.candidate_allowed_use AS candidateAllowedUse,
        e.duplicate_resolution AS duplicateResolution,
        e.merged_into_establishment_id AS mergedIntoEstablishmentId,
        e.updated_at AS updatedAt,
        e.created_at AS createdAt,
        COUNT(DISTINCT ev.id) AS evidenceCount,
        GROUP_CONCAT(DISTINCT ev.source_type) AS evidenceSourceTypes,
        MAX(ev.captured_at) AS latestEvidenceAt,
        ${sqlEstablishmentCuisineTagsSelect("e", "cuisineTags")}
       FROM establishments e
       LEFT JOIN evidence_sources ev ON ev.establishment_id = e.id
       WHERE e.id = ?
       GROUP BY e.id`,
    )
    .bind(id)
    .all<CandidateRow>();

  return results?.[0] ?? null;
}

async function loadEstablishment(db: D1Database, id: number) {
  const { results } = await db
    .prepare(
      `SELECT id, name, lifecycle_state AS lifecycleState
       FROM establishments
       WHERE id = ?`,
    )
    .bind(id)
    .all<EstablishmentLookupRow>();

  return results?.[0] ?? null;
}

async function mergeDuplicate(
  db: D1Database,
  id: number,
  payload: Record<string, unknown>,
  validationNotes: string | null,
) {
  const targetId = numericId(payload.targetId ?? payload.targetEstablishmentId);
  if (!targetId || targetId === id) {
    return Response.json(
      { error: "Missing or invalid duplicate merge target." },
      { headers: jsonHeaders, status: 400 },
    );
  }

  const [candidate, target] = await Promise.all([
    loadEstablishment(db, id),
    loadEstablishment(db, targetId),
  ]);

  if (!candidate) {
    return Response.json(
      { error: "Candidate not found." },
      { headers: jsonHeaders, status: 404 },
    );
  }

  if (!target) {
    return Response.json(
      { error: "Merge target not found." },
      { headers: jsonHeaders, status: 404 },
    );
  }

  if (target.lifecycleState === "candidate") {
    return Response.json(
      { error: "Duplicate merge target must be baseline, verified, or featured." },
      { headers: jsonHeaders, status: 400 },
    );
  }

  const reviewedAt = new Date().toISOString();
  const notes = joinNotes([
    validationNotes,
    `Merged duplicate candidate #${id} (${candidate.name}) into #${targetId} (${target.name}).`,
  ]);

  await db
    .prepare(
      `INSERT INTO evidence_sources (establishment_id, source_type, source_name, url, confidence, captured_at, summary)
       SELECT ?, source.source_type, source.source_name, source.url, source.confidence, source.captured_at, source.summary
       FROM evidence_sources source
       WHERE source.establishment_id = ?
       AND NOT EXISTS (
         SELECT 1 FROM evidence_sources existing
         WHERE existing.establishment_id = ?
           AND existing.source_type = source.source_type
           AND existing.source_name = source.source_name
           AND COALESCE(existing.url, '') = COALESCE(source.url, '')
       )`,
    )
    .bind(targetId, id, targetId)
    .run();

  await db
    .prepare(
      `INSERT INTO establishment_tags (establishment_id, tag)
       SELECT ?, source.tag
       FROM establishment_tags source
       WHERE source.establishment_id = ?
       AND NOT EXISTS (
         SELECT 1 FROM establishment_tags existing
         WHERE existing.establishment_id = ?
           AND existing.tag = source.tag
       )`,
    )
    .bind(targetId, id, targetId)
    .run();

  await db
    .prepare(
      `UPDATE establishments
       SET address = COALESCE(NULLIF(address, ''), (SELECT address FROM establishments WHERE id = ?)),
           website = COALESCE(NULLIF(website, ''), (SELECT website FROM establishments WHERE id = ?)),
           updated_at = ?
       WHERE id = ?`,
    )
    .bind(id, id, reviewedAt, targetId)
    .run();

  const updateResult = await db
    .prepare(
      `UPDATE establishments
       SET candidate_review_status = 'merged_duplicate',
           duplicate_resolution = 'merged',
           merged_into_establishment_id = ?,
           validation_notes = ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .bind(targetId, notes, reviewedAt, id)
    .run();

  if (updateResult.meta?.changes === 0) {
    return Response.json(
      { error: "Candidate not found." },
      { headers: jsonHeaders, status: 404 },
    );
  }

  await recordReviewEvent(db, {
    establishmentId: id,
    lifecycleState: candidate.lifecycleState,
    validationLabel: null,
    validationNotes: notes,
    reviewedAt,
    action: "merge_duplicate",
    targetEstablishmentId: targetId,
  });

  return Response.json(
    {
      success: true,
      action: "merge_duplicate",
      id,
      targetEstablishmentId: targetId,
      reviewedAt,
    },
    { headers: jsonHeaders },
  );
}

async function keepSeparate(db: D1Database, id: number, validationNotes: string | null) {
  const candidate = await loadEstablishment(db, id);
  if (!candidate) {
    return Response.json(
      { error: "Candidate not found." },
      { headers: jsonHeaders, status: 404 },
    );
  }

  const reviewedAt = new Date().toISOString();
  const notes = joinNotes([validationNotes, "Duplicate check completed: keep as separate place."]);
  const updateResult = await db
    .prepare(
      `UPDATE establishments
       SET candidate_review_status = 'duplicate_checked_keep_separate',
           duplicate_resolution = 'keep_separate',
           validation_notes = ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .bind(notes, reviewedAt, id)
    .run();

  if (updateResult.meta?.changes === 0) {
    return Response.json(
      { error: "Candidate not found." },
      { headers: jsonHeaders, status: 404 },
    );
  }

  await recordReviewEvent(db, {
    establishmentId: id,
    lifecycleState: candidate.lifecycleState,
    validationLabel: null,
    validationNotes: notes,
    reviewedAt,
    action: "keep_separate",
  });

  return Response.json(
    {
      success: true,
      action: "keep_separate",
      id,
      reviewedAt,
    },
    { headers: jsonHeaders },
  );
}

async function updateDistrict(db: D1Database, id: number, payload: Record<string, unknown>, validationNotes: string | null) {
  const district = typeof payload.district === "string" ? payload.district.trim() : typeof payload.area === "string" ? payload.area.trim() : null;
  if (!district) {
    return Response.json(
      { error: "Missing or invalid district name." },
      { headers: jsonHeaders, status: 400 },
    );
  }

  const candidate = await loadEstablishment(db, id);
  if (!candidate) {
    return Response.json(
      { error: "Candidate not found." },
      { headers: jsonHeaders, status: 404 },
    );
  }

  const reviewedAt = new Date().toISOString();
  const notes = joinNotes([validationNotes, `Updated region to '${district}'.`]);
  const updateResult = await db
    .prepare(
      `UPDATE establishments
       SET district = ?, validation_notes = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(district, notes, reviewedAt, id)
    .run();

  if (updateResult.meta?.changes === 0) {
    return Response.json(
      { error: "Candidate not found." },
      { headers: jsonHeaders, status: 404 },
    );
  }

  await recordReviewEvent(db, {
    establishmentId: id,
    lifecycleState: candidate.lifecycleState,
    validationLabel: null,
    validationNotes: notes,
    reviewedAt,
    action: "update_district",
  });

  return Response.json(
    {
      success: true,
      action: "update_district",
      id,
      district,
      reviewedAt,
    },
    { headers: jsonHeaders },
  );
}

async function updateWebsite(db: D1Database, id: number, payload: Record<string, unknown>, validationNotes: string | null) {
  const websiteInput = typeof payload.website === "string" ? payload.website.trim() : typeof payload.url === "string" ? payload.url.trim() : null;
  if (!websiteInput) {
    return Response.json(
      { error: "Missing or invalid website URL." },
      { headers: jsonHeaders, status: 400 },
    );
  }

  let websiteUrl = websiteInput;
  if (!websiteUrl.startsWith("http://") && !websiteUrl.startsWith("https://")) {
    websiteUrl = `https://${websiteUrl}`;
  }

  const candidate = await loadEstablishment(db, id);
  if (!candidate) {
    return Response.json(
      { error: "Candidate not found." },
      { headers: jsonHeaders, status: 404 },
    );
  }

  const reviewedAt = new Date().toISOString();
  let scrapedPhotoUrl: string | null = null;
  let scrapeSkippedReason: string | null = null;
  let skippedLogoCount = 0;

  if (payload.scrapeImage !== false) {
    try {
      const resp = await fetch(websiteUrl, {
        headers: {
          "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Motkarta/1.0",
          accept: "text/html,application/xhtml+xml",
        },
      });
      if (resp.ok) {
        const html = await resp.text();
        const scrapeResult = extractWebsiteImageFromHtml(html, websiteUrl);
        skippedLogoCount = scrapeResult.skippedLogoUrls.length;
        if (scrapeResult.skippedAsLogoBanner) {
          scrapeSkippedReason = scrapeResult.skipReason ?? "logo_banner";
          try {
            await db
              .prepare(`DELETE FROM place_photos WHERE id = ? AND place_id = ?`)
              .bind(`web-scraped-${id}`, id)
              .run();
          } catch (cleanupError) {
            console.warn("Could not remove logo-banner scrape from D1", cleanupError);
          }
        } else if (scrapeResult.imageUrl) {
          scrapedPhotoUrl = scrapeResult.imageUrl;
        }
      }
    } catch (scrapeErr) {
      console.warn("Website image scrape failed", scrapeErr);
    }
  }

  const notes = joinNotes([
    validationNotes,
    `Updated website to '${websiteUrl}'.`,
    scrapedPhotoUrl
      ? skippedLogoCount > 0
        ? `Scraped venue photo '${scrapedPhotoUrl}' after skipping ${skippedLogoCount} logo/banner candidate(s).`
        : `Scraped venue photo '${scrapedPhotoUrl}'.`
      : "",
    scrapeSkippedReason === "logo_banner"
      ? `Skipped ${skippedLogoCount || 1} website image candidate(s) because they look like logo/social banners rather than venue photography.`
      : "",
  ]);

  await db
    .prepare(
      `UPDATE establishments
       SET website = ?, validation_notes = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(websiteUrl, notes, reviewedAt, id)
    .run();

  try {
    await db
      .prepare(
        `INSERT INTO evidence_sources (establishment_id, source_type, source_name, url, confidence, captured_at, summary)
         VALUES (?, 'official_site', 'Official Venue Website', ?, 0.9, ?, ?)`,
      )
      .bind(
        id,
        websiteUrl,
        reviewedAt,
        scrapedPhotoUrl
          ? skippedLogoCount > 0
            ? `Venue website verified by admin. Scraped venue photo after skipping ${skippedLogoCount} logo/banner candidate(s): ${scrapedPhotoUrl}`
            : `Venue website and venue photo metadata scraped by admin: ${scrapedPhotoUrl}`
          : scrapeSkippedReason === "logo_banner"
            ? "Venue website verified by admin. Auto-scrape found only logo/social banner images."
            : "Venue website verified by admin.",
      )
      .run();
  } catch (evidenceError) {
    console.warn("Could not insert official_site evidence", evidenceError);
  }

  if (scrapedPhotoUrl) {
    try {
      await db
        .prepare(
          `INSERT INTO place_photos (id, place_id, url, thumbnail_url, caption, credit, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             url = excluded.url,
             thumbnail_url = excluded.thumbnail_url,
             caption = excluded.caption,
             credit = excluded.credit`,
        )
        .bind(
          `web-scraped-${id}`,
          id,
          scrapedPhotoUrl,
          scrapedPhotoUrl,
          `${candidate.name} Official Web Photo`,
          "Official Venue Website",
          reviewedAt,
        )
        .run();
    } catch (dbMediaError) {
      console.warn("Could not insert scraped photo into D1", dbMediaError);
    }
  }

  await recordReviewEvent(db, {
    establishmentId: id,
    lifecycleState: candidate.lifecycleState,
    validationLabel: null,
    validationNotes: notes,
    reviewedAt,
    action: "update_website",
  });

  return Response.json(
    {
      success: true,
      action: "update_website",
      id,
      website: websiteUrl,
      scrapedPhotoUrl,
      scrapeSkippedReason,
      skippedLogoCount,
      reviewedAt,
    },
    { headers: jsonHeaders },
  );
}

async function recordReviewEvent(
  db: D1Database,
  event: {
    establishmentId: number;
    lifecycleState: PlaceLifecycleState;
    validationLabel: ValidationLabel | null;
    validationNotes: string | null;
    reviewedAt: string;
    action: AdminAction;
    targetEstablishmentId?: number;
  },
) {
  try {
    await db
      .prepare(
        `INSERT INTO admin_review_events
          (establishment_id, lifecycle_state, validation_label, validation_notes, reviewed_at, action, target_establishment_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        event.establishmentId,
        event.lifecycleState,
        event.validationLabel,
        event.validationNotes,
        event.reviewedAt,
        event.action,
        event.targetEstablishmentId ?? null,
      )
      .run();
  } catch (error) {
    console.warn("Could not write admin_review_events audit row", error);
    return;
  }

  await syncReviewLabelCheckpoint(db, { exportedBy: "auto_review", updatedAt: event.reviewedAt });
}

function candidateFromRow(row: CandidateRow) {
  const area = resolveStockholmRegion({
    name: row.name,
    area: row.area,
    address: row.address ?? undefined,
    latitude: row.latitude ?? undefined,
    longitude: row.longitude ?? undefined,
  });

  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    cuisine: row.cuisineTags ? cuisinesFromTagList(row.cuisineTags.split(";")) : "",
    area,
    address: row.address,
    website: row.website,
    priceLevel: typeof row.priceLevel === "number" ? row.priceLevel : null,
    priceSEK: row.priceSEK ?? null,
    latitude: typeof row.latitude === "number" ? row.latitude : null,
    longitude: typeof row.longitude === "number" ? row.longitude : null,
    note: row.note,
    chainStatus: row.chainStatus === "chain" ? "chain" : row.chainStatus === "independent" ? "independent" : "unknown",
    lifecycleState: row.lifecycleState,
    validationLabel: row.validationLabel ?? null,
    validationNotes: row.validationNotes ?? null,
    candidateSourceType: row.candidateSourceType,
    candidateSourceId: row.candidateSourceId,
    candidateReviewStatus: row.candidateReviewStatus,
    candidateAllowedUse: row.candidateAllowedUse,
    duplicateResolution: row.duplicateResolution,
    mergedIntoEstablishmentId: row.mergedIntoEstablishmentId,
    updatedAt: row.updatedAt,
    createdAt: row.createdAt,
    evidenceCount: Number(row.evidenceCount ?? 0),
    evidenceSourceTypes: parseEvidenceSources(row.evidenceSourceTypes),
    latestEvidenceAt: row.latestEvidenceAt,
    evidenceGate: evidenceGateProfile(row),
    possibleDuplicateCount: Number(row.possibleDuplicateCount ?? 0),
    possibleDuplicates: parsePossibleDuplicates(row.possibleDuplicates),
    communityNominationCount: Number(row.communityNominationCount ?? 0),
  };
}

async function enrichCandidatesWithDuplicates(db: D1Database, rows: CandidateRow[]) {
  const needsLookup = rows.filter(
    (row) => row.possibleDuplicateCount === null || row.possibleDuplicateCount === undefined,
  );
  if (needsLookup.length === 0) return;

  const publishedRes = await db
    .prepare(
      `SELECT id, name, type, district, address, latitude, longitude, lifecycle_state
       FROM establishments
       WHERE lifecycle_state IN ('baseline', 'verified', 'featured')
         AND COALESCE(validation_label, '') != 'closed_wrong_category'
         AND COALESCE(chain_status, '') != 'chain'`,
    )
    .all<PublishedEstablishmentLookup>()
    .catch(() => ({ results: [] as PublishedEstablishmentLookup[] }));
  const published = (publishedRes.results ?? []).filter(
    (row) => !isExcludedCatalogPlace({ id: row.id, name: row.name }),
  );
  if (published.length === 0) {
    for (const row of needsLookup) {
      row.possibleDuplicateCount = 0;
      row.possibleDuplicates = "";
    }
    return;
  }

  const dupMap = findDuplicatesInMemory(needsLookup, published);
  for (const row of needsLookup) {
    const matches = dupMap.get(row.id) ?? [];
    row.possibleDuplicateCount = matches.length;
    row.possibleDuplicates = serializeDuplicateMatches(matches);
  }
}

function nominationCountSubquery() {
  return `(SELECT COUNT(*)
      FROM recommendation_events re
      WHERE re.establishment_id = e.id
        AND re.recommendation_mode = 'hidden_gems')`;
}

function evidenceGateProfile(
  row: Pick<CandidateRow, "candidateSourceType" | "evidenceSourceTypes" | "latestEvidenceAt" | "website"> & {
    cuisineTags?: string | null;
  },
) {
  const evidenceSourceTypes = parseEvidenceSources(row.evidenceSourceTypes);
  const independentEvidenceTypes = independentEvidenceTypesFor(evidenceSourceTypes, row.candidateSourceType);
  const hasGoogleOnlySignal =
    independentEvidenceTypes.length === 0 &&
    [row.candidateSourceType, ...evidenceSourceTypes].some((sourceType) => sourceType === "google_metadata");
  const hasCurrentExistence = Boolean(row.latestEvidenceAt || row.website);
  const hasCuisineLabel = Boolean(row.cuisineTags?.trim());
  const sourceGaps = [
    hasCuisineLabel ? "" : "needs_cuisine_label",
    independentEvidenceTypes.length < 2 ? "needs_second_independent_evidence" : "",
    evidenceSourceTypes.includes("osm") || row.candidateSourceType === "osm_baseline" ? "" : "needs_osm_or_open_data_match",
    hasCurrentExistence ? "" : "needs_current_existence_signal",
    hasGoogleOnlySignal ? "google_metadata_only" : "",
  ].filter(Boolean);

  return {
    independentEvidenceCount: independentEvidenceTypes.length,
    independentEvidenceTypes,
    canPromoteHiddenGem: independentEvidenceTypes.length >= 2,
    hasCurrentExistence,
    sourceGaps,
  };
}

function independentEvidenceTypesFor(evidenceSourceTypes: string[], candidateSourceType: string | null) {
  const sourceTypes = new Set([candidateSourceType, ...evidenceSourceTypes].filter((item): item is string => Boolean(item)));
  const independent = new Set<string>();
  for (const sourceType of sourceTypes) {
    const normalized = normalizeEvidenceSourceType(sourceType);
    if (hiddenGemEvidenceSourceTypes.has(normalized)) {
      independent.add(normalized);
    }
  }
  return [...independent].sort();
}

function normalizeEvidenceSourceType(sourceType: string) {
  if (sourceType === "osm_baseline") {
    return "osm";
  }
  if (sourceType === "municipal_unmatched") {
    return "inspection";
  }
  if (sourceType === "independent_editorial") {
    return "editorial";
  }
  return sourceType;
}

function isLifecycleState(value: string): value is PlaceLifecycleState {
  return lifecycleStates.includes(value as PlaceLifecycleState);
}

function isStateFilter(value: string): value is CandidateStateFilter {
  return stateFilters.includes(value as CandidateStateFilter);
}

function normalizeAction(value: unknown): AdminAction | null {
  if (value === undefined || value === null || value === "") {
    return "promote";
  }

  if (typeof value === "string" && adminActions.includes(value as AdminAction)) {
    return value as AdminAction;
  }

  return null;
}

function normalizePriceLevel(value: unknown): number | null | "invalid" {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 4) {
    return "invalid";
  }

  return numeric;
}

function normalizeValidationLabel(value: unknown): ValidationLabel | null | "invalid" {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value === "string" && validationLabels.includes(value as ValidationLabel)) {
    return value as ValidationLabel;
  }

  return "invalid";
}

function normalizeNotes(value: unknown) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 2_000) : null;
}

function numericId(value: unknown) {
  const id = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(id) && id > 0 ? id : null;
}

function clampLimit(value: string | null) {
  const parsed = Number(value ?? 100);
  if (!Number.isFinite(parsed)) {
    return 100;
  }

  return Math.min(200, Math.max(1, Math.floor(parsed)));
}

function parseEvidenceSources(value: string | null) {
  if (!value) {
    return [];
  }

  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function parsePossibleDuplicates(value: string | null) {
  if (!value) {
    return [];
  }

  return value
    .split(";;")
    .map((entry) => {
      const [id, name, kind, area, lifecycleState, reason] = entry.split("|");
      const parsedId = Number(id);
      if (!Number.isInteger(parsedId)) {
        return null;
      }
      return {
        id: parsedId,
        name: name ?? "",
        kind: kind ?? "",
        area: area ?? "",
        lifecycleState: lifecycleState ?? "",
        reason: reason ?? "possible_match",
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
}

function joinNotes(notes: Array<string | null>) {
  return notes.map((note) => note?.trim()).filter(Boolean).join(" ");
}
