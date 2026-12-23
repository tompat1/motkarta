import React, { useEffect, useRef, useState } from "react";
import { FreshPickPill } from "./FreshPicks";
import { LIST_SCROLL_BATCH_SIZE } from "../app/map-bounds";
import {
  MapPin,
  BookmarkSimple,
  Sparkle,
  ThumbsUp,
  ThumbsDown,
  Clock,
  CurrencyCircleDollar,
  WifiHigh,
} from "@phosphor-icons/react";
import type { ScoredPlace } from "../../lib/scoring";
import type { Language } from "../app/shared";
import { DUMMY_PLACE_IMAGE_ON_DARK_URL, fetchPlacePhotos } from "../../lib/lazy-media";
import { formatDistance, distanceFromPoint, hasCoordinates } from "../app/shared";
import { PlaceFeedbackModal } from "./PlaceFeedbackModal";
import { openingHoursFact, priceFact, wifiFact } from "../app/place-card-facts";
import {
  formatTransitDistance,
  formatTransitModesLabel,
  getNearestTransit,
  primaryTransitModeStyle,
  type SelectedTransitStation,
} from "../app/transit-format";
import { getPlaceVerifiedSources } from "../app/verified-sources";
import { VerifiedSourceBadgeList } from "./VerifiedSourceBadge";

import { firstAvailablePhoto } from "../../lib/photo-loading";

interface MobilePlaceCardListProps {
  places: ScoredPlace[];
  activePlace: ScoredPlace | null;
  savedPlaceIds: number[];
  likedPlaceIds: number[];
  userLocation?: { latitude: number; longitude: number } | null;
  selectedTransitStation?: SelectedTransitStation | null;
  lang: Language;
  onSelectPlace: (place: ScoredPlace) => void;
  onToggleSave: (id: number) => void;
  onResetFilters?: () => void;
  /** "Why this place appears" line; replaces the source badges when present. */
  reasonFor?: (place: ScoredPlace) => string | null;
  /** Shows the "Färskt tips" pill outside the Fresh view. */
  isFreshPick?: (place: ScoredPlace) => boolean;
}

export function MobilePlaceCardList({
  places,
  activePlace,
  savedPlaceIds,
  likedPlaceIds,
  userLocation,
  selectedTransitStation,
  lang,
  onSelectPlace,
  onToggleSave,
  onResetFilters,
  reasonFor,
  isFreshPick,
}: MobilePlaceCardListProps) {
  const [photoMap, setPhotoMap] = useState<Record<number, string | null>>({});
  const listRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const loadedPhotos = useRef(new Map<number, string | null>());
  const [feedbackTarget, setFeedbackTarget] = useState<{ id: number; name: string; type: "up" | "down" } | null>(null);
  const [visibleCount, setVisibleCount] = useState(LIST_SCROLL_BATCH_SIZE);

  useEffect(() => {
    setVisibleCount(LIST_SCROLL_BATCH_SIZE);
  }, [places]);

  const visiblePlaces = places.slice(0, visibleCount);
  const hasMorePlaces = visibleCount < places.length;

  useEffect(() => {
    if (!hasMorePlaces) {
      return;
    }

    const sentinel = loadMoreRef.current;
    if (!sentinel || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) {
          return;
        }
        setVisibleCount((current) => Math.min(current + LIST_SCROLL_BATCH_SIZE, places.length));
      },
      { rootMargin: "500px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMorePlaces, places.length, visibleCount]);

  useEffect(() => {
    const controller = new AbortController();
    const byId = new Map(visiblePlaces.map((place) => [String(place.id), place]));
    const load = async (element: Element) => {
      const place = byId.get(element.getAttribute("data-place-id") ?? "");
      if (!place || loadedPhotos.current.has(place.id)) return;
      const photos = await fetchPlacePhotos(place);
      const photo = await firstAvailablePhoto(photos, controller.signal);
      if (!controller.signal.aborted) {
        loadedPhotos.current.set(place.id, photo?.url ?? null);
        setPhotoMap((previous) => ({ ...previous, [place.id]: photo?.url ?? null }));
      }
    };
    const cards = listRef.current?.querySelectorAll("[data-place-id]") ?? [];
    if (typeof IntersectionObserver === "undefined") {
      cards.forEach((card) => { void load(card); });
      return () => controller.abort();
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        void load(entry.target);
      });
    }, { rootMargin: "300px" });
    cards.forEach((card) => observer.observe(card));
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [visiblePlaces]);

  if (places.length === 0) {
    return (
      <div className="mobile-list-empty-state">
        <Sparkle size={32} weight="bold" style={{ color: "var(--color-water)" }} />
        <h3>{lang === "sv" ? "Inga ställen matchar dina filter" : "No places match your filters"}</h3>
        <p>{lang === "sv" ? "Prova att justera eller återställa dina valda filter." : "Try adjusting or clearing your chosen filters."}</p>
        {onResetFilters ? (
          <button
            type="button"
            className="mobile-list-empty-reset-btn"
            onClick={onResetFilters}
          >
            {lang === "sv" ? "Visa alla ställen" : "Show all places"}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mobile-place-card-list" ref={listRef}>
      {visiblePlaces.map((place) => {
        const isSaved = savedPlaceIds.includes(place.id);
        const isLiked = likedPlaceIds.includes(place.id);
        const isActive = activePlace?.id === place.id;
        const photoUrl = photoMap[place.id] || null;

        const distanceAnchor = selectedTransitStation ?? userLocation;
        const distanceMeters =
          distanceAnchor && hasCoordinates(place)
            ? distanceFromPoint(place, distanceAnchor)
            : null;

        const borough = place.area && place.area !== "Stockholm" ? place.area : "";
        const addressText = place.address
          ? (borough && !place.address.toLowerCase().includes(borough.toLowerCase())
              ? `${place.address}, ${borough}`
              : place.address)
          : borough
            ? `Stockholm, ${borough}`
            : "Stockholm";

        return (
          <article
            key={place.id}
            data-place-id={place.id}
            className={`mobile-photo-card ${isActive ? "is-active-card" : ""}`}
            onClick={() => onSelectPlace(place)}
          >
            <div
              className={`mobile-photo-card-bg ${!photoUrl ? "mobile-photo-card-no-photo" : ""}`}
              style={photoUrl ? { backgroundImage: `url(${photoUrl})` } : undefined}
            >
              {!photoUrl ? (
                <img
                  src={DUMMY_PLACE_IMAGE_ON_DARK_URL}
                  alt=""
                  className="mobile-photo-card-dummy-logo"
                  aria-hidden="true"
                />
              ) : null}
              <div className="mobile-photo-card-gradient" />

              {/* Action Button Top Right: Bookmark */}
              <div style={{ position: "absolute", top: "12px", right: "12px", zIndex: 5 }}>
                <button
                  type="button"
                  className={`mobile-card-save-btn ${isSaved ? "is-saved" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleSave(place.id);
                  }}
                  aria-label={isSaved ? "Saved" : "Save"}
                  style={{ position: "relative", top: 0, right: 0 }}
                >
                  <BookmarkSimple
                    size={20}
                    weight={isSaved ? "fill" : "bold"}
                    style={{ color: isSaved ? "#2563EB" : "#ffffff" }}
                  />
                </button>
              </div>

              {/* Action Buttons Lower Right: Thumbs Up & Thumbs Down */}
              <div style={{ position: "absolute", bottom: "12px", right: "12px", display: "flex", alignItems: "center", gap: "8px", zIndex: 5 }}>
                <button
                  type="button"
                  className={`mobile-card-feedback-btn mobile-card-feedback-btn-up ${isLiked ? "is-used" : ""}`}
                  disabled={isLiked}
                  aria-pressed={isLiked}
                  onClick={(e) => {
                    e.stopPropagation();
                    setFeedbackTarget({ id: place.id, name: place.name, type: "up" });
                  }}
                  title={isLiked
                    ? lang === "sv" ? "Du har redan gillat stället" : "You already liked this place"
                    : lang === "sv" ? "Hjälpsam / Bra ställe" : "Helpful / Good place"}
                >
                  <ThumbsUp size={18} weight={isLiked ? "fill" : "bold"} />
                </button>

                <button
                  type="button"
                  className="mobile-card-feedback-btn mobile-card-feedback-btn-down"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFeedbackTarget({ id: place.id, name: place.name, type: "down" });
                  }}
                  title={lang === "sv" ? "Inte bra / Felaktig info" : "Not good / Wrong info"}
                >
                  <ThumbsDown size={18} weight="bold" />
                </button>
              </div>

              {/* Card Meta & Title */}
              <div className="mobile-photo-card-content">
                {(() => {
                  const reason = reasonFor?.(place);
                  if (reason) return <p className="mobile-photo-card-fresh-reason">{reason}</p>;
                  const verifiedSources = getPlaceVerifiedSources(place);
                  const fresh = isFreshPick?.(place) ?? false;
                  if (verifiedSources.length === 0 && !fresh) return null;
                  return (
                    <div className="mobile-photo-card-pills">
                      {fresh ? <FreshPickPill lang={lang} /> : null}
                      {verifiedSources.length > 0 ? (
                        <VerifiedSourceBadgeList sources={verifiedSources} lang={lang} maxVisible={fresh ? 1 : 2} variant="pill" countChip interactive={false} />
                      ) : null}
                    </div>
                  );
                })()}
                <h2 className="mobile-photo-card-title">{place.name}</h2>
                <div className="mobile-photo-card-facts" aria-label={lang === "sv" ? "Platsfakta" : "Place facts"}>
                  {(() => {
                    const hours = openingHoursFact(place, lang);
                    const price = priceFact(place, lang);
                    const wifi = wifiFact(place, lang);
                    const nearestStation = getNearestTransit(place, 1)[0];
                    const stationStyle = nearestStation ? primaryTransitModeStyle(nearestStation.modes) : null;
                    return (
                      <>
                        <span className={hours.isPlaceholder ? "is-placeholder" : ""} title={hours.title}>
                          <Clock size={13} weight="bold" aria-hidden="true" />
                          <span>{hours.label}</span>
                        </span>
                        <span className={price.isPlaceholder ? "is-placeholder" : ""} title={price.title}>
                          <CurrencyCircleDollar size={13} weight="bold" aria-hidden="true" />
                          <span>{price.label}</span>
                        </span>
                        <span className={wifi.isPlaceholder ? "is-placeholder" : ""} title={wifi.title}>
                          <WifiHigh size={13} weight="bold" aria-hidden="true" />
                          <span>{wifi.label}</span>
                        </span>
                        {nearestStation && stationStyle ? (
                          <span
                            title={`${nearestStation.name} (${formatTransitModesLabel(nearestStation.modes, lang)}, ${formatTransitDistance(nearestStation.distanceM)})`}
                          >
                            <b
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                width: "13px",
                                height: "13px",
                                borderRadius: "3px",
                                background: stationStyle.color,
                                color: "#fff",
                                fontSize: "9px",
                                fontWeight: 800,
                                lineHeight: 1,
                              }}
                              aria-hidden="true"
                            >
                              {stationStyle.code}
                            </b>
                            <span>{nearestStation.name} · {formatTransitDistance(nearestStation.distanceM)}</span>
                          </span>
                        ) : null}
                      </>
                    );
                  })()}
                </div>
                <div className="mobile-photo-card-meta">
                  <MapPin size={14} weight="fill" className="meta-pin-icon" />
                  <span>
                    {distanceMeters !== null
                      ? `${formatDistance(distanceMeters, lang)} • ${addressText}`
                      : addressText}
                  </span>
                </div>
              </div>
            </div>
          </article>
        );
      })}

      {hasMorePlaces ? (
        <div
          ref={loadMoreRef}
          className="mobile-list-load-sentinel"
          aria-hidden="true"
        />
      ) : null}

      <PlaceFeedbackModal
        isOpen={Boolean(feedbackTarget)}
        targetId={feedbackTarget?.id ?? 0}
        targetName={feedbackTarget?.name ?? ""}
        initialType={feedbackTarget?.type ?? "up"}
        lang={lang}
        onClose={() => setFeedbackTarget(null)}
      />
    </div>
  );
}
