# ML and ranking architecture

The [read-only concierge preview](concierge-preview.md) wraps the existing Pages
handler with a SELECT-only D1 facade and hard-disabled AI. It is a separate
deployment artifact, not a new ranking authority or production configuration.

Concierge catalog update (2026-09-06): the
[reconciliation record](concierge-reconciliation.md) describes the applied data
repairs and local identity bridge. D1 remains the server authority; public IDs
remain stable for map/saved/media state. Explicit OSM identities and existing
duplicate mappings connect the namespaces without database entity merges.

## Purpose

This document separates Motkarta's scoring and ML subsystems. Several modules
produce fields named `discovery`, `score` or `hidden_gem`; they have different
data sources and permissions and must not be treated as interchangeable.

## Component inventory

### 1. OSM pipeline discovery score

- Owner: `motkarta/pipeline.py`
- Function: `discovery_score(row)`
- Type: deterministic additive heuristic
- Inputs: independent-business flag, underrepresented cuisine, low local
  visibility, opening-hours availability, profile completeness and OSM recency
- Output: `discovery_score` from 0 to 100 plus `discovery_reasons`
- Used by: generated CSV, GeoJSON, map and RAG corpus
- Permitted claim: transparent open-data discovery signal
- Prohibited claim: learned quality prediction

Current weights:

| Signal | Points |
| --- | ---: |
| Independent business | 25 |
| Underrepresented cuisine | 20 |
| Low local visibility | 20 |
| Verified/listed opening hours | 15 |
| Complete profile | 10 |
| Recently updated OSM record | 10 |

This score rewards discoverability characteristics and data completeness. It can
still contain OSM contributor-activity bias and must not be presented as food quality.

### 2. Production TypeScript scorer

- Owner: `lib/scoring.ts`
- Entry point: `scorePlace(place, preferences)`
- Type: deterministic, explainable multi-signal scoring
- Output dimensions: quality, popularity, relevance, discovery, freshness and
  recommendation, plus verification and hidden-gem gate breakdowns
- Used by: the Vite/Cloudflare application
- Current scorer version: `transparent-scorer-v1.2`

Recommendation formula:

```text
0.35 × relevance
+ 0.25 × quality
+ 0.15 × popularity
+ 0.15 × discovery
+ 0.10 × freshness
```

This is the production authority for application scoring. A weight change is a
ranking-policy change and follows the maintenance policy.

`transparent-scorer-v1.2` keeps the 5-dimension formula and hidden-gem gates from v1.1 while fixing a scale mismatch and enforcing curated-first ranking:

- Normalizes all `evidence.*` signals (`specialistGuide`, `independentEditorial`, etc.) to `0–100` via `signalStrength()` across `qualityScore()`, `discoveryScore()`, and `sourceConsensus()` so `0–1` and `0–100` inputs score identically.
- Rewards distinct independent curated sources (`countCuratedSources()`, up to 4+ sources) and explicit admin/user curation (`isAdminOrUserCurated()`) in both `qualityScore()` and `relevanceScore()`.
- Applies an uncurated outer-suburb relevance adjustment (`-18`) when a venue has zero curated sources, is not admin/user-curated, lies outside central Stockholm (`> 4.5 km` from Sergels Torg), and no specific suburb district filter is active. Curated suburban gems (e.g., *450 Gradi*, *800 Grader Kransen*, *Funky Chicken Food Truck*) are unaffected and receive full curated credit.
- The optional price preference (`UserPreferences.priceLevel`) adds its match bonus only for a known 1–4 level (`placePriceLevelForScoring()`): the D1 `sourcePriceLevel`, else a static `priceLevel`. Unknown prices — the D1 compatibility default `2` and the static `0` — get no bonus. No current caller sets this preference, so live rankings are unchanged and the scorer version stays `transparent-scorer-v1.1`.

The app-level ranking controls live in `src/app/place-ranking.ts`. They avoid
personalization claims: `All recommendations` means the deterministic Motkarta
recommendation score, not a user/account-specific feed. The first dropdown
narrows already-scored venues by recommendation mode before sorting:
hidden-gem eligible venues, the top popularity slice, specialist-selected venues
or high-confidence verified venues. The second dropdown only sorts that current
result set, so it should not change the result count. `Motkarta score` is the
transparent scorer order. Deterministic
tie-breakers keep broad evidence buckets from leaving the rendered list
unchanged. The app shell clears the active map card when these controls change
so an old selection is not presented as the new result. Controls without backing
public data are hidden until their data source exists. These controls do not
change stored score outputs or authorize a learned ranker.

#### Selection Scopes (`VISA URVAL`) & Scorer Mapping
The selection scope control (`MobileRankControlSheet.tsx` on mobile, primary dropdown on desktop) applies deterministic mode filtering via `filterPlacesByRankingMode(places, mode)` in `src/app/place-ranking.ts`:
- **All recommendations (`Alla rekommendationer`)**: Baseline catalog (3,198 places). Ranks by `place.scores.recommendation`.
- **Hidden gems (`Dolda pärlor`)**: Strict subset (867 places) passing `place.hiddenGem?.eligible === true`. Enforces the double-locked gate: high discovery/residual ratio, low mainstream footfall, and $\ge 2$ independent citations. Ranks by `hiddenGemPriority`.
- **Popular now (`Populära nu`)**: Top quartile (top 25%, 800 places) of `place.scores.popularity` via `topShareByModeScore`.
- **Expert selected (`Expertvalda`)**: Subset (2,441 places) matching `expertEvidence(place) > 0` (venues documented in White Guide, Star Wine List, Tasstipset, or specialty coffee guides). Scored by guide authority + quality.
- **Most verified (`Mest verifierade`)**: Subset (878 places) with `place.evidence?.confidence === "High"`, requiring audited complete opening hours, street address, and cross-referenced public records.

Modes without backing public data (`Local favourites`, `Quality first`, `Recently opened`) are explicitly excluded (`modesWithoutBackingPublicData`). Every rendered mode is live, verifiable, and backed by production data.

Mobile and desktop share the same canonical venue-type and cuisine selections.
The mobile black panel renders the desktop type options, including Saved and
Fresh picks; its popup uses the same data-derived cuisine options as desktop.
Saved is a single type selection, so it cannot leave a hidden saved-only
restriction after selecting another type. The legacy mobile tag sections and
the nonfunctional Open now toggle were removed in September 2026. No live-hours
evaluator is implemented. This UI parity change does not change scorer versions,
ranking formulas, stored venue data, or recommendation event contracts.

### Fresh picks (replaced "Latest added", December 2026)

"Latest added" only checked whether a record had a `lastUpdated` sync
timestamp, and visitors read it as "newly opened". It was replaced by the
**Fresh picks** filter (`kind = "Fresh"`, sv "Färska tips"), owned by
`lib/fresh-picks.ts` (`rankFreshPicks`). List membership and order:

1. **Admin fast-tracks** first, newest pin first. Admins pin from the
   admin-only "Färskt tips" item in the + contribute menu (and the matching
   desktop contribute chips), which opens a picker preset to the place being
   viewed plus the current pins, or with the quiet toggle at the end of the
   place sheet's identity block. Visitors never see these controls. Every pin
   or removal shows a toast with "Ångra" (undo), which restores the pin
   exactly, including its original date (`restoreFreshPick`). A failed save
   rolls back and offers "Försök igen" (retry). Toasts close after 4 s, or 8 s
   with an action, and stay open while hovered or focused. Pins are
   stored in D1 `cms_content` under key `fresh_picks` through `/api/cms`
   (public GET, admin-only POST, sanitized by `sanitizeFreshPicks`) and
   expire after `FRESH_PICK_TTL_DAYS` (45). At most 60 pins are kept.
2. **Curated freshness**, capped at `FRESH_CURATED_LIMIT` (40) within
   `FRESH_CURATED_WINDOW_DAYS` (120). Sources are tiered by name. Specialist
   guides (Michelin, White Guide, Husa & Orr, Burgerdudes, DN, SvD, Sveriges
   Bästa, Stora Restaurangpriset, Allt om Mat, Vagabond, Spotted by Locals,
   Specialty Coffee Sweden) qualify a place alone. Broad listings (Visit
   Stockholm, Thatsup, Tasstipset, Stockholm City Break, editorial city
   guides) qualify only with a second curated source. Freshness is dated
   from specialist mentions when they exist, because broad listings are
   re-crawled in bulk. Each mention is dated by the guide's own
   `publishedAt` (article, award or first-listing date; see
   [data contracts](data-contracts.md#source-publication-dates-publishedat-2026-12-21))
   when the source exposes one, otherwise by our `capturedAt` crawl time.
   Within the chosen tier, a place with any guide date is dated by its newest
   guide date. A newer crawl date never overrides it, so a venue listed
   since 2019 stays out even when it was re-crawled last week. Guide dates
   use `FRESH_PUBLISHED_WINDOW_DAYS` (365), because yearly editions are dated
   to 1 January. Crawl dates keep the 120-day window. A `publishedAt` later
   than its own `capturedAt`, or one that does not parse, is ignored and the
   mention falls back to its crawl date. Ordering: specialist-backed first,
   then guide-dated before crawl-dated, then mention day, premium-source
   count, curated-source count, and the existing recommendation score.

While Fresh picks is active, the sort control also offers **Newest first**
(`sortMode = "Newest"`, telemetry `newest`), ordered by `compareFreshNewest`.
Admin pins are dated by their pin time and curated places by their newest
specialist-guide mention (broad-listing date only when no specialist mention
exists). Genuine dates (pins and guide `publishedAt`) sort before crawl-dated
places, since a crawl date is not a sign of newness. Ties keep the editorial
rank. Other lists have no editorial date, so
the option is hidden there (`sortModesForKind`), and leaving Fresh picks resets
the sort to Motkarta score. The default sort for Fresh picks stays the
editorial order above.

Every Fresh picks card shows a "why this place appears" line
(`freshReasonLabel`) in place of its source badges. Each `FreshRankEntry`
carries a `dateKind` (`pinned`, `published` or `captured`) and, for guide
dates, a `datePrecision` (`year`, `month` or `day`). Guide-dated places read
"Michelin · listad 2026" (or "listad mars 2026", "listad 12 mars 2026"; en
"listed …"). Crawl-dated places read "Michelin · kontrollerad 20 nov. 2026"
("checked"). Admin pins read "Motkarta-redaktionen · tipsat 3 dec. 2026"
(DESIGN.md 3.3). Neither curated wording ever says "new". Source labels
match the source chips (`curatedSourceLabel`). The panel explainer says the
date is the guide's listing date, or our last check when the guide gives none.

**Known limitation (updated 2026-12-21):** the hand-check that day found the
whole top 10 from one crawl batch (18–20 Nov 2026) of long-established
venues, because freshness was dated only by `capturedAt`. The pipeline now
carries `publishedAt` from every curated producer
(`scripts/enrich_curated_sources.py` ground-truth items,
`scripts/sync_curated_sources.py` records, and
`execution/scrape_spotted_by_locals.py`, which reads the spot page's own
`datePublished`). None of the committed ground-truth files expose a date yet,
though. No Michelin, White Guide, DN, SvD or other GT item has one, and no
date was invented to fill the gap. Until guide dates are added to the ground
truth, or the Spotted by Locals scraper is re-run, the live list still falls
back to crawl dates and the "kontrollerad" wording. Next safe step: record
the edition, award or article date per GT item from the source itself, then
hand-check the top 10 again.

#### Adding a new place straight into Fresh picks (admin, December 2026)

From the "Snabbspåra till Färska tips" window an admin can add a venue that is
not on the map yet ("Lägg till 'X' som nytt ställe"). It is one form
(`src/components/FreshPlaceAdd.tsx`): name, type, address with a draggable pin,
optional website and a one-line note. Saving creates the venue and pins it for
45 days.

Before saving, two checks run as the admin types (`lib/place-lookup.ts`):

- **On the map:** `findCatalogMatches` compares the name against every loaded
  place and its aliases, ignoring accents and generic words ("Restaurang",
  "Bar"). It matches whole words, never fragments of letters. A one-word
  overlap counts only near the pin (150 m) or in the same district. An exact
  name close by blocks saving and offers "Snabbspåra det" instead. On save,
  `create_place` repeats the check against every D1 establishment in any
  lifecycle state (removed and rejected rows too). On a hit it returns 409
  with the rows, and the admin can override with `allowDuplicate`.
- **In our sources:** `scanCuratedSources` matches the name against the saved
  curated source lists (`lib/curated-source-lists.ts`, mirroring `GT_SOURCES`
  in `scripts/enrich_curated_sources.py` plus Thatsup, City Break, the
  Specialty Coffee registry and the Visit Stockholm API snapshot). It does not
  fetch the live sites; the admin sees each list's scrape date. Tasstipset is
  excluded because it may never create venues.

Data boundaries:

- A source hit is a suggestion, never evidence on its own. Only hits the admin
  ticks are sent (`sourceHitIds`), and the server keeps only ids that a fresh
  scan of the same name still returns (`confirmedSourceHits`). A forged id
  cannot add a source.
- Confirmed hits become `evidence_sources` rows with the source's own name
  (so the usual source pill appears) and type `specialist_guide` (Michelin,
  White Guide, Husa, Burgerdudes, Sveriges Bästa, Restaurangpriset,
  Specialkaffe), `editorial` (DN, SvD, Allt om Mat, Vagabond, Spotted by Locals,
  Visit Stockholm) or `curated_listing` (Thatsup, City Break). `captured_at` is
  the list's scrape date, not the save date.
- **Handplockat only when a source lists it:** the place qualifies for
  ★ Handplockat (`isCuratedPlace`) only through a `specialist_guide` or
  `editorial` row. The admin pick itself (`admin_entry`) is a human label, not
  independent evidence. `curated_listing` rows show their pill but do not make
  a place Handplockat.
- No hidden-gem claim: this flow sends an explicit `validationLabel: null`, so
  no label is stored (instead of `create_place`'s default `known_hidden_gem`)
  and nothing reaches the training-label export. The hidden-gem gates decide
  from evidence as usual.
- The address lookup (`/api/admin/geocode`, admin only) sends only the typed
  address to OpenStreetMap Nominatim, bounded to greater Stockholm, under a
  generic app name. Local and e2e runs use `mockGeocode`.

Every place in Fresh picks also carries a "Färskt tips" pill on cards and in
the detail sheet outside the Fresh view (`isFreshPick`). Source pills now read
every `evidenceSources` row, not just the three names in `evidenceLabel`.

Fresh picks only decide membership and order for one filter. They do not change
scorer versions, Motkarta scores, hidden-gem gates or stored venue data.
Recommendation events record the filter as `kind = "fresh_picks"`. The
retired `latest` value is still accepted for historical events.

### 3. Python scoring counterpart

- Owner: `motkarta/scoring.py`
- Entry point: `score_place(place, preferences)`
- Type: deterministic multi-signal scoring for Python/data workflows
- Purpose: offline scoring, experiments and parity-oriented testing

The Python and TypeScript implementations are similar but not guaranteed to be
byte-for-byte identical. Do not assume parity. Any change intended for both
runtime paths must update both implementations and add parity fixtures or clearly
document why the behaviors intentionally differ.

### 4. Residual underexposure model

- Owner: `scripts/model_discovery.py`
- Model version: `discovery-hgbr-spatial-oof-v1`
- Estimator: `HistGradientBoostingRegressor`
- Type: supervised offline research model
- Target: quarantined `platform_rating`
- Output: expected rating, residual, empirical interval, confidence, fold and version
- Allowed use: nominate `candidate` records for evidence review
- Forbidden use: direct public rank, quality score or automatic hidden-gem label

Every published prediction is out-of-fold. Approximate spatial cells are grouped
in validation so the scored venue and its cell do not train its prediction model.

### 5. Structural anomaly detector

- Owner: `motkarta/outliers.py`
- Entry point: `process_motkarta_gems(frame)`
- Estimator: `IsolationForest`
- Inputs: local density, tag complexity, opening-hours detail and estimated OSM longevity
- Canonical outputs: `structural_anomaly_score`, `is_structural_anomaly`,
  `structural_interest_index`
- Allowed use: data-quality checks and editorial investigation
- Forbidden use: quality evidence or hidden-gem promotion

Compatibility columns `anomaly_score` and `gem_index` currently remain in some
exports. `is_hidden_gem` is forced false by this detector. Remove compatibility
columns only through an explicit data-contract migration.

### 6. Hidden-gem gates

- Owner: `evaluateHiddenGemGates()` in `lib/scoring.ts`
- Purpose: prevent a high score, obscurity or ML output from becoming a public claim

All gates must pass:

1. Mainstream exposure is at or below the configured threshold.
2. At least two independent evidence signals exist.
3. Current existence is supported by recent, municipal or field evidence.
4. A specific distinctiveness reason exists beyond obscurity.
5. Lifecycle state is user-visible and not marked closed/wrong-category.

Final application behavior is defensive:

```text
is_hidden_gem = input flag AND all hidden-gem gates pass
```

### 7. Concierge retrieval and synthesis

- Owners: `motkarta/concierge.py`, `motkarta/rag.py`, `scripts/api_endpoint.py`,
  `lib/concierge-parser.ts`
- Purpose: retrieve grounded venue records and synthesize a natural-language response

The language model is not a ranker of record. Candidate selection and structured
filters happen before synthesis. Generated answers must remain grounded in the
retrieved database context and must not invent prices, opening hours or attributes.

The fallback API prefers keyword relevance and transparent discovery score.
Structural anomaly is never quality evidence.

### 8. Recommendation telemetry

- Owner: `recommendation_events` in `db/schema.ts`
- Migration: `drizzle/0007_pale_mikhail_rasputin.sql`
- Controls migration: `drizzle/0009_breezy_tomas.sql`
- Ingestion/reporting: `functions/api/recommendation-events.ts`
- Frontend instrumentation helpers: `src/ml/recommendationInstrumentation.ts`
- Frontend wiring: `src/App.tsx`
- Admin model-status surface: `src/admin/AdminMlDashboard.tsx`
- Purpose: shadow-mode event-level exposure and outcome data for future debiased ranking

The schema, ingestion endpoint and frontend instrumentation exist, but collection
is shadow-mode only. No agent may claim a behavioral ranker is ready until event
quality, attribution, retention and privacy behavior are validated over a real
collection interval.

The frontend instrumentation module is a separation boundary, not a new ranking
authority. It owns browser/session identifiers, result-set identities and
controlled query-context conversion for rendered OpenStreetMap/Overpass-derived
results. Future hidden-gem training or expert RAG Concierge work should add
feature extraction, attribution datasets or model-status surfaces beside this
module, while preserving the event contract and deterministic hidden-gem gates.

Current contract decisions:

- Impression `result_position` is zero-based.
- `model_version` is `transparent-scorer-v1.2` for deterministic app ranking.
- Idempotency is enforced through `idempotency_key`; impression keys include a
  per-result-set identity plus a complete context hash.
- `expires_at`, `schema_version` and `privacy_version` are stored with new rows.
- Query context is minimized to controlled structured buckets; raw free text,
  arbitrary display labels and unrestricted strings under allowlisted keys are
  rejected.

### 9. Reciprocal Rank Fusion & Hybrid Retrieval

- Owner: `lib/concierge/hybrid_search.ts`
- Entry point: `reciprocalRankFusion(lexical, semantic, options)`
- Type: Rank fusion algorithm with $k=60$ smoothing
- Purpose: Merges lexical candidate rankings with dense semantic vector rankings
- Guarantees:
  1. Exact name matches retain top priority over semantic similarity.
  2. Candidates appearing in both channels receive reinforced fusion scores.
  3. Ties broken deterministically by Motkarta recommendation score, data completeness, and ID.

### 10. Position-Debiased Learning-to-Rank (LTR)

- Owner: `motkarta/ltr.py`
- Entry point: `MotkartaDebiasedRanker`, `compute_counterfactual_ndcg`
- Type: Supervised gradient-boosted ranker with Inverse Propensity Scoring (IPS)
- Status: Offline research and telemetry benchmarking
- Target: Observed outcome rewards (`would_return` = 3.0, `visit` = 2.0, `save` = 1.5, `click` = 1.0, `dismiss` = -1.0)
- Allowed inputs: Open data, municipal inspections, alcohol permits, independent verification, structural scores
- Forbidden inputs: Quarantined commercial ratings, review counts, commercial price ranks
- Allowed use: Counterfactual offline evaluation, candidate ranking research
- Prohibited use: Direct production client-facing rank replacement without telemetry attribution review

### 11. Automated Dataset Drift & Fairness Monitoring

- Owner: `motkarta/drift.py`
- Entry point: `evaluate_dataset_drift(baseline, current)`
- Metrics:
  - Population Stability Index (PSI) on numeric scoring dimensions (`quality`, `discovery`, `freshness`, `recommendation`).
  - Categorical Jensen-Shannon Divergence (JSD) on district and cuisine distributions.
  - Representation invariant gates (outer-city ratio $\ge 0.30$, independent ratio $\ge 0.90$, cuisine Shannon entropy $\ge 2.5$).
- Status: Production operations and CI monitoring gate.

## Data flow and trust boundaries

```mermaid
flowchart TD
    O[OSM baseline] --> N[Normalization]
    M[Municipal data] --> N
    E[Independent evidence] --> N
    N --> S[Structured venue record]
    S --> T[Transparent scorer]
    T --> R[Candidate retrieval]
    R --> H[Hidden-gem gates]
    H --> U[User-visible results]
    U --> I[Impression events]
    I --> V[Outcome events]
    P[Commercial platform audit data] --> X[OOF residual model]
    X --> C[Candidate review queue]
    C --> E
```

Trust increases only through evidence and review. ML cannot move a record directly
from quarantined platform data to user-visible status.

Tasstipset follows a separate feature-only enrichment path: match an existing
allowed food venue, then add dog-friendly tags and an attributed dog-policy fact.
It does not feed venue creation, candidate nomination or quality evidence. Shared
catalog admission guards reject O'Learys and the audited Tasstipset-only records
before public rendering or concierge retrieval. See the
[runbook](operations-runbook.md#catalog-exclusions-and-tasstipset-feature-only-policy-2026-09-13).

## Source-of-truth hierarchy

### Live publication exclusions (2026-09-16)

`lib/place-visibility.ts` owns the `publication-controls-v1` admission contract.
The static-first browser loader reads `/api/place-visibility` before using the
catalog and applies current D1 closure exclusions to static and locally saved
venue records. The places API and concierge enforce the same identity rules;
closures in the published snapshot remain authoritative across the D1/static
union. A configured but unreadable D1 cannot fall back to stale public venues.
This is a publication bug fix, not a scoring formula or trained-model change.
Existing scorer/model versions, evidence gates and telemetry remain unchanged.

Admin removal uses the existing authenticated lifecycle review API and
`closed_wrong_category` label, retaining the record and review history. Restore
returns it to baseline with no validation label; it does not confer verified or
hidden-gem status, nor override independent static closure labels. See the
[runbook](operations-runbook.md#removing-and-restoring-places-2026-09-16).

When documentation and code disagree:

1. Database migration and current schema determine stored structure.
2. Runtime code determines actual behavior.
3. Tests describe expected behavior.
4. This documentation describes intent and operating policy.

The mismatch itself is a bug. Fix code/tests or documentation in the same pull
request; do not silently choose whichever version supports the desired outcome.

## Architectural invariants

- Facts, evidence, computed scores and model predictions remain separate fields/tables.
- Score snapshots are reproducible and timestamped.
- Candidate state is not equivalent to verified or featured state.
- Commercial platform audit data never crosses into intrinsic quality scoring.
- Every behavioral training row must be traceable to an impression.
- Every model output and recommendation event carries a model version.
- User-facing explanations come from named signals, not opaque feature importance alone.
- Deterministic gates remain outside the learned model.

## Known architectural debt

- TypeScript and Python multi-signal scorers can drift.
- The OSM additive score and application discovery dimension share a name.
- Legacy `gem_index`/`anomaly_score` fields remain for compatibility.
- Event schema exists without collection infrastructure.
- No automated feature registry or model artifact registry exists.
- No production ranker calibration or drift dashboard exists.

Address these through explicit migrations, not opportunistic renaming.

## Concierge architecture update (2026-12-07, RAG-24 live in production)

The Pages production owner is `functions/api/concierge.ts`, with pure modules in
`lib/concierge/`. The server loads D1 + static `ASSETS` concurrently (preserving
fail-closed D1 publication visibility and `vectorId`+hash hydration), performs hybrid
vector (`@cf/baai/bge-m3` on Vectorize `motkarta-concierge-preview-v1`, `3,292`
vectors) + lexical retrieval with `318` official SL Stockholm rail station anchors
(`data/stockholm-transit-stations.json`), rechecks current evidence and lifecycle, and
validates constrained fact-ID synthesis (`@cf/meta/llama-3.1-8b-instruct-fast` active
in production; `@cf/google/gemma-4-26b-a4b-it` allowlisted) behind the `weur`-hinted
`motkarta-concierge-ai-gate` Worker (`5 req/min/client`, `200 units/day`). Automatic
fail-closed fallback to `lexical + template` remains active on any outage. Public AI
RAG is active in production (`wrangler.toml`, `3b41c92`). The browser sends
query/context and renders cards by ID. Python is an offline adapter. This supersedes
section 7’s incomplete owner inventory. See [Concierge RAG](concierge-rag.md) and
[RAG Release Evidence](rag-release-evidence.md) for the implemented boundaries and
live qualification evidence. The global scorer version is `transparent-scorer-v1.2`.
