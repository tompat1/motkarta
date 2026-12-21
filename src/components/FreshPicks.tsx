import React, { useMemo, useState } from "react";
import { Lightning, MagnifyingGlass, Plus, X, Check } from "@phosphor-icons/react";
import {
  FRESH_PICK_TTL_DAYS,
  activeFreshPicks,
  freshPickExpiresAt,
  freshPickKey,
  type FreshPick,
  type FreshRankEntry,
} from "../../lib/fresh-picks";
import type { Language } from "../app/shared";
import { normalizeSearchKey } from "../app/place-filtering";
import { useCms, useOptionalCms } from "../app/cms";

type PickablePlace = { id: number; idNamespace?: string; name: string; area?: string };

const DAY_MS = 86_400_000;

/**
 * One-tap admin control: adds or removes a place from Fresh picks.
 * Renders nothing for visitors who are not signed in as admin.
 */
export function FreshPickToggle({
  place,
  lang,
  className = "",
}: {
  place: PickablePlace;
  lang: Language;
  className?: string;
}) {
  const cms = useOptionalCms();
  if (!cms?.isCmsAdmin) return null;
  const { isFreshPicked, toggleFreshPick } = cms;
  const picked = isFreshPicked(place);
  return (
    <button
      type="button"
      className={`fresh-pick-toggle ${picked ? "is-picked" : ""} ${className}`.trim()}
      aria-pressed={picked}
      onClick={() => toggleFreshPick(place)}
      title={
        picked
          ? lang === "sv" ? "Ta bort från Färska tips" : "Remove from Fresh picks"
          : lang === "sv" ? `Snabbspåra till Färska tips i ${FRESH_PICK_TTL_DAYS} dagar` : `Fast-track to Fresh picks for ${FRESH_PICK_TTL_DAYS} days`
      }
    >
      {picked ? <Check size={14} weight="bold" aria-hidden="true" /> : <Lightning size={14} weight="bold" aria-hidden="true" />}
      {picked
        ? lang === "sv" ? "I Färska tips" : "In Fresh picks"
        : lang === "sv" ? "Snabbspåra" : "Fast-track"}
    </button>
  );
}

function daysLeft(pick: FreshPick, now: number) {
  return Math.max(0, Math.ceil((freshPickExpiresAt(pick) - now) / DAY_MS));
}

/**
 * Header for the Fresh picks list. Visitors see what the list means; admins
 * additionally get a quick-add search and the current fast-track queue.
 */
export function FreshPicksPanel({
  places,
  ranking,
  lang,
}: {
  places: PickablePlace[];
  ranking: ReadonlyMap<string, FreshRankEntry>;
  lang: Language;
}) {
  const { isCmsAdmin, freshPicks, toggleFreshPick } = useCms();
  const [query, setQuery] = useState("");
  const now = Date.now();
  const pins = activeFreshPicks(freshPicks, now);
  const curatedCount = useMemo(
    () => [...ranking.values()].filter((entry) => entry.reason === "curated").length,
    [ranking],
  );

  const suggestions = useMemo(() => {
    const needle = normalizeSearchKey(query);
    if (needle.length < 2) return [];
    const pinned = new Set(freshPicks.map((pick) => pick.key));
    const starts: PickablePlace[] = [];
    const contains: PickablePlace[] = [];
    for (const place of places) {
      if (pinned.has(freshPickKey(place))) continue;
      const key = normalizeSearchKey(place.name);
      if (key.startsWith(needle)) starts.push(place);
      else if (key.includes(needle)) contains.push(place);
      if (starts.length >= 6) break;
    }
    return [...starts, ...contains].slice(0, 6);
  }, [places, freshPicks, query]);

  const addPick = (place: PickablePlace) => {
    toggleFreshPick(place);
    setQuery("");
  };

  return (
    <section className="fresh-picks-panel" aria-label={lang === "sv" ? "Om Färska tips" : "About Fresh picks"}>
      <p className="fresh-picks-intro">
        <Lightning size={14} weight="bold" aria-hidden="true" />
        <span>
          {lang === "sv"
            ? "Nya och intressanta ställen som våra kurerade källor lyft nyligen, som Michelin, White Guide och Husa & Orr, plus redaktionens egna snabbspår."
            : "New and interesting places our curated sources highlighted recently, such as Michelin, White Guide and Husa & Orr, plus our editors' fast-tracks."}
        </span>
      </p>

      {isCmsAdmin ? (
        <div className="fresh-picks-admin">
          <div className="fresh-picks-admin-head">
            <strong>{lang === "sv" ? "Snabbspåra" : "Fast-track"}</strong>
            <span>
              {lang === "sv"
                ? `${pins.length} snabbspår · ${curatedCount} från källor · gäller ${FRESH_PICK_TTL_DAYS} dagar`
                : `${pins.length} fast-tracked · ${curatedCount} from sources · lasts ${FRESH_PICK_TTL_DAYS} days`}
            </span>
          </div>
          <div className="fresh-picks-search">
            <MagnifyingGlass size={14} weight="bold" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && suggestions[0]) {
                  event.preventDefault();
                  addPick(suggestions[0]);
                }
                if (event.key === "Escape") setQuery("");
              }}
              placeholder={lang === "sv" ? "Sök ställe att lägga till…" : "Search a place to add…"}
              aria-label={lang === "sv" ? "Sök ställe att snabbspåra" : "Search a place to fast-track"}
            />
          </div>
          {suggestions.length > 0 ? (
            <ul className="fresh-picks-suggestions" role="listbox">
              {suggestions.map((place) => (
                <li key={freshPickKey(place)}>
                  <button type="button" onClick={() => addPick(place)}>
                    <Plus size={13} weight="bold" aria-hidden="true" />
                    <span>{place.name}</span>
                    {place.area ? <em>{place.area}</em> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {pins.length > 0 ? (
            <ul className="fresh-picks-pins">
              {pins.map((pick) => (
                <li key={pick.key}>
                  <span>{pick.name}</span>
                  <em>{lang === "sv" ? `${daysLeft(pick, now)} d kvar` : `${daysLeft(pick, now)} d left`}</em>
                  <button
                    type="button"
                    onClick={() => toggleFreshPick(pick)}
                    aria-label={lang === "sv" ? `Ta bort ${pick.name}` : `Remove ${pick.name}`}
                  >
                    <X size={12} weight="bold" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="fresh-picks-empty">
              {lang === "sv"
                ? "Inga snabbspår ännu. Sök ovan eller tryck ⚡ Snabbspåra på ett ställes kort."
                : "No fast-tracks yet. Search above or tap ⚡ Fast-track on any place card."}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
