import { requireAdmin, type AdminAuthEnv } from "../../../lib/admin-auth.ts";
import { isD1QuotaError } from "../../../lib/admin-d1.ts";
import { priceDisplay } from "../../../lib/price-display.ts";

/**
 * "Pris saknas": website price suggestions the price plan could not apply on its own.
 * Decisions write neutral display facts (price text or the admin price level) and never
 * admin_review_events: a price is not a quality or hidden-gem label.
 */

type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
};
type D1Database = { prepare(query: string): D1Statement };
type EventContext<Env> = { request: Request; env: Env };
type Env = { DB?: unknown } & AdminAuthEnv;

export type PriceSuggestionRow = {
  placeId: number;
  name: string;
  type: string;
  district: string;
  website: string | null;
  value: string;
  reason: string;
  sourceUrl: string | null;
  amountCount: number | null;
};

const jsonHeaders = { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" };
const LIVE = "e.duplicate_resolution IS NULL AND e.merged_into_establishment_id IS NULL AND e.lifecycle_state IN ('baseline','verified','featured')";
const UNPRICED = "(e.price_sek IS NULL OR e.price_sek = '') AND e.price_level IS NULL";
const missingTable = (error: unknown) => /no such table: price_suggestions/i.test(String(error));

function failure(error: unknown, label: string) {
  if (missingTable(error)) {
    return Response.json({ error: "Run migration 0014_price_suggestions.sql first.", suggestions: [] }, { headers: jsonHeaders, status: 503 });
  }
  console.error(`${label} /api/admin/price-suggestions failed:`, error);
  return Response.json(
    { error: isD1QuotaError(error) ? "D1 quota exceeded." : "Price suggestions are unavailable.", quotaExceeded: isD1QuotaError(error) },
    { headers: jsonHeaders, status: isD1QuotaError(error) ? 429 : 500 },
  );
}

export async function onRequestGet(context: EventContext<Env>) {
  const auth = await requireAdmin(context.request, context.env);
  if (auth) return auth;
  const db = context.env.DB as D1Database | undefined;
  if (!db) return Response.json({ error: "No production D1 dataset is bound.", suggestions: [] }, { headers: jsonHeaders, status: 503 });
  try {
    // Places priced since the suggestion was made drop out on their own.
    const { results = [] } = await db.prepare(
      `SELECT s.place_id AS placeId, e.name, e.type, e.district, e.website, s.value, s.reason,
              s.source_url AS sourceUrl, s.amount_count AS amountCount
         FROM price_suggestions s JOIN establishments e ON e.id = s.place_id
        WHERE s.status = 'pending' AND ${LIVE} AND ${UNPRICED}
        ORDER BY s.reason, e.name`,
    ).all<PriceSuggestionRow>();
    const unpriced = await db.prepare(`SELECT COUNT(*) AS n FROM establishments e WHERE ${LIVE} AND ${UNPRICED}`).first<{ n: number }>();
    return Response.json({ suggestions: results, unpricedCount: unpriced?.n ?? null }, { headers: jsonHeaders });
  } catch (error) {
    return failure(error, "GET");
  }
}

type Decision = { placeId?: unknown; action?: unknown; level?: unknown };

export async function onRequestPost(context: EventContext<Env>) {
  const auth = await requireAdmin(context.request, context.env);
  if (auth) return auth;
  const db = context.env.DB as D1Database | undefined;
  if (!db) return Response.json({ error: "No production D1 dataset is bound." }, { headers: jsonHeaders, status: 503 });
  const body = (await context.request.json().catch(() => ({}))) as Decision;
  const placeId = Number(body.placeId);
  const action = body.action;
  if (!Number.isSafeInteger(placeId) || placeId <= 0) return Response.json({ error: "Invalid place id." }, { headers: jsonHeaders, status: 400 });
  if (action !== "accept" && action !== "set_level" && action !== "reject") {
    return Response.json({ error: "Action must be accept, set_level or reject." }, { headers: jsonHeaders, status: 400 });
  }
  const level = Number(body.level);
  if (action === "set_level" && !(level >= 1 && level <= 4 && Number.isInteger(level))) {
    return Response.json({ error: "Price level must be 1–4." }, { headers: jsonHeaders, status: 400 });
  }
  try {
    const suggestion = await db.prepare(
      "SELECT place_id AS placeId, value, source_url AS sourceUrl, amount_count AS amountCount FROM price_suggestions WHERE place_id = ? AND status = 'pending'",
    ).bind(placeId).first<{ placeId: number; value: string; sourceUrl: string | null; amountCount: number | null }>();
    if (!suggestion) return Response.json({ error: "No pending price suggestion for this place." }, { headers: jsonHeaders, status: 404 });
    const now = new Date().toISOString();

    if (action === "accept") {
      if (!priceDisplay(suggestion.value)) return Response.json({ error: "The suggested price cannot be shown." }, { headers: jsonHeaders, status: 422 });
      // Only fill an empty price: an edit made elsewhere since the suggestion wins.
      const update = await db.prepare(
        "UPDATE establishments SET price_sek = ?, updated_at = ? WHERE id = ? AND (price_sek IS NULL OR price_sek = '') AND price_level IS NULL",
      ).bind(suggestion.value, now, placeId).run();
      if (!update.meta?.changes) return Response.json({ error: "This place already has a price." }, { headers: jsonHeaders, status: 409 });
      const factId = `${placeId}:website:priceSEK`;
      const fact = {
        id: factId, placeId, field: "priceSEK", value: suggestion.value, source: "Venue website",
        url: suggestion.sourceUrl ?? undefined, capturedAt: now, verification: "listed",
        method: "menu-amounts-v1", amountCount: suggestion.amountCount ?? undefined, adminConfirmedAt: now,
      };
      await db.prepare(
        "INSERT INTO place_source_facts (id, place_id, fact_json, captured_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET fact_json = excluded.fact_json, captured_at = excluded.captured_at",
      ).bind(factId, placeId, JSON.stringify(fact), now).run();
    } else if (action === "set_level") {
      const update = await db.prepare(
        "UPDATE establishments SET price_level = ?, updated_at = ? WHERE id = ? AND price_level IS NULL",
      ).bind(level, now, placeId).run();
      if (!update.meta?.changes) return Response.json({ error: "This place already has a price level." }, { headers: jsonHeaders, status: 409 });
    }
    const status = action === "accept" ? "accepted" : action === "set_level" ? "set_level" : "rejected";
    await db.prepare("UPDATE price_suggestions SET status = ?, decided_at = ? WHERE place_id = ?").bind(status, now, placeId).run();
    return Response.json({ success: true, status, decidedAt: now }, { headers: jsonHeaders });
  } catch (error) {
    return failure(error, "POST");
  }
}
