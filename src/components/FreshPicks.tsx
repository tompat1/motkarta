import React, { useState } from "react";
import { Lightning, Check, X } from "@phosphor-icons/react";
import {
  FRESH_PICK_TTL_DAYS,
  activeFreshPicks,
  freshPickExpiresAt,
  type FreshPick,
} from "../../lib/fresh-picks";
import type { PlaceInput } from "../../lib/scoring";
import type { Language } from "../app/shared";
import { useOptionalCms } from "../app/cms";
import { SearchablePlaceSelect } from "./SearchablePlaceSelect";

type PickablePlace = { id: number; idNamespace?: string; name: string };

const DAY_MS = 86_400_000;

/**
 * Quiet one-tap admin control on the place sheet: adds or removes the place
 * from Fresh picks. Renders nothing for visitors who are not signed in as admin.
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
  const picked = cms.isFreshPicked(place);
  return (
    <button
      type="button"
      className={`fresh-pick-toggle ${picked ? "is-picked" : ""} ${className}`.trim()}
      aria-pressed={picked}
      onClick={() => cms.toggleFreshPick(place)}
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

/** Visitor-facing explainer shown above the Fresh picks list. */
export function FreshPicksPanel({ lang, onShowAll }: { lang: Language; onShowAll?: () => void }) {
  return (
    <section className="fresh-picks-panel" aria-label={lang === "sv" ? "Om Färska tips" : "About Fresh picks"}>
      <p className="fresh-picks-intro">
        <Lightning size={14} weight="bold" aria-hidden="true" />
        <span>
          {lang === "sv"
            ? "Det senaste från specialistguider som Michelin, White Guide och Husa Guide, plus tips från Motkarta-redaktionen."
            : "The latest from specialist guides such as Michelin, White Guide and Husa Guide, plus picks from the Motkarta editors."}
        </span>
      </p>
      {onShowAll ? (
        <button type="button" className="fresh-picks-show-all" onClick={onShowAll}>
          {lang === "sv" ? "Visa alla ställen" : "Show all places"}
        </button>
      ) : null}
    </section>
  );
}

/**
 * Admin fast-track manager, opened from the + contribute menu. Pick a place
 * (preset to the place being viewed), pin it, and tidy the current pins. The
 * modal stays open after each pin so several places can be added in a row.
 */
export function FreshPickManager({
  places,
  activePlace,
  lang,
}: {
  places: PlaceInput[];
  activePlace: PlaceInput | null;
  lang: Language;
}) {
  const cms = useOptionalCms();
  const [selectedPlaceId, setSelectedPlaceId] = useState<number>(activePlace?.id ?? places[0]?.id ?? 0);
  if (!cms?.isCmsAdmin) return null;

  const now = Date.now();
  const pins = activeFreshPicks(cms.freshPicks, now);
  const selected =
    (activePlace && activePlace.id === selectedPlaceId ? activePlace : null) ??
    places.find((place) => place.id === selectedPlaceId) ??
    null;
  const selectedPicked = selected ? cms.isFreshPicked(selected) : false;

  return (
    <form
      className="superpower-form fresh-pick-manager"
      onSubmit={(event) => {
        event.preventDefault();
        if (selected) cms.toggleFreshPick(selected);
      }}
    >
      <SearchablePlaceSelect
        places={places}
        selectedPlaceId={selectedPlaceId}
        onSelectPlace={setSelectedPlaceId}
        lang={lang}
        label={lang === "sv" ? "Välj ställe" : "Select place"}
        required
      />
      <button type="submit" className="superpower-submit-btn" disabled={!selected}>
        {selectedPicked ? <X size={16} weight="bold" aria-hidden="true" /> : <Lightning size={16} weight="bold" aria-hidden="true" />}
        {selectedPicked
          ? lang === "sv" ? "Ta bort från Färska tips" : "Remove from Fresh picks"
          : lang === "sv" ? `Snabbspåra i ${FRESH_PICK_TTL_DAYS} dagar` : `Fast-track for ${FRESH_PICK_TTL_DAYS} days`}
      </button>

      <section className="fresh-pick-manager-pins" aria-label={lang === "sv" ? "Snabbspårade ställen" : "Fast-tracked places"}>
        <h4>
          {lang === "sv" ? "Snabbspårade nu" : "Fast-tracked now"} <span>{pins.length}</span>
        </h4>
        {pins.length > 0 ? (
          <ul className="fresh-picks-pins">
            {pins.map((pick) => (
              <li key={pick.key}>
                <span>{pick.name}</span>
                <em>{lang === "sv" ? `${daysLeft(pick, now)} d kvar` : `${daysLeft(pick, now)} d left`}</em>
                <button
                  type="button"
                  onClick={() => cms.toggleFreshPick(pick)}
                  aria-label={lang === "sv" ? `Ta bort ${pick.name}` : `Remove ${pick.name}`}
                >
                  <X size={12} weight="bold" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="fresh-picks-empty">
            {lang === "sv" ? "Inga snabbspår ännu. Välj ett ställe ovan." : "Nothing fast-tracked yet. Pick a place above."}
          </p>
        )}
      </section>
    </form>
  );
}
