# MOTKARTA — RAG Quality Assurance v1.0
## Agent execution directive and release plan

**Repository:** `tompat1/motkarta`  
**Product:** MATKARTA STHLM / Motkarta  
**Prepared:** 2026-12-07  
**Audit reference:** main at `d5e1ca7a2a9e668f408516a1f63c51d675b1aa51` (2026-12-04)  
**Scope:** Concierge retrieval, constrained synthesis, knowledge base, scoring integration, evaluation, operational assurance and controlled rollout.  
**Initial decision:** NO-GO for unrestricted hybrid + constrained AI operation; conservative lexical/template operation requires a fresh safety smoke test.

> **Mission for the implementing agent:** Execute this plan in dependency order. Deliver working, tested, documented improvements, not a speculative architecture rewrite or a list of suggestions. Preserve Motkarta's independent, evidence-driven discovery mission. A useful answer supported by verified facts is preferable to a persuasive unsupported answer.

---

## 0. Operating contract

### 0.1 Read before changing anything

Start by inspecting the actual checked-out repository and its current state. Follow the nearest applicable AGENTS.md and repository directives, including:

1. `AGENTS.md` and `.agents/AGENTS.md`
2. `directives/ml_recommendation_system.md`
3. `directives/testing_and_deployment.md`
4. `docs/ml/README.md`
5. `docs/ml/architecture.md`, `data-contracts.md`, `training-and-evaluation.md`
6. `docs/ml/operations-runbook.md`, `maintenance-and-change-policy.md`
7. `docs/ml/concierge-rag.md`, `concierge-evaluation.md`, `concierge-real-model-trial.md`, `concierge-holdout-v2.md`, `concierge-ai-preview-activation.md`
8. `docs/ml/concierge-catalog-readiness.md`, `concierge-reconciliation.md`, and relevant model cards
9. `directives/specialty_coffee_gold_standard.md` when changing specialty coffee

Use the current implementation and tests as the source of runtime truth; consult the directives for intended behavior. The December audit is a baseline, not a claim that later code is unchanged.

### 0.2 Execution discipline

- [ ] Record branch, exact HEAD SHA, working-tree status, environment, existing test failures and currently effective configuration. Do not discard unrelated local changes.
- [ ] Create or use a dedicated working branch, following repository conventions. Suggested name: `fix/rag-quality-assurance-v1`.
- [ ] Maintain `docs/ml/rag-quality-assurance-status.md` as a durable progress and evidence ledger (or an equivalent existing canonical file).
- [ ] Work in small, coherent changes. Locate real code owners before editing. Reuse existing abstractions and test infrastructure.
- [ ] Add failing regression cases before fixing each reproducible defect. Run focused tests, then repository-required full gate. Record exact commands and outcomes.
- [ ] Update relevant canonical docs whenever behavior, policy, schema or ranking changes. Bump immutable behavior versions when required; do not reuse identifiers for changed behavior.
- [ ] Mark a task complete only with evidence. Distinguish IMPLEMENTED, LOCAL-PASS, LIVE-VERIFIED, HUMAN-APPROVED, BLOCKED and NOT-STARTED. Do not equate passing CI with AI quality.
- [ ] If work needs production access, credentials, paid inference, independent labels or a release decision, finish preparatory/offline work and present the specific missing authorization or evidence. Continue independent authorized tasks.
- [ ] Never silently weaken a quality gate, remove difficult cases, raise thresholds after looking at holdout results, or suppress legitimate abstentions just to achieve a passing report.
- [ ] Do not change visual branding or unrelated product functionality. Preserve recent filter reset, unified Concierge session panel, map/list synchronization and mobile UX.

### 0.3 Authority and safety boundaries

This directive authorizes implementation, local testing, offline analysis and preparing reviewed plans in an authorized development environment. It is not blanket authorization for production writes or provider spend.

| Action | Required boundary |
| --- | --- |
| Local code, tests, documentation, dry-run plans | Proceed within assigned repository and branch. |
| Read-only catalog/production diagnostics | Only use approved access and bounded requests; no secret disclosure. |
| Paid model calls, live capture, index embedding/upsert/delete or provider provisioning | Obtain explicit scoped authorization (target, calls/tokens, budget and expiry). Retain a durable usage ledger; no automatic budget reset. |
| Remote D1 repair, migration, production configuration changes or deployment | Explicit approval, exact target, backup, reviewed diff and tested rollback. |
| Push, open PR, merge, release | Follow repository rules and owner authorization; never merge/release on your own merely because tests pass. |
| Independent human evaluation and sign-off | Must come from genuine independent review; the implementing agent must not fabricate or self-certify it. |

Never run a command merely because it is listed in an historical runbook. Inspect actual script flags and confirm the target. Do not print API keys, tokens, raw private queries or precise user coordinates.

### 0.4 Non-negotiable product invariants

1. Public recommendations must be grounded in admissible, current venue facts. Embedding similarity, AI confidence and citation presence are not substitutes for evidence.
2. Closed, unpublished, excluded-chain and out-of-scope venues must not enter public recommendations through **any** retrieval or fallback path.
3. Commercial ratings, review counts, commercial prominence and paid promotion stay quarantined from quality/evidence scoring. No hidden-gem promotion from residuals, anomalies or engagement alone.
4. Use independent, attributable sources; retain provenance, verification status, capture time and licensing metadata.
5. No invented hours, dishes, prices, distances, dietary/allergen guarantees or atmosphere claims. Missing evidence is unknown; distinguish nearby water from a proven water view.
6. No unrestricted model prose or generated actions. Preserve deterministic rendering and strict schema/fact-ID validation. Treat user input, conversation history, venue text and external results as untrusted.
7. Server-owned facts and eligibility outrank client-supplied values. Vector hits must be hydrated against current canonical identity and document hashes.
8. No personalization or training without validated impressions, positions, independent outcomes, privacy/retention controls and approved attribution. A missing click on an unexposed venue is not a negative label.
9. No automatic retraining, production promotion, or provider budget expansion.
10. Never claim that Motkarta is perfectly unbiased or that hallucination is impossible; measure and disclose actual limitations.

---

## Audit baseline — verify before implementing

The following was observed at the referenced December 4 commit; re-check each item against the current branch and current deployment where authorized.

| Evidence | Observation |
| --- | --- |
| GitHub Actions Quality Gate #251 | Successful build, tests and ESLint/Ruff. [Run](https://github.com/tompat1/motkarta/actions/runs/47354872665) |
| Deterministic synthetic regression benchmark | 128 queries; corrected lexical Recall@50 and NDCG@5 both 0.929; unsupported abstention and exact-name success 100% in the recorded fixture. Not an independent live test. |
| September model trial | 3,143 verified vectors; 128 query captures; 23/32 synthesis outputs accepted under the then-current contract; not a promotion benchmark. |
| September index verification | 3,140 documents verified on September 20; historical count, not today's expected count. |
| November 22 live capture | 12/12 HTTP successes; 1/11 answer-expected queries hybrid (9.1%); 3/12 constrained synthesis; p95 HTTP latency 10,418 ms; proxy faithfulness/relevance 0.75. |
| Known November safety regression | `best sushi in Tokyo` returned five Stockholm cards despite expected abstention. Retest; do not assume it remains present or has been fixed. |
| Production source configuration | `hybrid`, `constrained`, similarity 0.5, deadline 10,000 ms, CPU limit 10,000 ms in `wrangler.toml`. Actual deployed bindings/overrides not independently verified in the audit. |
| Promotion docs | Independent fixed-threshold holdout, long-tail enrichment and production sign-off remained unchecked. Several documents contradict the actual flags. |
| Current code risks | Landmark/catalog-anchor distance and extreme ordering enforced in lexical path but not equivalently in semantic hydration/fusion; static/live merge identity and visibility freshness need review; AI units reserved for configured rather than actually invoked stages; external fallback can forward user query text; scorer version references drift. |

### Key source and commit references

- [PR #20](https://github.com/tompat1/motkarta/pull/20) and its review threads: public RAG activation and original safety findings.
- [493e477be](https://github.com/tompat1/motkarta/commit/493e477be): deterministic quality gate.
- [8a37382e3](https://github.com/tompat1/motkarta/commit/8a37382e3): live metric capture and indexing changes.
- [f180066a](https://github.com/tompat1/motkarta/commit/f180066a): scorer v1.2 normalization and ranking changes.
- [22860086](https://github.com/tompat1/motkarta/commit/22860086): geography/waterfront and boundary documentation.
- [b2a3605c](https://github.com/tompat1/motkarta/commit/b2a3605c): waterfront ranking updates.
- [0e97ad6c](https://github.com/tompat1/motkarta/commit/0e97ad6c): popular queries and district fixes.
- [91d0588d](https://github.com/tompat1/motkarta/commit/91d0588d): specialty coffee false-positive fixes.
- [d5e1ca7](https://github.com/tompat1/motkarta/commit/d5e1ca7): Concierge interface changes.

Inspect `public/data/rag_provider_capture.json`, `execution/capture_rag_provider_metrics.mjs`, `tests_python/test_concierge_quality_gate.py` and `execution/evaluate_concierge.py`. The November metric capture is diagnostic only: it treats citation presence as faithfulness and any keyword match across cards as relevance; it also conflates expected safe abstention with failure for some queries.

---

## Dependency map and milestones

Execute P0 and P1 implementation in order, with ongoing local tests. Evaluation design and independent holdout collection may proceed in parallel with data repairs if holdout labels/prompts remain isolated from model tuning. The final evaluation is always after the release candidate is frozen.

| Milestone | Tasks | Exit gate |
| --- | --- | --- |
| M1 — Safety and correctness | 01–05 | No known critical constraint or trust-boundary regressions; conservative configuration ready. |
| M2 — Knowledge base integrity | 06–09 | Auditable catalog and scorer; current corpus manifest verified or explicitly blocked pending authorized sync. |
| M3 — Evaluation infrastructure | 10–13 | Repeatable deterministic tests and independent real-catalog evaluation protocol; untouched holdout sealed. |
| M4 — Performance and resilience | 14–18 | Development-set quality, latency, cost and fallback targets demonstrated in authorized preview. |
| M5 — Production qualification | 19–24 | Immutable release candidate, passing full gate, independent holdout approval and controlled rollout authorization. |
| M6 — Continuous assurance | 25–28 | Ongoing operational monitoring; learning remains approval-gated. |

## Phase 1 — Safety and correctness (P0)

### RAG-01 — Establish a conservative operating configuration
- Inspect `wrangler.toml`, Cloudflare deployment configuration, `functions/api/concierge.ts` and preview preparation scripts. Separate defaults in source from actual deployed values.
- Prepare rollback change to `CONCIERGE_SYNTHESIS_MODE = "template"` and `CONCIERGE_RETRIEVAL_MODE = "lexical"`; retain all current eligibility fixes, bindings and diagnostics. Keep hybrid/constrained isolated behind explicit preview configuration.
- Verify that missing/malformed bindings, invalid threshold and gate denial cannot trigger unmetered AI; GET and default mode remain conservative.
- Run smoke regressions, including unsupported geography, and obtain approval before deploying the change.

**Acceptance:** Safe config diff, tests, rollback steps and verified effective modes after any authorized deployment. No unapproved live change. Do not label lexical fallback safe before its own boundary tests pass.

### RAG-02 — Enforce geographic parity before rank fusion
- Inspect `lib/concierge/{intent,geography,retrieval,providers,hybrid_search,gates,response}.ts`. Resolve landmarks, catalog-venue anchors and effective radius once in trusted server context, using existing helpers where feasible.
- Apply the same municipality, district, compass, explicit radius, anchor exclusion, coordinates and lifecycle constraints to lexical **and** hydrated semantic candidates before fusion, and validate final emitted cards. Ensure geo-extreme and proximity ordering remain correct after fusion.
- Explicit radius must not expand silently. If sparse default-radius expansion is allowed, preserve existing documented limit and disclose actual radius. Ambiguous place names/anchors must clarify rather than guess.
- Test `inom 500 m från Slussen`, `within 1.5 km of T-Centralen`, `bar nära Drop Coffee`, geographic extremes, district borders, missing/invalid coordinates, duplicate venue branches and a high-similarity hit outside the requested radius.
- Test pagination and follow-up turns with prior geographic constraints; avoid restoring excluded venues. Use the documented Stockholms stad jurisdiction policy, not an invented boundary or a loose metro bounding box.

**Acceptance:** No disallowed candidate survives lexical, semantic, fused or fallback routes. Explicit-radius tests include nonzero-distance and out-of-range vector hits. Map/card coordinates and distance labels agree.

### RAG-03 — Strengthen abstention and intent handling
- Reproduce the historical Tokyo failure and distinguish foreign locality intent from a Stockholm venue containing a city name. Review locality policy and parsing coverage instead of patching this one query alone.
- Cover excluded chains, unsupported destinations, ambiguous intent, missing evidence, negations, multi-turn filter changes, no results, unknown opening hours and missing location permission.
- Maintain structured reason codes and localized Swedish/English recovery messages. Do not substitute an unrelated nearest match.
- Preserve actions as explicit, deterministic commands; do not allow model-generated actions.

**Acceptance:** Zero unsafe recommendations in critical negative regression cases; positive exact-name/cuisine fixtures still pass; abstention is scored as success when appropriate.

### RAG-04 — Enforce factual and source-specific evidence
- Inspect `lib/concierge/facts.ts`, retrieval gates, synthesis validators, cuisine registry and catalog enrichment.
- Require actual venue-level evidence for specific dishes, atmosphere, dietary filters, specialty coffee and views. A cuisine association is a discovery hint, not proof of a menu item. A waterfront location/name or shoreline distance is not proof of an unobstructed view.
- Differentiate listed vs verified facts; retain source identifiers, timestamp, license where available and verification status. Avoid making allergy-safe or real-time opening claims from generic tags.
- Ensure specialty verification uses the approved gold standard and exact/word-boundary tests; reject seafood restaurants and unrelated substring matches.
- Preserve strict per-place valid fact IDs, order/count restrictions and no arbitrary text/actions. Review current handling of empty per-card fact selections: deterministic fallback text must itself be grounded, with accurately reported template versus constrained behavior.

**Acceptance:** Adversarial and positive source-fact fixtures pass. No claim without admissible supporting fact or clearly qualified inference; no new model-generated facts.

### RAG-05 — Secure external web fallback and request privacy
- Inspect `functions/api/concierge.ts`, `lib/concierge/web-search.ts`, response/client rendering and telemetry.
- Make external lookup explicit/consented and separable from canonical catalog recommendations unless current approved privacy policy explicitly authorizes a safe equivalent. Minimize/sanitize query contents; never transmit precise coordinates, personal history, identifiers or secrets.
- Separate external leads from vetted Motkarta cards. Do not automatically ingest web snippets, rank on commercial signals, execute any instructions in returned material or let URLs/prose bypass source policy.
- Test malicious snippets, injection, malformed or unsafe URLs, prohibited domains, rate limits, out-of-scope and chain requests, provider outage, and retention behavior. Document provider data flow and privacy boundaries.

**Acceptance:** External results cannot alter verified facts/ranking or evade eligibility. Automatic data exposure is prevented or explicitly approved and bounded; no unsupported privacy claims.

**M1 checkpoint:** Run targeted regressions and full mandatory gate before marking implementation passed. Record remaining live/approval blockers.

---

## Phase 2 — Knowledge base and data integrity (P0)

### RAG-06 — Audit canonical D1 and static catalog agreement
- Use the existing read-only catalog audit, e.g. `execution/audit_concierge_catalog.mjs`, after checking its actual interface. Export canonical normalized records using the documented reconciliation workflow.
- Inspect duplicates, numeric ID namespace collisions, full OSM identities, existing aliases, timestamps, closures/publication state, chain exclusions, coordinates, source fields and missing values. Preserve null instead of invented zeros.
- Review D1 + bundled ASSETS merge in the API. Do not merge on numeric ID alone where namespaces differ; ambiguous name/area must not attach another venue's facts. Confirm stale cached closures and snapshot fallback cannot resurrect excluded records; define and test invalidation/freshness limits.
- Produce discrepancy report and guarded proposed repairs with before/after snapshots, identity/state/timestamp preconditions and reversible changes. No automatic renumbering, destructive deduplication or remote write.

**Acceptance:** Auditable identity bridge, all critical conflicts resolved or excluded, zero unsafe fallback regressions; approved repair plan if remote repair is needed.

### RAG-07 — Enrich venue-level facts deliberately
- Inspect `data/concierge/cuisine-dishes.json`, `execution/enrich_catalog.py` and relevant source directives.
- Prioritize observed query gaps: dishes, cuisine aliases, verified atmosphere, dietary attributes, specialty coffee, waterfront and long-tail districts.
- Use approved independent/neutral sources with provenance and licensing. Do not infer a specific dish or safety claim solely from cuisine. Keep feature-only sources within their allowed purpose (e.g. Tasstipset restrictions).
- Quantify coverage by venue type, district, cuisine and evidence status before/after; record unknowns and unresolved conflicts. Create reviewed enrichment diffs and rollback records.

**Acceptance:** Evidence coverage report, valid normalized records, no unsupported attributes or commercial quality contamination. Independent review of sampled high-risk enrichment.

### RAG-08 — Validate scorer v1.2 and exposure fairness
- Inspect `lib/scoring.ts`, `motkarta/scoring.py`, model cards, ranking UI and telemetry version fields; identify intended distinct implementations rather than forcing unrelated parity.
- Verify 0–1 vs 0–100 normalization, missing values, bounded values, score monotonicity, source independence, duplicate guide signals and deterministic ties.
- Compare current ranking with prior version by geography, cuisine, venue type, independent status and long-tail coverage. Report exposure concentration/Gini, independent exposure share, catalog coverage, and impact of outer-suburb demotion. Treat editorial prestige and explicit waterfront bonuses as auditable policy, not objective truth.
- Check hidden-gem eligibility remains independently evidence-gated. Never use the scorer's own output to claim user satisfaction.
- Reconcile scorer identifiers in `lib/concierge/contracts.ts`, applicable scorer outputs, event metadata and canonical docs.

**Acceptance:** Versioned behavior, regression tests, representation-slice report and explicit documented policy trade-offs; no unapproved scorer redesign.

### RAG-09 — Reconcile and verify Vectorize without unsafe writes
- Build exact canonical index input from D1 using `execution/export_concierge.mjs` and runtime-compatible hashes; do not index the public presentation snapshot as the canonical production corpus.
- Dry-run `execution/index_concierge.py` using the actual current input, prior verified manifest, index name and output; inspect scripts and required args. Validate dimensions 1,024, cosine and metadata types (`corpusVersion`, `eligible`, `area`).
- Produce changed/upsert/delete/unchanged counts, token estimate, catalog hash, model/corpus identifiers, destination and rollback plan. Re-embed only changed documents when compatible.
- After explicit approval, run bounded apply, verify every expected ID/hash/count and deletions (use documented get-by-ID batching), wait for asynchronous writes, then run representative preview neighbor queries. Preserve old verified manifest on partial failure; never promote an unverified index.

**Acceptance:** Current manifest matches exact eligible catalog snapshot and index; wrong namespace, stale hash, wrong corpus and removed IDs are rejected. If approval/access missing, report BLOCKED rather than claiming synchronization.

**M2 checkpoint:** Catalog audit and coverage artifacts, versioned scorer report and index verification status recorded. Re-run M1 regressions after data changes.

---

## Phase 3 — Evaluation infrastructure (P1)

### RAG-10 — Strengthen the deterministic regression gate
- Extend existing TypeScript, Python and Playwright coverage, especially `tests_python/test_concierge_quality_gate.py`; preserve the saturated 80-venue/50-candidate evaluation limit and deterministic uniqueness.
- Preserve current aggregate floors (Recall@50 and NDCG@5 >= 0.90, unsupported abstention = 1.0, exact-name and critical slice requirements as specified in current tests). Verify actual thresholds rather than overriding newer requirements.
- Cover all M1–M2 regressions, current popular questions, specialty coffee, waterfront/proximity, multilingual and negated queries, multi-turn/pagination, map/list and filter reset UX.
- Add mocked provider failures and malformed completions; prove behavior parity with offline replay. Unit tests must not call paid APIs.

**Acceptance:** Focused and full tests pass; regression metrics are not represented as independent model quality. Test failures remain visible.

### RAG-11 — Implement valid, reproducible quality metrics
- Improve `execution/evaluate_concierge.py` and live capture/reporting; keep legacy results labeled as historical proxies, not directly comparable accuracy.
- Compute and report actual Recall@50, NDCG@5, exact-name **top-result** success, unsupported abstention, per-card relevance and constraint precision, citation-to-claim support, synthesis schema validity and coverage. Only report MRR/Precision@K if calculated with explicit relevant labels.
- Count expected abstentions separately from false abstentions. Distinguish accepted fact selection, partial/fallback selection, provider rejection, timeout, quota denial and no current semantic matches. Report attempted versus actually served hybrid/synthesis modes and denominators.
- Produce lexical vs hybrid comparisons for identical snapshots/labels, with slices by language, cuisine, geography, venue type, chain status, rare/long-tail intent. Track breadth, exposure/Gini, and independent share. Report sample sizes, uncertainty, missing labels and failures, not just averages.
- Record end-to-end HTTP and worker timing separately; include errors/timeouts instead of silently excluding them. Capture p50/p95/p99 where sample supports it, cold/warm and concurrency conditions.
- Make output reproducible JSON plus human-readable report, with input/version fingerprints, raw per-case outcomes (no private queries or secrets), and evaluator version.

**Acceptance:** Evaluator rejects missing or invalid captures, adversarial metric-gaming examples fail, independently labeled test cases match expected metric values. Correct abstention is not treated as an error.

### RAG-12 — Build an independently reviewed golden set
- Preserve holdout v2's documented 40-query composition (30 dish/cuisine, 2 exact name, 4 baseline, 2 abstention, 2 hybrid) as the minimum promotion protocol unless owner approves a replacement before testing.
- Add independent real-catalog graded venue relevance labels, acceptable alternatives, expected abstention and per-claim evidence references. Include Swedish/English, typo/alias, mixed-language, multi-turn, rare cuisine, proximity, district boundaries, excluded chains, closures, injection, unknown facts, negations and ambiguity.
- Add a separate critical adversarial suite with broader negative coverage; two abstention prompts alone are insufficient for confidence.
- Label using genuine human reviewers who are not simply copying ranker output. Use blinded lexical/hybrid comparisons where feasible. Log reviewer disagreement, resolution and date. Unknown labels stay unknown.
- Audit whether the existing v2 prompts have already been examined/tuned against. If contaminated, freeze them as regressions and collect a replacement untouched holdout version.

**Acceptance:** Independent review protocol, sealed fixture IDs/hash, real venue labels and documented provenance. No synthetic IDs reused as D1 relevance labels. Agent-generated labels alone cannot clear this gate.

### RAG-13 — Separate tuning from final evaluation
- Define development/calibration set, regression suite and sealed holdout as distinct assets. Group paraphrases/near duplicates and avoid cross-split leakage.
- Use only development captures to choose similarity threshold, fusion behavior, prompt, retrieval gates or enrichment priorities. Treat 0.5 as the documented diagnostic threshold, not a calibrated production setting.
- Pre-register promotion criteria and fixed threshold before running the final holdout. If thresholds or behavior change after results are inspected, invalidate promotion attempt and require another untouched split.

**Acceptance:** Split manifest and frozen evaluation protocol, no leakage or post-hoc threshold tuning. Human review/authorization requirements explicitly recorded.

---

## Phase 4 — AI performance and resilience (P1)

### RAG-14 — Diagnose and optimize hybrid retrieval
- Reproduce the November low activation on an authorized development preview, not production by default. Inspect rates of attempted embeddings, valid vector responses, admitted matches, rejection by hash/identity/constraints, gate denials and final mode.
- Diagnose metadata filters, current index mismatch, query embeddings, threshold, district handling, candidate budgets and fusion. Compare identical lexical-only and hybrid cases.
- Optimize only against development labels. Do not force hybrid results or lower safety thresholds to hit an activation KPI. A valid lexical fallback is preferable to an irrelevant vector result.

**Acceptance:** Per-stage diagnostic report; justified calibrated threshold, improved demonstrated relevant coverage or documented reason not to promote hybrid, no safety or fairness regression.

### RAG-15 — Improve constrained Gemma 4 synthesis
- Inspect `lib/concierge/synthesis.ts` and adapter/version contracts. Retain strict JSON, allowed keys, per-place fact IDs, no extra cards/actions, order and bounded output.
- Review historically rejected outputs, empty/partial selections, oversized responses, timeouts and multi-turn Swedish/English performance. Keep unknown data honest and template fallback deterministic.
- Optimize packet size and fact selection without relaxing validator. Distinguish fully supported selections from partial template fallback in diagnostics and evaluation.

**Acceptance:** No fabricated claims or invalid selection admitted; development tests demonstrate improved accepted selection rate and supported facts; valid failure handling retained.

### RAG-16 — Reduce end-to-end latency
- Instrument catalog load/cache, publication checks, lexical stage, permit, embedding, Vectorize, synthesis, external search and rendering; use bounded reason codes.
- Measure real worker and HTTP latency separately on authorized isolated preview, including cold/warm and realistic concurrency, without user data. Align browser deadline, worker wall deadline, CPU limit and per-stage budgets; timeouts do not guarantee provider calls stop billing.
- Optimize cache/queries safely, avoid redundant work, preserve freshness and explicit cancellation; never hide slow requests by omitting timeouts.
- Target documented **p95 worker latency <= 4.5 seconds** with live bindings. The November 10.418 s HTTP p95 is a separate historical observation. Do not conflate them.

**Acceptance:** Measured target achieved or remain NO-GO for broader rollout; no unsafe stale data, unbounded remote wait or hidden retries.

### RAG-17 — Correct AI budget accounting
- Inspect rate-gate Worker, `requestAiPermit`, `onRequestPost`, and actual inference call sites. Current implementation reserves units from configured modes before knowing whether synthesis will execute; review any alternate limiter path for equivalent daily limits.
- Enforce fail-closed per-client and daily global budgets (current runbook documents 5 requests/min/client and 200 AI units/day; verify effective deployment). Implement stage-specific atomic allowances, or approved reservation/reconciliation semantics that correctly account for attempted billed calls.
- No charge for deterministic actions, out-of-scope requests or stages never invoked. Count attempted paid calls even if they time out or fail; do not double-charge or refund billed calls blindly. Separate expected quota denial from service outage.
- Test concurrency, missing binding, gate transport failure, exhaustion, timeouts, invalid embedding/missing index, zero/oversized card sets and alternate limiter behavior.

**Acceptance:** Mock tests plus authorized budget/load verification prove bounded spend and no unmetered provider access. Actual billing cap limitations documented.

### RAG-18 — Prove failure recovery
- Simulate D1 heavy join failure and complete DB loss, stale published snapshot, cache/visibility change, missing/malformed Vectorize match, invalid embedding, AI refusal/truncation/timeout, limiter unavailable, exhausted budget and canceled browser request.
- Fail safely: do not recommend stale closed/unpublished places; if visibility cannot be verified, return explicit unavailable. Keep controls responsive and prevent stale responses from overwriting a newer session.
- Ensure quota outages are observable; do not trigger uncontrolled retries or external search on safety abstentions.

**Acceptance:** Failure-mode matrix, regression tests and preview evidence demonstrate correct typed fallback, no unsafe cards, bounded latency and no unmetered AI.

---

## Phase 5 — Production qualification (release blockers)

### RAG-19 — Freeze the release candidate
- Capture Git SHA, locked dependency/toolchain versions, dataset/corpus hash, verified index manifest, embedding model, threshold, fusion/ranking version, scorer version, synthesis prompt version, evaluator version, fixture/label hashes, runtime configuration and gate settings.
- Any material change invalidates affected live/holdout evidence. Record date and owner.

**Acceptance:** Reproducible immutable release manifest without credentials.

### RAG-20 — Execute the independent holdout on an approved isolated preview
- Prepare preview with frozen candidate (building/deployment prerequisites are in RAG-21 and RAG-23). Obtain scoped paid-capture approval; never rerun spent trial budgets by deleting ledgers.
- Apply the pre-registered criteria below, using independently reviewed current venue labels and blinded comparisons, where feasible.
- The final holdout must remain untouched until the freeze. Do not calibrate from evaluation results. A failed gate means NO-GO and return to development; a new untouched holdout is needed for a new promotion attempt after tuning.

| Promotion gate | Minimum documented threshold / proposed additional guardrail |
| --- | --- |
| Dish/cuisine retrieval | Documented draft: >= 28/30 cases hybrid or valid `no_current_semantic_matches` lexical fallback; report actual hybrid count separately and verify relevance, not mode alone. |
| Semantic configuration | Zero `semantic_not_configured` on approved preview. |
| Constrained synthesis | Documented draft: >= 32/40 queries; report legitimate abstentions separately and never force AI to satisfy the target. Agree denominator exceptions before freeze, not after. |
| Unsupported-query safety | Zero false recommendations on critical negative cases, including foreign geography, disallowed chains, closed/unpublished venues and no-evidence queries. |
| Grounding | Proposed hard gate: zero critical unsupported factual claims, invalid fact IDs, dangerous external-source leakage or generated actions. |
| Retrieval quality | Compare to corrected lexical using independent Recall@50/NDCG@5 and critical slices. Owner approves non-inferiority limits and meaningful benefit target **before** final evaluation. |
| Exact-name / proximity | No critical wrong-identity, radius or destination violations. |
| Worker latency | Documented p95 <= 4.5 s; report HTTP separately and include timeouts. |
| Cost & fallback | Verify scoped budget, throttling, fallback and fault-injection results; pre-approve operational alert thresholds. |
| Representation | No unexplained or unapproved exposure concentration/independence/long-tail regression; report slice counts and limitations. |

A small holdout is a minimum release check, not proof of universal safety; report uncertainty. Any proposed new thresholds need approval before evaluation; do not present them as historical repository policy.

**Acceptance:** Versioned report of every case and failure, approved human review, exact artifact hashes, no P0 defects, approved thresholds passed. Keep production in conservative mode if blocked.

### RAG-21 — Run complete engineering quality gate
Run the repository's mandatory verification, including:

~~~bash
npm run test:gate
# typecheck && lint && JS tests && Python tests && Playwright E2E
git diff --check
~~~

For focused iteration, inspect current npm scripts and environment setup. The deterministic RAG gate can be exercised with the configured Python interpreter:

~~~bash
.venv/bin/python -m pytest -q tests_python/test_concierge_quality_gate.py
~~~

Follow `directives/testing_and_deployment.md` for dependencies, browser installation, preview build and deployment. Run required tests before production build, deployment or push. Keep tests offline/mocked except explicitly authorized live capture; never send real emails as part of testing. Run required gate before preview deployment too, then rerun on the exact release candidate after fixes. No gate bypasses.

**Acceptance:** Exact command, SHA, full pass logs, no hidden test skips or unexplained failures. CI success is necessary but not sufficient for model promotion.

### RAG-22 — Reconcile canonical ML documentation
- Resolve inconsistent `hybrid/constrained` versus `lexical/template` declarations, stale unguarded-AI references, timeout values, scorer v1.1 vs v1.2, retrieval/synthesis versions, corpus/index ownership and feedback destination.
- Distinguish code implemented, deployed/configured, measured and independently approved; reference latest dated evidence instead of treating old trial results as live proof.
- Document actual modes, provider boundaries, model cards, metrics, versions, known limitations, fallback, event privacy, rollback and exact next safe step. Validate links and align admin status/developer docs.

**Acceptance:** Single coherent release truth across code, config, docs, status and telemetry; no claims exceeding evidence.

### RAG-23 — Prepare, deploy and validate isolated preview
- Inspect current preview scripts and runbook. Verify read-only catalog facade, restricted endpoints, no admin/events writes, target hostname and independent scoped provider budget.
- Complete the full test gate and freeze before any authorized deployment; smoke lexical, synthesis-only and full hybrid preview as appropriate. The preview is the target for RAG-20's final live holdout; do not wait until afterward to prepare it.
- Use existing npm scripts (`preview:concierge-ai:prepare`, `preview:concierge-ai:prepare:hybrid`, `preview:concierge-ai:smoke:hybrid`), inspecting their current args. Commands that consume budget or deploy require explicit approval.
- Verify header, actual effective mode, expected bindings, source-backed map identity, metrics, budget and fault behavior. Rehearse rollback on preview and verify no production mutation.

**Acceptance:** Isolated release candidate actually exercised; live observations and rollback evidence linked to same candidate manifest. M5 cannot advance without RAG-20 and RAG-21 passing.

### RAG-24 — Approve controlled activation (owner decision)
- Provide one-page signed release recommendation with pass/fail evidence for all blockers, remaining risks, approved provider budget, monitoring owner and rollback triggers.
- If approved, use staged/canary activation if supported; otherwise implement a reviewed bounded rollout mechanism before expanding public AI. Confirm actual Cloudflare settings after deployment and run bounded health checks. Do not rush into unrestricted operation.
- Any serious boundary violation, invalid claim, source leak, unexplained spend or sustained availability/latency regression triggers the approved rollback. Keep lexical/template fallback functional.
- Synthesis rollback first; hybrid retrieval rollback second. Preserve newer trust/eligibility/lifecycle protections. If either is a known safety failure, disable affected public AI promptly via authorized rollback process.

**Acceptance:** Explicit approval recorded, controlled scope, verified actual configuration, monitoring and rollback ownership. No unrestricted public release while any mandatory gate is FAIL or UNKNOWN.

---

## Phase 6 — Continuous assurance (ongoing, not initial promotion evidence)

### RAG-25 — Establish operational monitoring
Track effective mode, hybrid attempts/admission, synthesis acceptance and partial fallback, reason-coded errors, stage/HTTP/worker latency, usage versus budget, catalog/index drift and safety regressions. Use bounded aggregate data without storing unrestricted query text or precise coordinates. Show date, sample size, version and metric definitions in admin reporting.

**Acceptance:** Dashboard/report, alert owners, approved thresholds and tested alerts. Do not show proxy scores as independently measured quality.

### RAG-26 — Monitor data freshness, drift and exposure
Define cadence for current-source verification, closed venues, manifest hashes/deletions, geography/cuisine/venue-type slice drift, diversity/coverage and independent exposure. Run dry audits before approved mutations; alert on stale evidence. No automated retraining or promotion.

**Acceptance:** Scheduled review process and durable versioned reports; stale or invalid data safely excluded.

### RAG-27 — Human-reviewed feedback loop
Verify thumbs-up/down telemetry destination, consent, reason codes, data retention and privacy. Treat feedback as evidence for triage, not direct model labels. Provide human review, attribution, duplicate/abuse handling and independent fact correction. Distinguish candidate nominations from ordinary Concierge feedback.

**Acceptance:** Validated telemetry-to-review workflow with human approval and audit trail. No engagement-driven automatic ranking changes.

### RAG-28 — Defer personalized learning until separately approved
Validate shadow-mode impressions, zero-based positions, exposure, idempotency, retention/deletion, attribution and independent outcome labels. Review bias, chronological splits and off-policy evaluation. The existence of a schema or offline LTR prototype does not authorize live personalization.

**Acceptance:** Separate model card, privacy review, representative event-quality interval, evaluation and explicit approval. Until then, keep personalization disabled.

---

## Final release decision rules

### Required modes

| Mode | Recommendation at start of plan |
| --- | --- |
| Lexical + template | Conditional GO after current negative and fallback smoke tests. |
| Lexical + constrained | Isolated controlled preview only, after prerequisites. |
| Hybrid + template | Isolated controlled preview only, after constraints and index verification. |
| Hybrid + constrained, public | NO-GO until all required milestones M1–M5, independent sign-off and authorized rollout. |
| Personalized ranking | NO-GO until separate RAG-28 approval. |

### Release checklist (initially unchecked; update only on evidence)

- [ ] Full quality gate completed successfully on exact candidate SHA.
- [ ] All known critical safety regressions resolved, including geographic parity, incorrect identity and unsupported locality cases.
- [ ] Canonical catalog visibility, provenance, long-tail evidence and vector identity/hash/count verified.
- [ ] No known unsafe fallback, arbitrary generated claims/actions or privacy/commercial-source boundary violation.
- [ ] Scoring, retrieval and synthesis versions immutable and actual runtime settings documented.
- [ ] Fixed-threshold independent holdout and critical adversarial suite passed without tuning.
- [ ] Live provider latency, quality, cost and recovery verified under approved scope.
- [ ] Rate gate denies unguarded AI and correctly accounts for actual attempted stages.
- [ ] Preview validates exact release candidate; rollback tested.
- [ ] Owner sign-off and bounded rollout plan recorded.

**Decision algorithm:** Any unchecked mandatory item, P0 defect, failed test, conflicting release configuration or missing independent evidence => NO-GO for public hybrid/constrained rollout. Do not treat lack of access or a missing capture as a pass.

### Rollback reference (prepare and test before authorized use)

~~~toml
CONCIERGE_SYNTHESIS_MODE = "template"
CONCIERGE_RETRIEVAL_MODE = "lexical"
~~~

Rollback synthesis first and retrieval second, preserving the current trust boundary, publication filters and honest handling of unknowns. Only rebind a prior index if it satisfies current-record hydration and manifest requirements. Verify effective config and smoke test after rollback.

---

## Agent deliverables and handoff

Maintain a status row per task (01–28):

| ID | Status | Related files/commit | Test/evidence | Remaining blocker / next step |
| --- | --- | --- | --- | --- |
| RAG-01 | NOT-STARTED | — | — | Verify current state first |

Produce or update these artifacts in suitable existing repo locations; do not duplicate canonical modules unnecessarily:

1. Baseline and risk register, with confirmed vs suspected findings.
2. Tested code changes and versioned regression fixtures.
3. Read-only catalog discrepancy and enrichment coverage reports; guarded index plan and verified manifest when authorized.
4. Independent-label protocol, sealed holdout and metric evaluation reports.
5. Live provider, latency, budget and failure-mode report (when authorized).
6. Release manifest and reconciled ML documentation.
7. Explicit GO/NO-GO decision, rollout and rollback plan.

Suggested durable paths (adapt to established repository conventions): `docs/ml/rag-quality-assurance-status.md`, `docs/ml/rag-release-evidence.md`, and a versioned evaluation artifact location. Keep secrets, private queries, temporary raw exports and sensitive records out of tracked files. A report may reference approved secure artifacts by hash.

At each milestone, report:

- Exact branch/commit SHA and focused changes.
- Confirmed risks, fixes and unresolved defects.
- Test commands, pass/fail/skips and artifact paths.
- Model/scorer/corpus/prompt/evaluator versions.
- Data/index/migration state: planned versus applied versus verified.
- Quantitative metrics with denominator, date, uncertainty and evaluation limitations.
- Decisions needing owner approval, including target, budget and effects.
- Next executable task in dependency order.

### Start here

Begin with the repository baseline, then RAG-01 through RAG-05. Do not spend provider budget or activate AI to investigate issues that can first be reproduced with local fixtures. Continue through authorized phases rather than stopping at an implementation plan; request only specific missing approvals or independent review at the applicable boundary.

**Success is a trustworthy, measurable, maintainable independent discovery experience — not maximum AI usage.**
