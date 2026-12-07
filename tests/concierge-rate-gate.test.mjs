import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { nextDailyBudget, parseAiGateRequest } from '../lib/concierge/rate-gate.ts';
import { onRequestPost, requestAiPermit } from '../functions/api/concierge.ts';

test('AI gate request accepts only bounded client keys and one or two units', () => {
  assert.deepEqual(parseAiGateRequest({ key: '203.0.113.1', units: 2 }), { key: '203.0.113.1', units: 2 });
  for (const input of [{ key: '', units: 1 }, { key: 'x', units: 0 }, { key: 'x', units: 3 }, { key: 'x', units: 1.5 }]) {
    assert.throws(() => parseAiGateRequest(input), /invalid_gate_request/);
  }
});

test('daily AI budget resets by UTC day and never overspends', () => {
  assert.deepEqual(nextDailyBudget('2026-09-09', 198, '2026-09-09', 2, 200), { allowed: true, day: '2026-09-09', used: 200, remaining: 0 });
  assert.deepEqual(nextDailyBudget('2026-09-09', 200, '2026-09-09', 1, 200), { allowed: false, day: '2026-09-09', used: 200, remaining: 0 });
  assert.deepEqual(nextDailyBudget('2026-09-08', 200, '2026-09-09', 1, 200), { allowed: true, day: '2026-09-09', used: 1, remaining: 199 });
});

test('Pages service-binding gate fails closed and reports requested units', async () => {
  let body;
  const allowed = await requestAiPermit({ CONCIERGE_RATE_GATE: { fetch: async (request) => {
    body = await request.json();
    return Response.json({ success: true });
  } } }, 'test-client', 2);
  assert.equal(allowed, true);
  assert.deepEqual(body, { key: 'test-client', units: 2 });
  assert.equal(await requestAiPermit({ CONCIERGE_RATE_GATE: { fetch: async () => new Response(null, { status: 429 }) } }, 'x', 1), false);
  assert.equal(await requestAiPermit({ CONCIERGE_RATE_GATE: { fetch: async () => { throw new Error('down'); } } }, 'x', 1), false);
  assert.equal(await requestAiPermit({}, 'x', 1), false);
});

test('endpoint requests stage-specific atomic permits for hybrid and synthesis and falls back when denied', async () => {
  const requestedUnits = [];
  const env = {
    DB: { prepare: (sql) => ({ bind() { return this; }, all: async () => ({ results: sql.includes('FROM establishments') ? [{ id: 1, name: 'Magari', type: 'Restaurant', district: 'Södermalm', description: '', chain_status: 'independent' }] : sql.includes('FROM establishment_tags') ? [{ establishment_id: 1, tag: 'pizza' }] : [] }) }) },
    AI: { run: async () => ({ data: [new Array(1024).fill(0.1)] }) },
    CONCIERGE_INDEX: { query: async () => ({ matches: [] }) },
    CONCIERGE_MIN_SIMILARITY: '0.5',
    CONCIERGE_RETRIEVAL_MODE: 'hybrid',
    CONCIERGE_SYNTHESIS_MODE: 'constrained',
    CONCIERGE_RATE_GATE: { fetch: async (request) => { requestedUnits.push((await request.json()).units); return new Response(null, { status: 429 }); } },
  };
  const request = new Request('https://example.test/api/concierge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'pizza' }) });
  const response = await onRequestPost({ request, env });
  const result = await response.json();
  assert.deepEqual(requestedUnits, [1, 1]);
  assert.equal(result.retrievalMode, 'lexical');
  assert.equal(result.synthesisMode, 'template');
  assert.ok(result.diagnostics.fallbackReasons.includes('ai_rate_gate_closed'));
});

test('endpoint distinguishes gate outage from quota denial, short-circuits redundant outage calls, and skips unconfigured stages', async () => {
  let outageCalls = 0;
  const env = {
    DB: { prepare: (sql) => ({ bind() { return this; }, all: async () => ({ results: sql.includes('FROM establishments') ? [{ id: 1, name: 'Magari', type: 'Restaurant', district: 'Södermalm', description: '', chain_status: 'independent' }] : sql.includes('FROM establishment_tags') ? [{ establishment_id: 1, tag: 'pizza' }] : [] }) }) },
    AI: { run: async () => ({ data: [new Array(1024).fill(0.1)] }) },
    CONCIERGE_INDEX: { query: async () => ({ matches: [] }) },
    CONCIERGE_MIN_SIMILARITY: '0.5',
    CONCIERGE_RETRIEVAL_MODE: 'hybrid',
    CONCIERGE_SYNTHESIS_MODE: 'constrained',
    CONCIERGE_RATE_GATE: { fetch: async () => { outageCalls++; return new Response(null, { status: 503 }); } },
  };
  const request = new Request('https://example.test/api/concierge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'pizza' }) });
  const response = await onRequestPost({ request, env });
  const result = await response.json();
  assert.equal(outageCalls, 1, 'should short-circuit synthesis gate RPC after semantic gate outage');
  assert.equal(result.retrievalMode, 'lexical');
  assert.ok(result.diagnostics.fallbackReasons.includes('ai_rate_gate_unavailable'));
  assert.equal(result.diagnostics.fallbackReasons.includes('ai_rate_gate_closed'), false);

  // When AI/index bindings are missing, never consume rate-gate units
  let unconfiguredCalls = 0;
  const unconfiguredRes = await onRequestPost({
    request: new Request('https://example.test/api/concierge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'pizza' }) }),
    env: {
      DB: env.DB,
      CONCIERGE_RETRIEVAL_MODE: 'hybrid',
      CONCIERGE_SYNTHESIS_MODE: 'constrained',
      CONCIERGE_RATE_GATE: { fetch: async () => { unconfiguredCalls++; return Response.json({ success: true }); } },
    },
  });
  assert.equal(unconfiguredRes.status, 200);
  assert.equal(unconfiguredCalls, 0);
});

test('action and unretrievable requests do not charge the rate gate', async () => {
  let gateCalls = 0;
  const env = {
    DB: { prepare: (sql) => ({ bind() { return this; }, all: async () => ({ results: sql.includes('FROM establishments') ? [{ id: 1, name: 'Magari', type: 'Restaurant', district: 'Södermalm', description: '', chain_status: 'independent' }] : sql.includes('FROM establishment_tags') ? [{ establishment_id: 1, tag: 'pizza' }] : [] }) }) },
    CONCIERGE_RETRIEVAL_MODE: 'hybrid',
    CONCIERGE_SYNTHESIS_MODE: 'constrained',
    CONCIERGE_RATE_GATE: { fetch: async () => { gateCalls++; return Response.json({ success: true }); } },
  };
  // Action query
  const actionReq = new Request('https://example.test/api/concierge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'Lägg till foto för Magari' }) });
  const actionRes = await onRequestPost({ request: actionReq, env });
  assert.equal(actionRes.status, 200);
  assert.equal(gateCalls, 0);

  // Out of Stockholm query
  const outReq = new Request('https://example.test/api/concierge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'restaurang i Göteborg' }) });
  const outRes = await onRequestPost({ request: outReq, env });
  assert.equal(outRes.status, 200);
  assert.equal(gateCalls, 0);
});

test('rate-gate worker cannot receive public workers.dev traffic', async () => {
  const config = await readFile(new URL('../wrangler.concierge-rate-gate.toml', import.meta.url), 'utf8');
  assert.match(config, /workers_dev = false/);
  assert.match(config, /new_sqlite_classes = \["ConciergeDailyBudget"\]/);
  assert.match(config, /limit = 5, period = 60/);
});
