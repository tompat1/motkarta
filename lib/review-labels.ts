import { DUPLICATE_EVENT_ACTIONS, LABEL_EVENT_ACTIONS } from "./review-event-actions.ts";

export type ReviewEventExportRow = {
  event_id?: number | string | null;
  establishment_id?: number | string | null;
  id?: number | string | null;
  name?: unknown;
  candidate_source_type?: unknown;
  candidate_source_id?: unknown;
  duplicate_resolution?: unknown;
  merged_into_establishment_id?: number | string | null;
  lifecycle_state?: unknown;
  validation_label?: unknown;
  validation_notes?: unknown;
  action?: unknown;
  target_establishment_id?: number | string | null;
  reviewed_at?: unknown;
};

type ReviewLabelExportOptions = {
  updatedAt?: string;
};

/** Bump when the rules that turn review events into labels change. */
export const REVIEW_LABEL_EXPORT_VERSION = "review-labels-v2";

export function buildReviewLabelExport(rows: ReviewEventExportRow[], options: ReviewLabelExportOptions = {}) {
  // Per place, three latest events: any action, a label decision, a duplicate decision.
  // Edits (district, website) and duplicate decisions carry no label, so they must not
  // replace an earlier human label. Unknown actions are never labels.
  const latestAny = new Map<string, ReviewEventExportRow>();
  const latestLabel = new Map<string, ReviewEventExportRow>();
  const latestDuplicate = new Map<string, ReviewEventExportRow>();

  for (const row of rows) {
    const key = clean(row.establishment_id ?? row.id);
    if (!key) {
      continue;
    }
    // Rows from before the action column existed default to promote.
    const action = clean(row.action) || "promote";
    keepNewest(latestAny, key, row);
    if (LABEL_EVENT_ACTIONS.has(action)) keepNewest(latestLabel, key, row);
    if (DUPLICATE_EVENT_ACTIONS.has(action)) keepNewest(latestDuplicate, key, row);
  }

  const labels = [];
  const duplicateResolutions = [];

  for (const [placeId, anyRow] of latestAny) {
    const labelRow = latestLabel.get(placeId);
    const validationLabel = clean(labelRow?.validation_label);
    if (labelRow && validationLabel) {
      labels.push({
        ...exportBase(placeId, labelRow),
        label: validationLabel,
      });
    }

    const duplicateResolution = clean(anyRow.duplicate_resolution);
    const duplicateRow = latestDuplicate.get(placeId) ?? (duplicateResolution ? anyRow : undefined);
    if (duplicateRow) {
      duplicateResolutions.push({
        ...exportBase(placeId, duplicateRow),
        action: clean(duplicateRow.action),
        duplicateResolution,
        targetEstablishmentId: duplicateRow.target_establishment_id ?? duplicateRow.merged_into_establishment_id ?? null,
      });
    }
  }

  return {
    updatedAt: options.updatedAt ?? new Date().toISOString(),
    version: REVIEW_LABEL_EXPORT_VERSION,
    policy:
      "Human validation labels exported from admin review events. Each label comes from the place's latest label decision (promote, create, edit, mark closed, mark commercial); district and website edits never change it. Duplicate resolutions are kept separate from hidden-gem/mainstream labels.",
    labels,
    duplicateResolutions,
  };
}

function exportBase(placeId: string, row: ReviewEventExportRow) {
  return {
    id: `place:${placeId}`,
    name: clean(row.name),
    sourceType: clean(row.candidate_source_type),
    sourceId: clean(row.candidate_source_id),
    notes: clean(row.validation_notes),
    reviewedAt: clean(row.reviewed_at),
  };
}

function keepNewest(map: Map<string, ReviewEventExportRow>, key: string, row: ReviewEventExportRow) {
  const existing = map.get(key);
  if (!existing || isNewerReviewEvent(row, existing)) {
    map.set(key, row);
  }
}

export function extractReviewRows(payload: unknown): ReviewEventExportRow[] {
  if (Array.isArray(payload)) {
    const first = payload[0];
    if (isObject(first) && Array.isArray(first.results)) {
      return first.results as ReviewEventExportRow[];
    }
    return payload as ReviewEventExportRow[];
  }

  if (isObject(payload) && Array.isArray(payload.results)) {
    return payload.results as ReviewEventExportRow[];
  }

  throw new Error("Expected a JSON array, Wrangler D1 JSON response, or object with results.");
}

function isNewerReviewEvent(candidate: ReviewEventExportRow, current: ReviewEventExportRow) {
  const candidateTime = Date.parse(clean(candidate.reviewed_at)) || 0;
  const currentTime = Date.parse(clean(current.reviewed_at)) || 0;
  if (candidateTime !== currentTime) {
    return candidateTime > currentTime;
  }

  return numericSortValue(candidate.event_id) > numericSortValue(current.event_id);
}

function numericSortValue(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isObject(value: unknown): value is { results?: unknown } {
  return Boolean(value) && typeof value === "object";
}

function clean(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}
