/**
 * "Fresh picks" (sv: "Färska tips") — the new-and-notable list.
 *
 * Replaces the old "Latest added" filter, which only checked whether a record
 * had a sync timestamp and read to visitors as "newly opened". Fresh picks are
 * instead an editorial list built from two inputs:
 *
 * 1. Admin fast-tracks: places an admin pinned from the map card, the place
 *    sheet or the Fresh picks widget. Stored in D1 `cms_content` under the key
 *    `fresh_picks`. They always rank first (newest pin first) and expire after
 *    FRESH_PICK_TTL_DAYS so the list stays fresh without manual cleanup.
 * 2. Curated freshness: places whose newest evidence from a curated guide
 *    (Michelin, White Guide, Husa & Orr, Burgerdudes, DN, SvD, …) is recent.
 *    Broad listing sources (Visit Stockholm, Thatsup, …) count towards
 *    consensus but cannot qualify a place on their own. A mention is dated by
 *    the guide's own `publishedAt` (article/award date or first listing
 *    edition) when the source exposes one, otherwise by our `capturedAt`
 *    crawl time. Guide-dated places rank ahead of crawl-dated ones.
 *
 * This is a list-membership and ordering rule for one filter. It does not
 * change scorer versions, Motkarta scores, hidden-gem gates or stored venue data.
 */

export const FRESH_PICK_TTL_DAYS = 45;
export const FRESH_PICK_MAX_PINS = 60;
export const FRESH_CURATED_WINDOW_DAYS = 120;
/**
 * Window for guide publication dates. Guides publish yearly editions and a
 * year-only `publishedAt` is dated to 1 January, so the current edition must
 * stay eligible for a full year.
 */
export const FRESH_PUBLISHED_WINDOW_DAYS = 365;
export const FRESH_CURATED_LIMIT = 40;

const DAY_MS = 86_400_000;

export type FreshPick = {
  /** Stable identity: `${idNamespace}:${id}` (see freshPickKey). */
  key: string;
  id: number;
  idNamespace?: string;
  name: string;
  pinnedAt: string;
};

export type FreshPickPlace = {
  id: number;
  idNamespace?: string;
  name: string;
  sourceName?: string;
  lastUpdated?: string;
  sourceFacts?: Array<{ source?: string; capturedAt?: string; publishedAt?: string }>;
  evidenceSources?: Array<{ name?: string; capturedAt?: string; publishedAt?: string }>;
  scores?: { recommendation?: number };
};

/**
 * What `freshAt` means: an admin pin time, a guide's own publication date, or
 * our crawl time. Only "published" may be worded as the guide listing a place.
 */
export type FreshDateKind = "pinned" | "published" | "captured";
export type FreshDatePrecision = "year" | "month" | "day";

export type FreshRankEntry = {
  rank: number;
  reason: "admin" | "curated";
  /** Pin time, guide publication date or capture time (see dateKind). */
  freshAt: number | null;
  /** Missing on curated entries means "captured" (the conservative reading). */
  dateKind?: FreshDateKind;
  /** Precision of a "published" date; pins and captures are day-precise. */
  datePrecision?: FreshDatePrecision;
  /** Name of the curated source that made the place fresh, when known. */
  source?: string;
};

/**
 * Curated sources by name pattern, with the display label used on cards. Labels
 * match the source chips (src/app/verified-sources.ts shortLabel).
 * Specialist guides and critics qualify a place on one recent mention; broad
 * listings support consensus but never qualify a place alone.
 */
const CURATED_SOURCES: Array<{ tier: "premium" | "broad"; patterns: string[]; label: string }> = [
  { tier: "premium", patterns: ["michelin"], label: "Michelin" },
  { tier: "premium", patterns: ["white guide"], label: "White Guide" },
  { tier: "premium", patterns: ["husa"], label: "Husa Guide" },
  { tier: "premium", patterns: ["burgerdudes"], label: "Burgerdudes" },
  { tier: "premium", patterns: ["dagens nyheter", "dn krog"], label: "DN" },
  { tier: "premium", patterns: ["svenska dagbladet", "svd "], label: "SvD" },
  { tier: "premium", patterns: ["sveriges bästa"], label: "Sveriges Bästa" },
  { tier: "premium", patterns: ["stora restaurangpriset"], label: "Restaurangpriset" },
  { tier: "premium", patterns: ["allt om mat"], label: "Allt om Mat" },
  { tier: "premium", patterns: ["vagabond"], label: "Vagabond" },
  { tier: "premium", patterns: ["spotted by locals"], label: "Spotted by Locals" },
  { tier: "premium", patterns: ["specialty coffee sweden"], label: "Specialkaffe" },
  { tier: "broad", patterns: ["visit stockholm", "visitstockholm"], label: "Visit Stockholm" },
  { tier: "broad", patterns: ["thatsup"], label: "Thatsup" },
  { tier: "broad", patterns: ["tasstipset"], label: "Tasstipset" },
  { tier: "broad", patterns: ["stockholm city break"], label: "City Break" },
  { tier: "broad", patterns: ["editorial guide", "guidetostockholm"], label: "Guide to Stockholm" },
];

function matchCuratedSource(source: string | undefined) {
  const name = ` ${(source ?? "").toLowerCase()} `;
  return CURATED_SOURCES.find((entry) => entry.patterns.some((pattern) => name.includes(pattern))) ?? null;
}

export function freshPickKey(place: { id: number; idNamespace?: string }): string {
  return `${place.idNamespace || "public"}:${place.id}`;
}

export function curatedSourceTier(source: string | undefined): "premium" | "broad" | null {
  return matchCuratedSource(source)?.tier ?? null;
}

/** Card label for a curated source name, e.g. "Guide Michelin" -> "Michelin". */
export function curatedSourceLabel(source: string | undefined): string | null {
  return matchCuratedSource(source)?.label ?? null;
}

function formatFreshDate(at: number, precision: FreshDatePrecision, lang: "sv" | "en"): string {
  const options: Intl.DateTimeFormatOptions =
    precision === "year"
      ? { year: "numeric" }
      : precision === "month"
        ? { month: "long", year: "numeric" }
        : { day: "numeric", month: "short", year: "numeric" };
  // Year/month dates are period starts in UTC; format them in UTC so 1 January
  // never slips into the previous year.
  const timeZone = precision === "day" ? "Europe/Stockholm" : "UTC";
  return new Intl.DateTimeFormat(lang === "sv" ? "sv-SE" : "en-GB", { ...options, timeZone }).format(new Date(at));
}

/**
 * "Why this place appears" line for a Fresh picks card (DESIGN.md 3.3/17.3):
 * admin pins carry the Motkarta editorial label; curated places name the
 * source and a date. A guide's own publication date reads "listad 2026"
 * ("listed"); a crawl date reads "kontrollerad" ("checked") because it is
 * only when we fetched the source. Neither is ever worded as "new".
 */
export function freshReasonLabel(entry: FreshRankEntry | undefined, lang: "sv" | "en"): string | null {
  if (!entry) return null;
  const kind: FreshDateKind = entry.reason === "admin" ? "pinned" : (entry.dateKind ?? "captured");
  const precision: FreshDatePrecision = kind === "published" ? (entry.datePrecision ?? "day") : "day";
  const date = entry.freshAt === null ? null : formatFreshDate(entry.freshAt, precision, lang);
  if (entry.reason === "admin") {
    const label = lang === "sv" ? "Motkarta-redaktionen" : "Motkarta editors";
    return date ? `${label} · ${lang === "sv" ? "tipsat" : "picked"} ${date}` : label;
  }
  const source = curatedSourceLabel(entry.source) ?? entry.source;
  if (!source) return null;
  if (!date) return source;
  const verb = kind === "published" ? (lang === "sv" ? "listad" : "listed") : lang === "sv" ? "kontrollerad" : "checked";
  return `${source} · ${verb} ${date}`;
}

function parseTime(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

const PUBLISHED_RE = /^(\d{4})(?:-(\d{2})(?:-(\d{2})(T.+)?)?)?$/;

/**
 * Parses a source `publishedAt` (YYYY, YYYY-MM, YYYY-MM-DD or an ISO
 * timestamp) to the start of its period. A date after the capture time is
 * impossible (we cannot have seen it before it was published) and is ignored,
 * as are malformed values; the mention then falls back to its capture time.
 */
export function parsePublishedAt(
  value: unknown,
  capturedAt?: number | null,
): { at: number; precision: FreshDatePrecision } | null {
  if (typeof value !== "string") return null;
  const match = PUBLISHED_RE.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, time] = match;
  const y = Number(year);
  const m = month ? Number(month) : 1;
  const d = day ? Number(day) : 1;
  if (y < 1900 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const at = time ? Date.parse(value.trim()) : Date.UTC(y, m - 1, d);
  if (!Number.isFinite(at)) return null;
  if (!time && new Date(at).getUTCDate() !== d) return null; // e.g. 2026-02-31
  if (capturedAt != null && at > capturedAt + DAY_MS) return null;
  return { at, precision: day ? "day" : month ? "month" : "year" };
}

/** Sanitizes untrusted pin lists (server POST bodies, localStorage caches). */
export function sanitizeFreshPicks(input: unknown): FreshPick[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: FreshPick[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === "number" && Number.isSafeInteger(item.id) ? item.id : null;
    if (id === null) continue;
    const idNamespace =
      typeof item.idNamespace === "string" && /^[a-z0-9_-]{1,20}$/i.test(item.idNamespace) ? item.idNamespace : undefined;
    const key = freshPickKey({ id, idNamespace });
    if (seen.has(key)) continue;
    const name = typeof item.name === "string" ? item.name.trim().slice(0, 160) : "";
    const pinnedAt = parseTime(item.pinnedAt);
    if (!name || pinnedAt === null) continue;
    seen.add(key);
    out.push({ key, id, ...(idNamespace ? { idNamespace } : {}), name, pinnedAt: new Date(pinnedAt).toISOString() });
    if (out.length >= FRESH_PICK_MAX_PINS) break;
  }
  return out;
}

export function freshPickExpiresAt(pick: Pick<FreshPick, "pinnedAt">): number {
  return (parseTime(pick.pinnedAt) ?? 0) + FRESH_PICK_TTL_DAYS * DAY_MS;
}

export function activeFreshPicks(picks: FreshPick[], now: number): FreshPick[] {
  return picks.filter((pick) => freshPickExpiresAt(pick) > now);
}

/** Adds the place as the newest pin, or removes it when already pinned. */
export function toggleFreshPick(
  picks: FreshPick[],
  place: { id: number; idNamespace?: string; name: string },
  now: number,
): FreshPick[] {
  const key = freshPickKey(place);
  if (picks.some((pick) => pick.key === key)) {
    return picks.filter((pick) => pick.key !== key);
  }
  const next: FreshPick = {
    key,
    id: place.id,
    ...(place.idNamespace ? { idNamespace: place.idNamespace } : {}),
    name: place.name,
    pinnedAt: new Date(now).toISOString(),
  };
  return [next, ...picks].slice(0, FRESH_PICK_MAX_PINS);
}

type Mention = { source: string; capturedAt: number | null; publishedAt?: string };

export function curatedFreshness(place: FreshPickPlace): {
  freshAt: number | null;
  dateKind: "published" | "captured" | null;
  datePrecision?: FreshDatePrecision;
  source?: string;
  premiumCount: number;
  sourceCount: number;
} {
  const mentions: Mention[] = [
    ...(place.sourceFacts ?? []).map((fact) => ({
      source: fact.source ?? "",
      capturedAt: parseTime(fact.capturedAt),
      publishedAt: fact.publishedAt,
    })),
    ...(place.evidenceSources ?? []).map((source) => ({
      source: source.name ?? "",
      capturedAt: parseTime(source.capturedAt),
      publishedAt: source.publishedAt,
    })),
    { source: place.sourceName ?? "", capturedAt: parseTime(place.lastUpdated) },
  ];
  const premium = new Set<string>();
  const all = new Set<string>();
  // Newest mention per tier and date kind. Broad listings are re-crawled in
  // bulk, so their dates only count when no specialist guide has mentioned the
  // place. Within the chosen tier a guide's own publication date wins over any
  // crawl date: a crawl says nothing about when the guide featured the place,
  // so an old publication date correctly keeps a long-listed place out.
  type Newest = { at: number; source: string; precision: FreshDatePrecision } | null;
  const published: Record<"premium" | "broad", Newest> = { premium: null, broad: null };
  const captured: Record<"premium" | "broad", Newest> = { premium: null, broad: null };
  for (const mention of mentions) {
    const tier = curatedSourceTier(mention.source);
    if (!tier) continue;
    const name = mention.source.trim();
    all.add(name.toLowerCase());
    if (tier === "premium") premium.add(name.toLowerCase());
    const pub = parsePublishedAt(mention.publishedAt, mention.capturedAt);
    if (pub && (!published[tier] || pub.at > published[tier]!.at)) {
      published[tier] = { at: pub.at, source: name, precision: pub.precision };
    }
    if (mention.capturedAt !== null && (!captured[tier] || mention.capturedAt > captured[tier]!.at)) {
      captured[tier] = { at: mention.capturedAt, source: name, precision: "day" };
    }
  }
  const tier = premium.size > 0 ? "premium" : "broad";
  const fresh = published[tier] ?? captured[tier];
  const dateKind = published[tier] ? "published" : captured[tier] ? "captured" : null;
  return {
    freshAt: fresh?.at ?? null,
    dateKind,
    ...(dateKind === "published" ? { datePrecision: fresh!.precision } : {}),
    source: fresh?.source,
    premiumCount: premium.size,
    sourceCount: all.size,
  };
}

/**
 * Ranks the Fresh picks list. Admin pins come first (newest pin first); then
 * up to `limit` curated places: specialist-guide places before broad-only
 * ones, guide-dated (`publishedAt`) before crawl-dated, then by the day of
 * their newest mention (specialist mentions only, when they exist), number of
 * premium sources, number of curated sources and finally the existing
 * recommendation score. Guide dates use `publishedWindowDays`; crawl dates use
 * `windowDays`.
 */
export function rankFreshPicks<T extends FreshPickPlace>(
  places: T[],
  picks: FreshPick[],
  now: number,
  {
    limit = FRESH_CURATED_LIMIT,
    windowDays = FRESH_CURATED_WINDOW_DAYS,
    publishedWindowDays = FRESH_PUBLISHED_WINDOW_DAYS,
  }: { limit?: number; windowDays?: number; publishedWindowDays?: number } = {},
): Map<string, FreshRankEntry> {
  const ranking = new Map<string, FreshRankEntry>();
  const placeKeys = new Set(places.map((place) => freshPickKey(place)));

  const pins = activeFreshPicks(picks, now)
    .filter((pick) => placeKeys.has(pick.key))
    .sort((a, b) => (parseTime(b.pinnedAt) ?? 0) - (parseTime(a.pinnedAt) ?? 0));
  for (const pick of pins) {
    ranking.set(pick.key, { rank: ranking.size, reason: "admin", freshAt: parseTime(pick.pinnedAt), dateKind: "pinned" });
  }

  const capturedCutoff = now - windowDays * DAY_MS;
  const publishedCutoff = now - publishedWindowDays * DAY_MS;
  const curated = places
    .filter((place) => !ranking.has(freshPickKey(place)))
    .map((place) => ({ place, ...curatedFreshness(place) }))
    .filter(
      (entry) =>
        entry.freshAt !== null &&
        entry.freshAt >= (entry.dateKind === "published" ? publishedCutoff : capturedCutoff) &&
        entry.freshAt <= now + DAY_MS,
    )
    .filter((entry) => entry.premiumCount >= 1 || entry.sourceCount >= 2)
    .sort((a, b) => {
      // Specialist-guide picks first ("the greatest"), then newest ("the latest").
      const tierA = a.premiumCount > 0 ? 1 : 0;
      const tierB = b.premiumCount > 0 ? 1 : 0;
      if (tierA !== tierB) return tierB - tierA;
      // A real guide date beats a crawl date: crawl batches would otherwise
      // always look newer than the guide's own (earlier) publication date.
      const kindA = a.dateKind === "published" ? 1 : 0;
      const kindB = b.dateKind === "published" ? 1 : 0;
      if (kindA !== kindB) return kindB - kindA;
      const dayA = Math.floor((a.freshAt ?? 0) / DAY_MS);
      const dayB = Math.floor((b.freshAt ?? 0) / DAY_MS);
      if (dayA !== dayB) return dayB - dayA;
      if (a.premiumCount !== b.premiumCount) return b.premiumCount - a.premiumCount;
      if (a.sourceCount !== b.sourceCount) return b.sourceCount - a.sourceCount;
      const scoreA = a.place.scores?.recommendation ?? 0;
      const scoreB = b.place.scores?.recommendation ?? 0;
      if (scoreA !== scoreB) return scoreB - scoreA;
      return a.place.name.localeCompare(b.place.name, "sv");
    })
    .slice(0, Math.max(0, limit));

  for (const entry of curated) {
    ranking.set(freshPickKey(entry.place), {
      rank: ranking.size,
      reason: "curated",
      freshAt: entry.freshAt,
      dateKind: entry.dateKind ?? "captured",
      ...(entry.datePrecision ? { datePrecision: entry.datePrecision } : {}),
      source: entry.source,
    });
  }
  return ranking;
}

/**
 * "Newest first" ordering for Fresh picks: most recently surfaced first, where
 * an admin pin is dated by its pin time and a curated place by its newest
 * (specialist-guide) mention. Genuine dates (pins and guide publication dates)
 * sort before crawl-dated places, since a crawl date is not a "new" signal.
 * Ties keep the editorial rank. Places outside the ranking sort last.
 */
export function compareFreshNewest(a: FreshRankEntry | undefined, b: FreshRankEntry | undefined): number {
  if (!a || !b) return (a ? 0 : 1) - (b ? 0 : 1);
  const genuineA = a.reason === "admin" || a.dateKind === "published" ? 1 : 0;
  const genuineB = b.reason === "admin" || b.dateKind === "published" ? 1 : 0;
  if (genuineA !== genuineB) return genuineB - genuineA;
  const timeA = a.freshAt ?? Number.NEGATIVE_INFINITY;
  const timeB = b.freshAt ?? Number.NEGATIVE_INFINITY;
  if (timeA !== timeB) return timeB > timeA ? 1 : -1;
  return a.rank - b.rank;
}

/**
 * Undo one toggle: restores the pin for `key` to exactly how it was in
 * `before` (original pinnedAt and position) while keeping any other change
 * made to `current` since. Removes the pin if it did not exist before.
 */
export function restoreFreshPick(current: FreshPick[], before: FreshPick[], key: string): FreshPick[] {
  const without = current.filter((pick) => pick.key !== key);
  const index = before.findIndex((pick) => pick.key === key);
  if (index === -1) return without;
  // Re-insert after the nearest earlier neighbour that still exists, so the
  // pin returns to its old place even if other pins were added meanwhile.
  let insertAt = 0;
  for (let i = index - 1; i >= 0; i -= 1) {
    const at = without.findIndex((pick) => pick.key === before[i].key);
    if (at !== -1) {
      insertAt = at + 1;
      break;
    }
  }
  const restored = [...without];
  restored.splice(insertAt, 0, before[index]);
  return restored.slice(0, FRESH_PICK_MAX_PINS);
}
