import React, { useState } from "react";
import { Lightning, Check, Plus, X, CaretRight } from "@phosphor-icons/react";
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
import { FreshPlaceAdd } from "./FreshPlaceAdd";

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
export function FreshPicksPanel({ lang }: { lang: Language }) {
  return (
    <section className="fresh-picks-panel" aria-label={lang === "sv" ? "Om Färska tips" : "About Fresh picks"}>
      <p className="fresh-picks-intro">
        <Lightning size={14} weight="bold" aria-hidden="true" />
        <span>
          {lang === "sv"
            ? "Nyligen uppmärksammat av Michelin, White Guide, Husa Guide och Motkarta-redaktionen, från hundraåriga klassiker till nyöppnat."
            : "Recently recognised by Michelin, White Guide, Husa Guide and the Motkarta editors, from century-old classics to new openings."}
        </span>
      </p>
    </section>
  );
}

/** "Färskt tips" pill on a card or detail sheet; pairs with the source pills. */
export function FreshPickPill({ lang, onClick }: { lang: Language; onClick?: () => void }) {
  const content = (
    <>
      <Lightning size={11} weight="bold" aria-hidden="true" />
      {lang === "sv" ? "Färskt tips" : "Fresh pick"}
    </>
  );
  if (!onClick) return <span className="fresh-pick-pill">{content}</span>;
  return (
    <button
      type="button"
      className="fresh-pick-pill is-button"
      onClick={onClick}
      title={lang === "sv" ? "Visa alla Färska tips" : "Show all Fresh picks"}
    >
      {content}
      <CaretRight size={10} weight="bold" aria-hidden="true" />
    </button>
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
  onPlaceCreated,
}: {
  places: PlaceInput[];
  activePlace: PlaceInput | null;
  lang: Language;
  /** Adds an admin-created venue to the live catalog; enables "add a new place". */
  onPlaceCreated?: (place: PlaceInput) => void;
}) {
  const cms = useOptionalCms();
  const [selectedPlaceId, setSelectedPlaceId] = useState<number>(activePlace?.id ?? places[0]?.id ?? 0);
  const [addingName, setAddingName] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState("");
  if (!cms?.isCmsAdmin) return null;

  if (addingName !== null && onPlaceCreated) {
    return (
      <FreshPlaceAdd
        places={places}
        initialName={addingName}
        lang={lang}
        onCancel={() => setAddingName(null)}
        onPinExisting={(place) => {
          setSelectedPlaceId(place.id);
          if (!cms.isFreshPicked(place)) cms.toggleFreshPick(place);
          setAddingName(null);
        }}
        onCreated={(place) => {
          onPlaceCreated(place);
          cms.toggleFreshPick(place);
          setSelectedPlaceId(place.id);
          setAddingName(null);
        }}
      />
    );
  }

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
        onQueryChange={setLastQuery}
        onAddNew={onPlaceCreated ? (query) => setAddingName(query) : undefined}
        addNewLabel={(query) => (lang === "sv" ? `Lägg till "${query}" som nytt ställe` : `Add "${query}" as a new place`)}
      />
      {onPlaceCreated ? (
        <button type="button" className="fresh-pick-add-new" onClick={() => setAddingName(lastQuery.trim())}>
          <Plus size={14} weight="bold" aria-hidden="true" />
          {lang === "sv" ? "Finns inte på kartan? Lägg till nytt ställe" : "Not on the map? Add a new place"}
        </button>
      ) : null}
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
