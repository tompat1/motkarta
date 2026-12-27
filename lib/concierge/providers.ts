import { scorePlace } from '../scoring.ts';
import { EMBEDDING_MODEL, EMBEDDING_DIMENSIONS, VERSIONS, type AiBinding, type VectorBinding, type VectorMatch, type ConciergePlace, type QueryContext, type RankedCandidate } from './contracts.ts';
import { documentHash, placeFacts, normalize } from './facts.ts';
import { coordinates, eligiblePlace } from './gates.ts';
import { parseIntent } from './intent.ts';
import {
  applyGeoCandidateAnnotations,
  exactNameIds,
  filterCandidatesByAnchorRadius,
  resolveActiveGeoAnchor,
  satisfiesConstraints,
} from './retrieval.ts';

export async function withinDeadline<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  // The operation has already started: a late failure must not become an unhandled rejection.
  operation.catch(() => {});
  if (timeoutMs <= 0) throw new Error('deadline');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([operation, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('deadline')), timeoutMs); })]); }
  finally { clearTimeout(timer); }
}
export function validateEmbedding(output: unknown): number[] {
  const data = (output as { data?: unknown })?.data;
  const vector = Array.isArray(data) ? data[0] : undefined;
  if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSIONS || !vector.every((n) => typeof n === 'number' && Number.isFinite(n)) || !vector.some((n) => n !== 0)) throw new Error('invalid_embedding');
  return vector;
}
export async function semanticCandidates(query: string, places: ConciergePlace[], context: QueryContext, ai: AiBinding, index: VectorBinding, threshold: number, deadline: number): Promise<RankedCandidate[]> {
  const intent = parseIntent(query, context);
  const embedding = validateEmbedding(await withinDeadline(ai.run(EMBEDDING_MODEL, { text: [query] }), Math.min(3000, deadline - Date.now())));
  const filter: Record<string, unknown> = { corpusVersion: VERSIONS.corpus, eligible: true };
  if (intent.area) filter.area = intent.area;
  // Full current constraints are always checked below, independently of indexed metadata.
  const result = await withinDeadline(index.query(embedding, { topK: 50, returnMetadata: 'all', returnValues: false, filter }), Math.min(1500, deadline - Date.now()));
  return hydrateSemanticMatches(query, places, context, result, threshold);
}

// Shared by live retrieval and offline replay of real provider captures.
export async function hydrateSemanticMatches(query: string, places: ConciergePlace[], context: QueryContext, result: { matches: VectorMatch[] }, threshold: number): Promise<RankedCandidate[]> {
  if (!Array.isArray(result.matches)) throw new Error('invalid_vector_result');
  const intent = parseIntent(query, context);
  if (intent.outsideStockholm || intent.excludedBrandRequested || intent.openNow || ((intent.near || context.radiusKm !== undefined) && !coordinates(context.location))) return [];
  const activeAnchor = resolveActiveGeoAnchor(intent, places);
  const catalog = new Map<string, ConciergePlace>();
  for (const place of places) {
    catalog.set(String(place.id), place);
    if (place.vectorId !== undefined && !catalog.has(String(place.vectorId))) {
      catalog.set(String(place.vectorId), place);
    }
  }
  const candidates: RankedCandidate[] = [];
  const namedIds = activeAnchor ? new Set<number>() : exactNameIds(query, places);
  const excludedNames = new Set((intent.excludedPlaceNames ?? []).map(normalize));
  const seen = new Set<number>();
  const matches = result.matches.slice(0, 50).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  for (const [rank, match] of matches.entries()) {
    const place = catalog.get(match.id);
    if (!place || (namedIds.size && !namedIds.has(place.id)) || seen.has(place.id) || !eligiblePlace(place) || typeof match.score !== 'number' || !Number.isFinite(match.score) || match.score < threshold || match.score > 1) continue;
    if (activeAnchor?.excludePlaceId === place.id) continue;
    if (intent.isPagination && excludedNames.has(normalize(place.name))) continue;
    if (match.metadata?.corpusVersion !== VERSIONS.corpus) continue;
    const facts = placeFacts(place);
    const liveHash = await documentHash(facts.document);
    let hashMatches = match.metadata.documentHash === liveHash;
    if (!hashMatches && place.vectorSourcePlace) {
      const staticHash = await documentHash(placeFacts(place.vectorSourcePlace).document);
      hashMatches = match.metadata.documentHash === staticHash;
    }
    if (!hashMatches) continue;
    seen.add(place.id);
    const candidate: RankedCandidate = { place: scorePlace(place), facts, exact: false, lexicalScore: 0, vectorRank: rank + 1, vectorScore: match.score, fusionScore: 0 };
    if (!satisfiesConstraints(candidate, intent, context)) continue;
    if (!applyGeoCandidateAnnotations(candidate, intent, activeAnchor)) continue;
    candidates.push(candidate);
  }
  return filterCandidatesByAnchorRadius(candidates, intent, activeAnchor);
}
