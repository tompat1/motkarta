/**
 * The saved curated source lists the admin add-place lookup scans. Mirrors
 * GT_SOURCES in scripts/enrich_curated_sources.py (plus Thatsup, City Break,
 * the Specialty Coffee registry and the Visit Stockholm API snapshot).
 *
 * evidenceName is written to evidence_sources.source_name and must contain the
 * term src/app/verified-sources.ts matches on, so a confirmed hit shows the
 * same pill as a pipeline-imported place. scrapedAt follows lib/db-sources-prompts.ts.
 *
 * Tasstipset is deliberately absent: it may never create venues or add
 * guide/quality evidence (directives/ml_recommendation_system.md).
 */
import allOmMat from "../data/allt_om_mat_ground_truth.json" with { type: "json" };
import burgerdudes from "../data/burgerdudes_ground_truth.json" with { type: "json" };
import dnKrog from "../data/dn_krog_ground_truth.json" with { type: "json" };
import husa from "../data/husa_guide_ground_truth.json" with { type: "json" };
import michelin from "../data/michelin_ground_truth.json" with { type: "json" };
import specialtyCoffee from "../data/specialty_coffee_ground_truth.json" with { type: "json" };
import spottedByLocals from "../data/spotted_by_locals_ground_truth.json" with { type: "json" };
import cityBreak from "../data/stockholm_city_break_ground_truth.json" with { type: "json" };
import restaurangpriset from "../data/stora_restaurangpriset_ground_truth.json" with { type: "json" };
import svdKrog from "../data/svd_krog_ground_truth.json" with { type: "json" };
import sverigesBasta from "../data/sveriges_basta_ground_truth.json" with { type: "json" };
import thatsup from "../data/thatsup_ground_truth.json" with { type: "json" };
import vagabond from "../data/vagabond_ground_truth.json" with { type: "json" };
import visitStockholmApi from "../data/visit_stockholm_api_places.json" with { type: "json" };
import visitStockholm from "../data/visit_stockholm_ground_truth.json" with { type: "json" };
import whiteGuide from "../data/white_guide_ground_truth.json" with { type: "json" };
import type { CuratedSourceEntry, CuratedSourceList } from "./place-lookup.ts";

const entries = (value: unknown): CuratedSourceEntry[] => {
  if (Array.isArray(value)) return value as CuratedSourceEntry[];
  if (value && typeof value === "object") {
    const list = Object.values(value as Record<string, unknown>).find(Array.isArray);
    if (list) return list as CuratedSourceEntry[];
  }
  return [];
};

export const CURATED_SOURCE_LISTS: readonly CuratedSourceList[] = [
  { id: "michelin-guide", evidenceName: "Guide Michelin", label: "Michelin", evidenceType: "specialist_guide", homepage: "https://guide.michelin.com", scrapedAt: "2026-11-18T12:00:00Z", entries: entries(michelin) },
  { id: "white-guide", evidenceName: "White Guide", label: "White Guide", evidenceType: "specialist_guide", homepage: "https://whiteguide.com", scrapedAt: "2026-09-03T08:00:00Z", entries: entries(whiteGuide) },
  { id: "husa-guide", evidenceName: "Anders Husa & Kaitlin Orr", label: "Husa Guide", evidenceType: "specialist_guide", homepage: "https://andershusa.com", scrapedAt: "2026-09-03T08:30:00Z", entries: entries(husa) },
  { id: "burgerdudes", evidenceName: "Burgerdudes", label: "Burgerdudes", evidenceType: "specialist_guide", homepage: "https://www.burgerdudes.se", scrapedAt: "2026-11-18T12:00:00Z", entries: entries(burgerdudes) },
  { id: "sveriges-basta", evidenceName: "Sveriges Bästa", label: "Sveriges Bästa", evidenceType: "specialist_guide", homepage: "https://sverigesbasta.com", scrapedAt: "2026-11-18T12:00:00Z", entries: entries(sverigesBasta) },
  { id: "stora-restaurangpriset", evidenceName: "Stora Restaurangpriset", label: "Restaurangpriset", evidenceType: "specialist_guide", homepage: "https://restaurangpriset.se", scrapedAt: "2026-11-10T12:00:00Z", entries: entries(restaurangpriset) },
  { id: "specialty-coffee-se", evidenceName: "Specialty Coffee Sweden", label: "Specialkaffe", evidenceType: "specialist_guide", homepage: "https://specialtycoffee.se", scrapedAt: "2026-09-03T09:00:00Z", entries: entries(specialtyCoffee) },
  { id: "dn-krog", evidenceName: "Dagens Nyheter", label: "DN", evidenceType: "editorial", homepage: "https://www.dn.se", scrapedAt: "2026-11-05T09:00:00Z", entries: entries(dnKrog) },
  { id: "svd-krogguiden", evidenceName: "Svenska Dagbladet", label: "SvD", evidenceType: "editorial", homepage: "https://www.svd.se", scrapedAt: "2026-11-06T09:30:00Z", entries: entries(svdKrog) },
  { id: "allt-om-mat", evidenceName: "Allt om Mat", label: "Allt om Mat", evidenceType: "editorial", homepage: "https://alltommat.expressen.se", scrapedAt: "2026-11-08T11:00:00Z", entries: entries(allOmMat) },
  { id: "vagabond", evidenceName: "Vagabond", label: "Vagabond", evidenceType: "editorial", homepage: "https://www.vagabond.se", scrapedAt: "2026-11-09T14:00:00Z", entries: entries(vagabond) },
  { id: "spotted-by-locals", evidenceName: "Spotted by Locals", label: "Spotted by Locals", evidenceType: "editorial", homepage: "https://www.spottedbylocals.com", scrapedAt: "2026-09-08T12:00:00Z", entries: entries(spottedByLocals) },
  {
    id: "visit-stockholm",
    evidenceName: "Visit Stockholm",
    label: "Visit Stockholm",
    evidenceType: "editorial",
    homepage: "https://www.visitstockholm.se",
    scrapedAt: "2026-09-03T07:30:00Z",
    entries: [...entries(visitStockholm), ...entries(visitStockholmApi)],
  },
  // Broad listings: shown to the admin and stored, but they do not make a place Handplockat.
  { id: "thatsup", evidenceName: "Thatsup", label: "Thatsup", evidenceType: "curated_listing", homepage: "https://www.thatsup.se", scrapedAt: "2026-11-26T22:54:00Z", entries: entries(thatsup) },
  { id: "stockholm-city-break", evidenceName: "Stockholm City Break", label: "City Break", evidenceType: "curated_listing", homepage: "https://www.stockholmcitybreak.se", scrapedAt: "2026-11-26T22:30:00Z", entries: entries(cityBreak) },
];
