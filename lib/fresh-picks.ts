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
 *    consensus but cannot qualify a place on their own.
 *
 * This is a list-membership and ordering rule for one filter. It does not
 * change scorer versions, Motkarta scores, hidden-gem gates or stored venue data.
 */

export const FRESH_PICK_TTL_DAYS = 45;
export const FRESH_PICK_MAX_PINS = 60;
export const FRESH_CURATED_WINDOW_DAYS = 120;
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
  sourceFacts?: Array<{ source?: string; capturedAt?: string }>;
  evidenceSources?: Array<{ name?: string; capturedAt?: string }>;
  scores?: { recommendation?: number };
};

export type FreshRankEntry = {
  rank: number;
  reason: "admin" | "curated";
  /** Newest curated-source capture time, or the pin time for admin picks. */
  freshAt: number | null;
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

/**
 * "Why this place appears" line for a Fresh picks card (DESIGN.md 3.3/17.3):
 * admin pins carry the Motkarta editorial label; curated places name the
 * source and when we last checked it. The date is our capture time, not the
 * guide's publish date, so it is worded as "checked", never "new".
 */
export function freshReasonLabel(entry: FreshRankEntry | undefined, lang: "sv" | "en"): string | null {
  if (!entry) return null;
  const date =
    entry.freshAt === null
      ? null
      : new Intl.DateTimeFormat(lang === "sv" ? "sv-SE" : "en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "Europe/Stockholm",
        }).format(new Date(entry.freshAt));
  if (entry.reason === "admin") {
    const label = lang === "sv" ? "Motkarta-redaktionen" : "Motkarta editors";
    return date ? `${label} · ${lang === "sv" ? "tipsat" : "picked"} ${date}` : label;
  }
  const source = curatedSourceLabel(entry.source) ?? entry.source;
  if (!source) return null;
  return date ? `${source} · ${lang === "sv" ? "kontrollerad" : "checked"} ${date}` : source;
}

function parseTime(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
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

export function curatedFreshness(place: FreshPickPlace): {
  freshAt: number | null;
  source?: string;
  premiumCount: number;
  sourceCount: number;
} {
  const mentions: Array<{ source: string; at: number | null }> = [
    ...(place.sourceFacts ?? []).map((fact) => ({ source: fact.source ?? "", at: parseTime(fact.capturedAt) })),
    ...(place.evidenceSources ?? []).map((source) => ({ source: source.name ?? "", at: parseTime(source.capturedAt) })),
    { source: place.sourceName ?? "", at: parseTime(place.lastUpdated) },
  ];
  const premium = new Set<string>();
  const all = new Set<string>();
  // Newest mention per tier. Broad listings are re-crawled in bulk, so their
  // dates only count when no specialist guide has mentioned the place.
  const newest: Record<"premium" | "broad", { at: number; source: string } | null> = { premium: null, broad: null };
  for (const mention of mentions) {
    const tier = curatedSourceTier(mention.source);
    if (!tier) continue;
    const name = mention.source.trim();
    all.add(name.toLowerCase());
    if (tier === "premium") premium.add(name.toLowerCase());
    const current = newest[tier];
    if (mention.at !== null && (!current || mention.at > current.at)) {
      newest[tier] = { at: mention.at, source: name };
    }
  }
  const fresh = premium.size > 0 ? newest.premium : newest.broad;
  return { freshAt: fresh?.at ?? null, source: fresh?.source, premiumCount: premium.size, sourceCount: all.size };
}

/**
 * Ranks the Fresh picks list. Admin pins come first (newest pin first); then
 * up to `limit` curated places: specialist-guide places before broad-only
 * ones, then by the day of their newest mention (specialist mentions only, when
 * they exist), number of premium sources, number of curated sources and
 * finally the existing recommendation score.
 */
export function rankFreshPicks<T extends FreshPickPlace>(
  places: T[],
  picks: FreshPick[],
  now: number,
  { limit = FRESH_CURATED_LIMIT, windowDays = FRESH_CURATED_WINDOW_DAYS }: { limit?: number; windowDays?: number } = {},
): Map<string, FreshRankEntry> {
  const ranking = new Map<string, FreshRankEntry>();
  const placeKeys = new Set(places.map((place) => freshPickKey(place)));

  const pins = activeFreshPicks(picks, now)
    .filter((pick) => placeKeys.has(pick.key))
    .sort((a, b) => (parseTime(b.pinnedAt) ?? 0) - (parseTime(a.pinnedAt) ?? 0));
  for (const pick of pins) {
    ranking.set(pick.key, { rank: ranking.size, reason: "admin", freshAt: parseTime(pick.pinnedAt) });
  }

  const cutoff = now - windowDays * DAY_MS;
  const curated = places
    .filter((place) => !ranking.has(freshPickKey(place)))
    .map((place) => ({ place, ...curatedFreshness(place) }))
    .filter((entry) => entry.freshAt !== null && entry.freshAt >= cutoff && entry.freshAt <= now + DAY_MS)
    .filter((entry) => entry.premiumCount >= 1 || entry.sourceCount >= 2)
    .sort((a, b) => {
      // Specialist-guide picks first ("the greatest"), then newest ("the latest").
      const tierA = a.premiumCount > 0 ? 1 : 0;
      const tierB = b.premiumCount > 0 ? 1 : 0;
      if (tierA !== tierB) return tierB - tierA;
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
      source: entry.source,
    });
  }
  return ranking;
}

/**
 * "Newest first" ordering for Fresh picks: most recently surfaced first, where
 * an admin pin is dated by its pin time and a curated place by its newest
 * (specialist-guide) mention. Ties keep the editorial rank. Places outside the
 * ranking sort last.
 */
export function compareFreshNewest(a: FreshRankEntry | undefined, b: FreshRankEntry | undefined): number {
  if (!a || !b) return (a ? 0 : 1) - (b ? 0 : 1);
  const timeA = a.freshAt ?? Number.NEGATIVE_INFINITY;
  const timeB = b.freshAt ?? Number.NEGATIVE_INFINITY;
  if (timeA !== timeB) return timeB > timeA ? 1 : -1;
  return a.rank - b.rank;
}
