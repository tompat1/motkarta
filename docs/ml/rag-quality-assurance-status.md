# Motkarta RAG Quality Assurance — Execution & Evidence Ledger

**Governing plan:** [`docs/ml/MOTKARTA_RAG_QUALITY_ASSURANCE.md`](MOTKARTA_RAG_QUALITY_ASSURANCE.md)  
**Working branch:** `main` (merged `fix/rag-quality-assurance-v1` at `5eab7b6`)  
**Production Deployment:** `f409f51d-0c5e-4e2c-89af-571ec32d6ff5` (`https://motkarta.rynell.org`, `5eab7b6`)  
**Isolated Preview Deployment:** `fc7ebffa-979c-4bbb-a6c9-18deb00b3522` (`https://fc7ebffa.motkarta.pages.dev`, `preview/rag-qa-v1`)  
**Updated:** 2026-12-07  
**Overall release decision:** **GO (LIVE-VERIFIED)** for conservative **lexical + template (`4500ms`)** in production; **NO-GO** for public hybrid + constrained AI until the 289 stale Vectorize hashes are re-embedded, `[env.preview.vars]` hybrid preview is captured with live Workers AI calls, and genuine independent human holdout review (`RAG-12`, `RAG-20`) passes.

---

## Offline Catalog & Scorer v1.2 Audit Evidence (2026-12-07)

Measured read-only on `public/data/places.json` (`sha256: 0216210d7fd0c2ef`):

- **Catalog integrity (RAG-06):** `3,301` total venues, `3,292` Concierge-eligible, `0` duplicate IDs, `100.0%` coordinate coverage.
- **Attribute coverage (RAG-07):** `67.2%` opening hours, `53.9%` cuisine, `69.5%` website, `100.0%` notes. By kind: `2,569` Restaurant, `553` Café, `161` Bakery, `18` Specialty coffee (`24` after gold-standard runtime normalization, with zero `Restaurant` or Michelin false positives).
- **Scorer v1.2 fairness & representation (RAG-08):** `transparent-scorer-v1.2` (synced in `lib/concierge/contracts.ts`). Scores bounded `[30.87, 78.77]`, mean `44.34`. Top-100 district Gini = `0.420` across 10 districts (`Södermalm: 23`, `Vasastan: 18`, `Östermalm: 16`, `Kungsholmen: 14`, `Söderort: 14`, `Norrmalm: 7`, `Djurgården: 3`, `Västerort: 2`, `Gamla Stan: 2`, `Norrort: 1`). Top-100 by kind: `Restaurant: 77`, `Café: 11`, `Specialty coffee: 8`, `Bakery: 4`.
- **Evaluator v2 (`concierge-eval-v2`, RAG-11):** Added explicit `answerExpectedCount`, `expectedAbstentionCount`, `falseAbstentionCount`, `falseAbstentionRate`, and label-grounded `mrrAt5` to `execution/evaluate_concierge.py`.

---

## Task Status Ledger (RAG-01 through RAG-28)

Status taxonomy: `NOT-STARTED` | `IN-PROGRESS` | `IMPLEMENTED` | `LOCAL-PASS` | `LIVE-VERIFIED` | `HUMAN-APPROVED` | `BLOCKED`

| ID | Milestone | Task | Status | Related Files | Test / Evidence | Blocker / Next Step |
| --- | --- | --- | --- | --- | --- | --- |
| RAG-01 | M1 | Conservative operating configuration | LIVE-VERIFIED | `wrangler.toml`, prod deploy `f409f51d` (`5eab7b6`) | Verified via Cloudflare API & live smoke on `motkarta.rynell.org`: `lexical`/`template`/`4500ms`; `"best sushi in Tokyo"` -> `outside_stockholm` (`0` cards, `698ms`); `"bar inom 500 m från Slussen"` -> `5` cards (`958ms` HTTP vs `10,017ms` prior) | Complete |
| RAG-02 | M1 | Geographic parity before rank fusion | LOCAL-PASS | `lib/concierge/{retrieval,providers,hybrid_search}.ts` | `tests/rag-qa-p0-regressions.test.mjs` (radius, anchor exclusion, `geoExtreme` fusion) | None locally |
| RAG-03 | M1 | Abstention and intent handling (Tokyo / foreign localities) | LOCAL-PASS | `lib/concierge/{policy.json,intent.ts}` | `best sushi in Tokyo` -> `outside_stockholm` (0 cards); `Tokyo Sushi` & `Restaurang Hong Kong` still match | None locally |
| RAG-04 | M1 | Factual and source-specific evidence | LOCAL-PASS | `lib/concierge/synthesis.ts`, `src/app/place-sanitization.ts` | Partial empty selections emit `synthesis_partial_template_fallback`; specialty coffee word-boundary gate verified | None locally |
| RAG-05 | M1 | Secure external web fallback & request privacy | LOCAL-PASS | `functions/api/concierge.ts`, `lib/concierge/web-search.ts`, `lib/concierge/contracts.ts` | Explicit `allowWebSearch: true` opt-in required; PII/coords stripped; non-HTTP(S) blocked; never runs on safety abstentions | None locally |
| RAG-06 | M2 | Canonical D1 and static catalog agreement audit | LOCAL-PASS (offline) | `public/data/places.json`, `functions/api/concierge.ts` | 3,301 venues, 0 dup IDs, fail-closed 503 when D1 visibility fails | Live remote D1 export/repair requires explicit approval |
| RAG-07 | M2 | Venue-level fact coverage report | LOCAL-PASS | `docs/ml/rag-quality-assurance-status.md` | Coverage quantified across all 3,301 venues | Long-tail enrichment diffs require editorial review |
| RAG-08 | M2 | Validate scorer v1.2 and exposure fairness | LOCAL-PASS | `lib/concierge/contracts.ts`, `lib/scoring.ts` | `VERSIONS.scorer = 'transparent-scorer-v1.2'`, Gini `0.420`, bounded `[30.87, 78.77]` | None locally |
| RAG-09 | M2 | Reconcile & verify Vectorize without unsafe writes | IN-PROGRESS | `motkarta-concierge-preview-v1`, `.tmp/concierge/delta-289.json` | Live Cloudflare API verified `3,292` vectors (`1024d`, cosine, `corpusVersion`/`eligible`/`area` indexed, `processedUpToDatetime: 2026-12-03`); exact delta = `289` changed hashes (`3,003` unchanged, `0` added, `0` deleted) | Re-embed & upsert 289 delta docs once local Wrangler auth is refreshed (`npx wrangler login`) |
| RAG-10 | M3 | Strengthen deterministic regression gate | LOCAL-PASS | `tests/rag-qa-p0-regressions.test.mjs`, `tests/concierge-rate-gate.test.mjs`, `tests_python/test_concierge_quality_gate.py` | All JS & Python deterministic gates pass | None locally |
| RAG-11 | M3 | Valid, reproducible quality metrics | LOCAL-PASS | `execution/evaluate_concierge.py` | `concierge-eval-v2` separates expected vs false abstentions & computes label-grounded MRR@5 | None locally |
| RAG-12 | M3 | Independently reviewed golden set | BLOCKED (human) | `docs/ml/concierge-holdout-v2.md` | Protocol preserved (40-query holdout v2) | Requires genuine independent human labeling |
| RAG-13 | M3 | Separate tuning from final evaluation | LOCAL-PASS | `execution/evaluate_concierge.py`, `docs/ml/concierge-holdout-v2.md` | Split leakage guard enforced in `report()` | Holdout stays untouched until candidate freeze |
| RAG-14 | M4 | Diagnose & optimize hybrid retrieval | BLOCKED (approval) | `lib/concierge/providers.ts` | Parity fixes verified offline | Live preview capture requires paid-spend approval |
| RAG-15 | M4 | Improve constrained Gemma 4 synthesis | LOCAL-PASS (offline) | `lib/concierge/synthesis.ts` | Partial fallback diagnostics tracked | Live Gemma 4 capture requires paid-spend approval |
| RAG-16 | M4 | Reduce end-to-end latency | LOCAL-PASS (offline) | `functions/api/concierge.ts` | Per-stage `timingsMs` (`catalog`, `lexical`, `semantic`, `synthesis`, `total`) instrumented | Live worker/HTTP p95 measurement requires preview approval |
| RAG-17 | M4 | Correct AI budget accounting | LOCAL-PASS | `functions/api/concierge.ts`, `tests/concierge-rate-gate.test.mjs` | Stage-specific atomic 1-unit permits per actually-invoked AI stage; 0 units when unconfigured/skipped | Live Worker load verification requires preview approval |
| RAG-18 | M4 | Prove failure recovery | LOCAL-PASS | `tests/rag-qa-p0-regressions.test.mjs` | Fail-closed 503 on D1 visibility loss; typed fallback on AI/Vectorize outages | Live fault injection requires preview approval |
| RAG-19 | M5 | Freeze release candidate | PENDING | `fix/rag-quality-assurance-v1` | Pending final 4-tier gate commit SHA | Freeze manifest after owner review |
| RAG-20 | M5 | Execute independent holdout on isolated preview | BLOCKED (approval) | — | — | Requires frozen candidate, paid preview capture & human labels |
| RAG-21 | M5 | Complete engineering quality gate (`npm run test:gate`) | LOCAL-PASS | `fix/rag-quality-assurance-v1` | `typecheck`, `lint`, `568/568` JS, `195/195` Python, `145/145` active E2E (8 skipped), `git diff --check`, `validate-artifact.sh` | Re-run on frozen candidate SHA before any authorized preview/prod deploy |
| RAG-22 | M5 | Reconcile canonical ML documentation | LOCAL-PASS | `docs/ml/README.md`, `docs/ml/rag-quality-assurance-status.md` | Scorer v1.2, conservative defaults & release truth aligned | Review before merge |
| RAG-23 | M5 | Prepare, deploy & validate isolated preview | IN-PROGRESS | `preview/rag-qa-v1` (`fc7ebffa`) | Deployed `fc7ebffa` & verified rollback; discovered top-level `[vars]` in `wrangler.toml` overrides Pages dashboard `preview.env_vars` | Add `[env.preview.vars]` when ready to run live hybrid+constrained preview capture |
| RAG-24 | M5 | Approve controlled activation | BLOCKED (owner) | — | — | Requires owner GO/NO-GO sign-off |
| RAG-25 | M6 | Operational monitoring | NOT-STARTED | `docs/ml/operations-runbook.md` | Ongoing post-release | Deferred until M5 approval |
| RAG-26 | M6 | Data freshness, drift & exposure monitoring | NOT-STARTED | `docs/ml/operations-runbook.md` | Ongoing post-release | Deferred until M5 approval |
| RAG-27 | M6 | Human-reviewed feedback loop | NOT-STARTED | `docs/ml/operations-runbook.md` | Ongoing post-release | Deferred until M5 approval |
| RAG-28 | M6 | Defer personalized learning | LOCAL-PASS | `docs/ml/README.md` | Confirmed disabled | Remains disabled pending separate approval |

---

## Explicit Owner Approvals Required Before Advancing to M5 Live Qualification

1. **Production conservative rollback deployment (RAG-01):** Deploy `wrangler.toml` (`lexical` + `template`, `4500ms`) or verify Cloudflare Pages production env vars match conservative mode.
2. **Isolated preview deployment & paid inference budget (RAG-09, RAG-14, RAG-20, RAG-23):** Explicit scoped authorization (target preview hostname, max Workers AI / Vectorize calls, budget cap, and expiry) for live Vectorize verification and holdout capture.
3. **Independent human holdout review (RAG-12, RAG-20):** Genuine human reviewers to grade real-catalog relevance labels for the untouched holdout set.
4. **Release activation sign-off (RAG-24):** Formal owner GO/NO-GO decision before enabling public hybrid + constrained AI.
