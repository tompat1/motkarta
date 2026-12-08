import { loadPlacesFromD1 } from '../../lib/place-records.ts';
import { enrichD1PlaceFromStatic } from '../../lib/place-catalog-merge.ts';
import { filterPublishedPlaces, isClosedPlace, loadUnpublishedPlaces, type PlaceIdentity, type VisibilityDatabase } from '../../lib/place-visibility.ts';
import { VERSIONS, type AiBinding, type ConciergePlace, type QueryContext, type VectorBinding } from '../../lib/concierge/contracts.ts';
import { coordinates } from '../../lib/concierge/gates.ts';
import { normalize } from '../../lib/concierge/facts.ts';
import { lexicalCandidates, fuseCandidates, filterCandidatesByAnchorRadius, resolveActiveGeoAnchor } from '../../lib/concierge/retrieval.ts';
import { buildResponse } from '../../lib/concierge/response.ts';
import { semanticCandidates, withinDeadline } from '../../lib/concierge/providers.ts';
import { synthesize } from '../../lib/concierge/synthesis.ts';
import { parseAction, parseIntent } from '../../lib/concierge/intent.ts';
import { isProhibitedDomain, filterExternalWebResults, parseDuckDuckGoHtml, sanitizeExternalSearchQuery } from '../../lib/concierge/web-search.ts';

export { extractStructuredFilters } from '../../lib/concierge/filters.ts';
export { retrieveAndSynthesize } from '../../lib/concierge/response.ts';
export { isProhibitedDomain };
export type Env = {
  DB?: Parameters<typeof loadPlacesFromD1>[0]; AI?: AiBinding; CONCIERGE_INDEX?: VectorBinding;
  CONCIERGE_RETRIEVAL_MODE?: string; CONCIERGE_SYNTHESIS_MODE?: string;
  CONCIERGE_SYNTHESIS_MODEL?: string;
  CONCIERGE_MIN_SIMILARITY?: string;
  CONCIERGE_DEADLINE_MS?: string;
  CONCIERGE_RATE_LIMITER?: { limit(input: { key: string }): Promise<{ success: boolean }> };
  CONCIERGE_RATE_GATE?: { fetch(request: Request): Promise<Response> };
  ASSETS?: { fetch(input: Request | string, init?: RequestInit): Promise<Response> };
  BRAVE_SEARCH_API_KEY?: string;
  TAVILY_API_KEY?: string;
};

export const DEFAULT_CONCIERGE_DEADLINE_MS = 4500;
export const MAX_CONCIERGE_DEADLINE_MS = 12000;

const CONCIERGE_CATALOG_CACHE_TTL_MS = 300_000;
const RATE_GATE_RPC_TIMEOUT_MS = 2500;
let conciergeCatalogCache: {
  db: Env['DB'];
  expiresAt: number;
  places: ConciergePlace[];
  blocked: PlaceIdentity[];
  sourceNamespace: string;
} | null = null;

/** Production stays at 4.5s unless a preview/explicit env raises the wall budget. */
export function processingDeadlineMs(env: Env = {}): number {
  const raw = Number(env.CONCIERGE_DEADLINE_MS);
  if (!Number.isInteger(raw) || raw < DEFAULT_CONCIERGE_DEADLINE_MS || raw > MAX_CONCIERGE_DEADLINE_MS) {
    return DEFAULT_CONCIERGE_DEADLINE_MS;
  }
  return raw;
}

export async function fetchExternalWebResults(query: string, env: Env, deadline: number): Promise<import('../../lib/concierge/contracts.ts').ExternalWebResult[]> {
  const timeoutMs = Math.max(100, Math.min(1800, deadline - Date.now()));
  if (timeoutMs <= 100) return [];

  // 1. Brave Search API (if configured)
  if (env.BRAVE_SEARCH_API_KEY?.trim()) {
    try {
      const searchUrl = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query + ' Stockholm café restaurang mat')}&count=8`;
      const res = await withinDeadline(
        fetch(searchUrl, {
          headers: {
            'Accept': 'application/json',
            'X-Subscription-Token': env.BRAVE_SEARCH_API_KEY.trim(),
          },
        }),
        timeoutMs,
      );
      if (res.ok) {
        const data = await res.json() as { web?: { results?: Array<{ title?: string; url?: string; description?: string }> } };
        const raw = (data.web?.results ?? []).map((r) => ({
          title: r.title || '',
          url: r.url || '',
          snippet: r.description || '',
          domain: '',
        }));
        const cleaned = filterExternalWebResults(raw);
        if (cleaned.length) return cleaned;
      }
    } catch {
      // fallback
    }
  }

  // 2. Tavily Search API (if configured)
  if (env.TAVILY_API_KEY?.trim()) {
    try {
      const res = await withinDeadline(
        fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: env.TAVILY_API_KEY.trim(),
            query: `${query} Stockholm café restaurang`,
            max_results: 8,
          }),
        }),
        timeoutMs,
      );
      if (res.ok) {
        const data = await res.json() as { results?: Array<{ title?: string; url?: string; content?: string }> };
        const raw = (data.results ?? []).map((r) => ({
          title: r.title || '',
          url: r.url || '',
          snippet: r.content || '',
          domain: '',
        }));
        const cleaned = filterExternalWebResults(raw);
        if (cleaned.length) return cleaned;
      }
    } catch {
      // fallback
    }
  }

  // 3. Open Web / DuckDuckGo HTML Fallback (always accessible, zero commercial trackers or API keys required)
  try {
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query + ' Stockholm café restaurang mat')}`;
    const res = await withinDeadline(
      fetch(searchUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'sv-SE,sv;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      }),
      timeoutMs,
    );
    if (res.ok) {
      const html = await res.text();
      const cleaned = parseDuckDuckGoHtml(html);
      if (cleaned.length) return cleaned;
    }
  } catch {
    // ignore
  }

  return [];
}
type EventContext = { request: Request; env: Env };
const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const MAX_BODY = 8192;

async function readBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new Error('body_too_large');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('invalid_body');
  const chunks: Uint8Array[] = []; let size = 0;
  const timer = setTimeout(() => { void reader.cancel().catch(() => {}); }, 1000);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel(); throw new Error('body_too_large'); }
      chunks.push(value);
    }
  } finally { clearTimeout(timer); reader.releaseLock(); }
  const joined = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(joined));
}
export function validateRequest(value: unknown): { query: string; context: QueryContext } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid_body');
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some((key) => !['query', 'language', 'location', 'radiusKm', 'messages', 'allowWebSearch'].includes(key))) throw new Error('unsupported_field');
  if (typeof body.query !== 'string' || !body.query.trim() || body.query.length > 1000) throw new Error('invalid_query');
  if (body.language !== undefined && !['sv', 'en'].includes(String(body.language))) throw new Error('invalid_language');
  if (body.location !== undefined && !coordinates(body.location)) throw new Error('invalid_location');
  if (body.radiusKm !== undefined && (typeof body.radiusKm !== 'number' || !Number.isFinite(body.radiusKm) || body.radiusKm <= 0 || body.radiusKm > 25)) throw new Error('invalid_radius');
  if (body.allowWebSearch !== undefined && typeof body.allowWebSearch !== 'boolean') throw new Error('invalid_allow_web_search');
  let validMessages: import('../../lib/concierge/contracts.ts').ChatMessage[] | undefined = undefined;
  if (body.messages !== undefined) {
    if (!Array.isArray(body.messages) || body.messages.length > 10) throw new Error('invalid_messages');
    for (const msg of body.messages) {
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) throw new Error('invalid_messages');
      const m = msg as Record<string, unknown>;
      if (!['user', 'assistant'].includes(String(m.role)) || typeof m.content !== 'string' || !m.content.trim() || m.content.length > 1000) {
        throw new Error('invalid_messages');
      }
      if (m.timestamp !== undefined && typeof m.timestamp !== 'string' && typeof m.timestamp !== 'number') {
        throw new Error('invalid_messages');
      }
    }
    validMessages = body.messages.map((msg) => {
      const m = msg as { role: 'user' | 'assistant'; content: string; timestamp?: string | number };
      return {
        role: m.role,
        content: m.content.trim(),
        ...(m.timestamp !== undefined ? { timestamp: m.timestamp } : {}),
      };
    });
  }
  return {
    query: body.query.trim(),
    context: {
      language: body.language as QueryContext['language'],
      location: body.location as QueryContext['location'],
      radiusKm: body.radiusKm as number | undefined,
      messages: validMessages,
      allowWebSearch: body.allowWebSearch as boolean | undefined,
    },
  };
}
export async function requestAiPermit(
  env: Env,
  key: string,
  units: number,
  outStatus?: { reason?: string },
  timeoutMs = RATE_GATE_RPC_TIMEOUT_MS,
): Promise<boolean> {
  if (env.CONCIERGE_RATE_LIMITER) {
    try {
      const res = await withinDeadline(env.CONCIERGE_RATE_LIMITER.limit({ key }), 250);
      if (!res.success) {
        if (outStatus) outStatus.reason = 'ai_rate_gate_closed';
        return false;
      }
      return true;
    } catch {
      if (outStatus) outStatus.reason = 'ai_rate_gate_unavailable';
      return false;
    }
  }
  if (!env.CONCIERGE_RATE_GATE) {
    if (outStatus) outStatus.reason = 'ai_rate_gate_closed';
    return false;
  }
  try {
    const response = await withinDeadline(env.CONCIERGE_RATE_GATE.fetch(new Request('https://concierge-rate-gate.internal/limit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key, units }),
    })), Math.max(250, Math.min(RATE_GATE_RPC_TIMEOUT_MS, timeoutMs)));
    if (!response.ok) {
      if (response.status >= 500) {
        if (outStatus) outStatus.reason = 'ai_rate_gate_unavailable';
      } else {
        if (outStatus) outStatus.reason = 'ai_rate_gate_closed';
      }
      return false;
    }
    const body = await response.json() as { success?: unknown };
    if (body.success === true) return true;
    if (outStatus) outStatus.reason = 'ai_rate_gate_closed';
    return false;
  } catch {
    if (outStatus) outStatus.reason = 'ai_rate_gate_unavailable';
    return false;
  }
}
export async function processConciergeQuery(
  query: string,
  env: Env = {},
  context: QueryContext = {},
  allowAI = false,
  requestUrl?: string,
  clientKey?: string,
) {
  const started = Date.now(), budget = processingDeadlineMs(env), deadline = started + budget;
  let places: ConciergePlace[] = [];
  let blocked: PlaceIdentity[] = [];
  let publicationAvailable = true;
  let sourceNamespace = 'd1';
  if (parseAction(query)) return Response.json(buildResponse(query, [], 0, context, 'action'), { headers });
  const catalogStarted = Date.now();
  const now = Date.now();
  const useCachedCatalog = Boolean(
    env.DB &&
    conciergeCatalogCache &&
    conciergeCatalogCache.db === env.DB &&
    conciergeCatalogCache.expiresAt > now,
  );
  if (useCachedCatalog && conciergeCatalogCache) {
    places = conciergeCatalogCache.places;
    blocked = conciergeCatalogCache.blocked;
    sourceNamespace = conciergeCatalogCache.sourceNamespace;
  } else {
    // Fetch D1 and static ASSETS snapshot concurrently to cut cold-start catalog latency
    // while preserving fail-closed D1 publication visibility checks.
    const assetPromise: Promise<ConciergePlace[]> = (env.ASSETS && requestUrl)
      ? env.ASSETS.fetch(new URL('/data/places.json', requestUrl).toString())
        .then(async (assetRes) => {
          if (!assetRes.ok) return [];
          const json = await assetRes.json() as ConciergePlace[] | { places?: ConciergePlace[] };
          const assetPlaces = Array.isArray(json) ? json : json.places;
          return Array.isArray(assetPlaces) ? assetPlaces : [];
        })
        .catch(() => [])
      : Promise.resolve([]);

    const d1Promise = (async () => {
      if (!env.DB) return;
      try {
        places = await withinDeadline(loadPlacesFromD1(env.DB), budget >= 8000 ? 3000 : 1800);
        blocked = places.filter(isClosedPlace);
      } catch {
        // Heavy D1 join failed or timed out: verify publication visibility via the lightweight query
        // so we can safely fall back to ASSETS without resurrecting closed/chain venues.
        try {
          blocked = await withinDeadline(loadUnpublishedPlaces(env.DB as VisibilityDatabase), 2000);
        } catch {
          publicationAvailable = false;
        }
      }
    })();

    const [assetPlaces] = await Promise.all([assetPromise, d1Promise]);
    if (assetPlaces.length > 0) {
      blocked.push(...assetPlaces.filter(isClosedPlace));
      if (!places.length) {
        places = assetPlaces;
        sourceNamespace = 'published_dataset';
      } else {
        const byId = new Map(places.map((p) => [p.id, p]));
        const byOsm = new Map<string, ConciergePlace>();
        const byNameArea = new Map<string, ConciergePlace>();
        for (const p of places) {
          if (p.osmIdentity) byOsm.set(p.osmIdentity, p);
          const na = `${normalize(p.name)}::${normalize(p.area || '')}`;
          if (na) byNameArea.set(na, p);
        }
        for (const ap of assetPlaces) {
          const nameArea = `${normalize(ap.name)}::${normalize(ap.area || '')}`;
          const existing =
            byId.get(ap.id) ??
            (ap.osmIdentity ? byOsm.get(ap.osmIdentity) : undefined) ??
            (nameArea ? byNameArea.get(nameArea) : undefined);
          if (existing) {
            existing.vectorId = ap.id;
            existing.vectorSourcePlace = ap;
            enrichD1PlaceFromStatic(existing, ap as Record<string, any>);
            continue;
          }

          places.push(ap);
          byId.set(ap.id, ap);
          if (ap.osmIdentity) byOsm.set(ap.osmIdentity, ap);
          if (nameArea) byNameArea.set(nameArea, ap);
        }
      }
    }
    places = publicationAvailable ? filterPublishedPlaces(places, blocked) : [];
    if (env.DB && publicationAvailable && places.length > 0) {
      conciergeCatalogCache = {
        db: env.DB,
        expiresAt: now + CONCIERGE_CATALOG_CACHE_TTL_MS,
        places,
        blocked,
        sourceNamespace,
      };
    }
  }
  if (!places.length) {
    const result = buildResponse(query, [], 0, context, 'unavailable');
    result.status = 'unavailable';
    result.abstentionReason = 'catalog_unavailable';
    result.intro = context.language === 'sv' ? 'Motkartas katalog är inte tillgänglig just nu. Försök igen senare.' : 'The live Motkarta dataset is unavailable. Please try again later.';
    result.answer = result.intro;
    return Response.json(result, { headers, status: 503 });
  }
  const catalogMs = Date.now() - catalogStarted;
  const lexicalStarted = Date.now();
  let candidates = lexicalCandidates(query, places, context);
  const lexicalMs = Date.now() - lexicalStarted;
  let semanticMs = 0;
  let synthesisMs = 0;
  let hybrid = false;
  const fallbacks: string[] = [];
  const threshold = Number(env.CONCIERGE_MIN_SIMILARITY);
  const intent = parseIntent(query, context);
  const activeAnchor = resolveActiveGeoAnchor(intent, places);
  const canRetrieve = !intent.outsideStockholm && !intent.excludedBrandRequested && !intent.openNow && !(intent.near && !context.location);
  const hasStageRateGate = Boolean(clientKey !== undefined);
  let rateGateUnavailable = false;

  if (allowAI && canRetrieve && env.CONCIERGE_RETRIEVAL_MODE === 'hybrid') {
    if (env.AI && env.CONCIERGE_INDEX && env.CONCIERGE_MIN_SIMILARITY?.trim() && Number.isFinite(threshold) && threshold >= 0 && threshold <= 1) {
      const gateStatus: { reason?: string } = {};
      const permitted = hasStageRateGate
        ? await requestAiPermit(env, clientKey!, 1, gateStatus, deadline - Date.now())
        : true;
      if (!permitted) {
        const reason = gateStatus.reason ?? 'ai_rate_gate_closed';
        if (reason === 'ai_rate_gate_unavailable') rateGateUnavailable = true;
        fallbacks.push(reason);
      } else {
        const semanticStarted = Date.now();
        try {
          const semantic = await semanticCandidates(query, places, context, env.AI, env.CONCIERGE_INDEX, threshold, deadline);
          if (semantic.length) {
            candidates = filterCandidatesByAnchorRadius(
              fuseCandidates(candidates, semantic, {
                isDistrictQuery: Boolean(intent.area),
                geoExtreme: intent.geoExtreme,
                hasGeoAnchor: Boolean(activeAnchor),
              }),
              intent,
              activeAnchor,
            );
            hybrid = true;
          } else {
            fallbacks.push('no_current_semantic_matches');
          }
        } catch {
          fallbacks.push('semantic_unavailable');
        }
        semanticMs = Date.now() - semanticStarted;
      }
    } else fallbacks.push('semantic_not_configured');
  }
  let result = buildResponse(query, candidates, places.length, context, sourceNamespace);
  // External web lookup is explicit opt-in only (allowWebSearch: true) and never runs on safety abstentions.
  if (context.allowWebSearch === true && canRetrieve && !result.cards.length && result.webSearch && deadline - Date.now() > 150) {
    const safeExternalQuery = sanitizeExternalSearchQuery(query);
    if (safeExternalQuery) {
      try {
        const externalResults = await fetchExternalWebResults(safeExternalQuery, env, deadline);
        if (externalResults.length) {
          result.webSearch.externalResults = externalResults;
        }
      } catch {
        fallbacks.push('external_search_failed');
      }
    }
  }
  if (hybrid) { result.modelVersion = VERSIONS.hybrid; result.retrievalMode = 'hybrid'; }
  if (allowAI && env.CONCIERGE_SYNTHESIS_MODE === 'constrained' && result.cards.length > 0 && result.cards.length <= 5) {
    if (env.AI && deadline - Date.now() > 100) {
      const gateStatus: { reason?: string } = {};
      const permitted = rateGateUnavailable
        ? (gateStatus.reason = 'ai_rate_gate_unavailable', false)
        : (hasStageRateGate ? await requestAiPermit(env, clientKey!, 1, gateStatus, deadline - Date.now()) : true);
      if (!permitted) {
        const reason = gateStatus.reason ?? 'ai_rate_gate_closed';
        if (!fallbacks.includes(reason)) fallbacks.push(reason);
      } else {
        const synthesisStarted = Date.now();
        try {
          result = await synthesize(result, env.AI, intent.language, deadline, context, env.CONCIERGE_SYNTHESIS_MODEL);
        } catch {
          fallbacks.push('synthesis_rejected_or_unavailable');
        }
        synthesisMs = Date.now() - synthesisStarted;
      }
    } else fallbacks.push('synthesis_not_available');
  }
  result.diagnostics.fallbackReasons = [...new Set([...result.diagnostics.fallbackReasons, ...fallbacks])];
  result.diagnostics.timingsMs = {
    catalog: catalogMs,
    lexical: lexicalMs,
    ...(semanticMs > 0 ? { semantic: semanticMs } : {}),
    ...(synthesisMs > 0 ? { synthesis: synthesisMs } : {}),
    total: Date.now() - started,
  };
  return Response.json(result, { headers });
}
export async function onRequestPost({ request, env }: EventContext) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: 'origin_not_allowed' }, { headers, status: 403 });
  let input;
  try { input = validateRequest(await withinDeadline(readBody(request), 1000)); }
  catch { return Response.json({ error: 'invalid_request', answer: 'Send a query (1–1000 characters) and optional language/location. Venue data is not accepted.' }, { headers, status: 400 }); }

  const clientKey = request.headers.get('cf-connecting-ip') ?? 'unknown';
  return processConciergeQuery(input.query, env, input.context, true, request.url, clientKey);
}
export async function onRequestGet({ request, env }: EventContext) {
  const url = new URL(request.url);
  try { const input = validateRequest({ query: url.searchParams.get('q') ?? url.searchParams.get('query') ?? '' }); return processConciergeQuery(input.query, env, input.context, false, request.url); }
  catch { return Response.json({ error: 'invalid_query' }, { headers, status: 400 }); }
}
