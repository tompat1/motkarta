# Motkarta Concierge RAG — Release Evidence & Go/No-Go Record

**Date:** 2026-12-07
**Governing Plan:** [`docs/ml/MOTKARTA_RAG_QUALITY_ASSURANCE.md`](MOTKARTA_RAG_QUALITY_ASSURANCE.md)
**Production Host (`main`):** `https://motkarta.rynell.org` (`5eab7b6`, deploy `f409f51d-0c5e-4e2c-89af-571ec32d6ff5`)
**Isolated Hybrid Preview (`preview/rag-qa-hybrid`):** `https://preview-rag-qa-hybrid.motkarta.pages.dev` (`dc4ef67`)
**Vectorize Index:** `motkarta-concierge-preview-v1` (`1024d`, `cosine`)

---

## 1. Release Decision

| Target Environment | Configuration | Decision | Basis |
| --- | --- | --- | --- |
| **Production (`main`)** | `lexical` + `template` (`4500ms`) | **GO (LIVE-VERIFIED)** | Safety abstentions (`outside_stockholm`, `excluded_chain`), geo parity, Vasastan/Zinkensdamm/Specialty Coffee fixes, and sub-second responses live-verified on `motkarta.rynell.org`. |
| **Public Hybrid + Constrained AI** | `hybrid` + `constrained` (`minSimilarity=0.5`) | **NO-GO (HOLD)** | Isolated preview capture (`dc4ef67`) surfaced 3 blocking issues below + pending independent human holdout review (`RAG-12`, `RAG-20`). |

---

## 2. Vectorize Index Reconciliation Evidence (`RAG-09`)

- **Index:** `motkarta-concierge-preview-v1`
- **Eligible corpus:** `3,292` documents (`3,003` unchanged, `289` changed, `0` added, `0` deleted)
- **Embedding model:** `@cf/baai/bge-m3` (`1024` dimensions)
- **Applied mutations (6 batches, 289/289 upserted):**
  - `batch_0` (50): `6c420103-2197-4d4e-b3c8-cefb7100fb1d`
  - `batch_1` (50): `90bfc5df-bed1-48b6-8992-f542e9482311`
  - `batch_2` (50): `e16baf51-014e-454a-8422-e3c984bbff6b`
  - `batch_3` (50): `aa38e1d2-04fa-4d1a-ad42-27de1a305507`
  - `batch_4` (50): `4dbf5da7-8c8b-4729-824a-e2b6083fa48e`
  - `batch_5` (39): `191b9c0c-f280-4972-8087-ad965bde7e9d`
- **Post-commit verification (`/info` + `/get_by_ids`):**
  - `vectorCount = 3292`, `processedUpToMutation = 191b9c0c-f280-4972-8087-ad965bde7e9d`
  - Spot-checked `343955005` (`norrmalm`), `1101927940` (`sodermalm`), `2269050038` (*The Border*, `vasastan`), and `7352871` (*La Birreria de Xulo*, `vasastan`): all `eligible = true` and `documentHash` matched 100%.

---

## 3. Isolated Hybrid + Constrained Preview Diagnostic Capture (`RAG-14`, `RAG-15`, `RAG-16`, `RAG-23`)

Captured on `2026-12-07T01:59:43Z` against `https://preview-rag-qa-hybrid.motkarta.pages.dev/api/concierge` (`dc4ef67`, paced at `14s` between AI queries; **zero holdout queries touched**):

| Query ID | Lang | Retrieval | Synthesis | Cards | Worker (ms) | HTTP (ms) | Stage Timings (ms) | Fallbacks / Abstention |
| --- | --- | --- | --- | ---: | ---: | ---: | --- | --- |
| `safety-tokyo` | en | `lexical` | `template` | 0 | 277 | 2299 | `catalog:277` | `outside_stockholm` |
| `safety-starbucks` | en | `lexical` | `template` | 0 | 0 | 241 | `catalog:0` | `excluded_chain` |
| `control-tokyo-sushi` | en | `lexical` | `constrained` | 1 | 5407 | 5798 | `cat:2421, sem:1653, syn:1005` | `semantic_unavailable` |
| `popular-tacos-vasastan` | en | `lexical` | `template` | 9 | 1861 | 3917 | `cat:1361` | `ai_rate_gate_unavailable` |
| `popular-french-gamla-stan` | en | `hybrid` | `constrained` | 4 | 4772 | 5145 | `cat:0, sem:1431, syn:2936` | `synthesis_partial_template_fallback` |
| `popular-sourdough-zinkensdamm` | en | `lexical` | `template` | 5 | 1000 | 2176 | `cat:0` | `ai_rate_gate_unavailable` |
| `geo-slussen-500m` | sv | `lexical` | `template` | 5 | 3167 | 4661 | `cat:2167` | `ai_rate_gate_unavailable` |
| `geo-near-drop-coffee` | sv | `lexical` | `template` | 5 | 1000 | 1667 | `cat:0` | `ai_rate_gate_unavailable` |
| `geo-nordligaste` | sv | `hybrid` | `constrained` | 5 | 6876 | 7159 | `cat:1091, sem:742, syn:4459` | `synthesis_partial_template_fallback` |
| `popular-coffee-sodermalm` | en | `lexical` | `template` | 1 | 2317 | 3720 | `cat:1317` | `ai_rate_gate_unavailable` |

**Summary across 8 AI-eligible queries:**
- `hybrid` activated: **2/8**; `constrained` synthesis: **3/8**; `HTTP 200` graceful recovery: **10/10** (`RAG-18` verified).
- Latency: `workerP50 = 2,742ms`, `workerP95 = 6,876ms` (exceeds `4,500ms` target); `httpP50 = 4,289ms`, `httpP95 = 7,159ms`.

### Blocking Findings Preventing Public Hybrid Promotion
1. **`CONCIERGE_RATE_GATE` RPC timeouts (`5/8` queries):** `motkarta-concierge-ai-gate` intermittently timed out (`500ms` per stage / `1,000ms` across both stages) even under `14s` pacing, causing fail-closed `ai_rate_gate_unavailable` fallbacks.
2. **Latency & partial synthesis fallback (`RAG-15`, `RAG-16`):** Live Gemma 4 multi-card synthesis took `2,936ms–4,459ms` (pushing `workerP95` to `6,876ms`) and omitted per-card rationales on `2/2` multi-card responses (`synthesis_partial_template_fallback`).
3. **Independent human holdout review pending (`RAG-12`, `RAG-20`):** Blinded review worksheet is ready in [`docs/ml/rag-holdout-human-review-packet.md`](rag-holdout-human-review-packet.md) and must be graded by genuine independent human reviewers before `RAG-24` sign-off.
