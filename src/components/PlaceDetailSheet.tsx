import { priceDisplay } from "../../lib/price-display";
import { firstAvailablePhoto } from "../../lib/photo-loading";
import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  BookmarkSimple,
  House,
  UsersThree,
  Prohibit,
  MapPin,
  Star,
  ShieldCheck,
  Compass,
  ArrowSquareOut,
  NavigationArrow,
  Check,
  PawPrint,
  ThumbsUp,
  ThumbsDown,
  Sparkle,
  Clock,
  CurrencyCircleDollar,
} from "@phosphor-icons/react";
import type { ScoredPlace } from "../../lib/scoring";
import type { Language } from "../app/shared";
import { getPlaceVerifiedSources } from "../app/verified-sources";
import {
  formatTransitDistance,
  formatTransitModesLabel,
  getNearestTransit,
  primaryTransitModeStyle,
} from "../app/transit-format";
import { VerifiedSourceBadgeList } from "./VerifiedSourceBadge";
import { heroImageStyle } from "../../lib/photo-hero-frame";
import { fetchPlacePhotos, type PlacePhoto } from "../../lib/lazy-media";
import { cuisineLabel, cuisineParts, formatDistance, distanceFromPoint, isInternalDiagnosticNote } from "../app/shared";
import { LazyPlaceMediaDrawer } from "./LazyPlaceMediaDrawer";
import { PlaceFeedbackModal } from "./PlaceFeedbackModal";
import { MotkartaScoreWidget } from "./MotkartaScoreWidget";
import { FreshPickPill, FreshPickToggle } from "./FreshPicks";
import { buildDirectionsUrl } from "../../lib/map-links";

const DUMMY_PLACE_IMAGE_URL = "/motkarta_drop_divided_black_red.svg";

interface PlaceDetailSheetProps {
  place: ScoredPlace;
  isOpen: boolean;
  isSaved: boolean;
  isLiked: boolean;
  userRating: number;
  userLocation?: { latitude: number; longitude: number } | null;
  lang: Language;
  /** In Fresh picks right now: shows the "Färskt tips" pill. */
  isFreshPick?: boolean;
  onClose: () => void;
  onToggleSave: (id: number) => void;
  onRatePlace: (id: number, rating: number) => void;
  onViewOnMap: (place: ScoredPlace) => void;
  isAlreadyOnMap?: boolean;
  onGetDirections?: (place: ScoredPlace) => void;
  activeCuisine?: string;
  onFilterByCuisine?: (cuisine: string) => void;
}

export function PlaceDetailSheet({
  place,
  isOpen,
  isSaved,
  isLiked,
  userRating,
  userLocation,
  lang,
  isFreshPick = false,
  onClose,
  onToggleSave,
  onRatePlace,
  onViewOnMap,
  isAlreadyOnMap = false,
  onGetDirections,
  activeCuisine,
  onFilterByCuisine,
}: PlaceDetailSheetProps) {
  const [photos, setPhotos] = useState<PlacePhoto[]>([]);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [feedbackType, setFeedbackType] = useState<"up" | "down" | null>(null);
  const [isNominateModalOpen, setIsNominateModalOpen] = useState(false);
  const [isUserNominated, setIsUserNominated] = useState(false);

  useEffect(() => {
    if (!place) return;
    try {
      const raw = localStorage.getItem("motkarta_user_nominated_gems");
      if (raw) {
        const list = JSON.parse(raw);
        const found = Array.isArray(list) && list.some((item: { targetId: number | string }) => item.targetId === place.id);
        setIsUserNominated(found);
      } else {
        setIsUserNominated(false);
      }
    } catch {
      setIsUserNominated(false);
    }
  }, [place?.id]);

  useEffect(() => {
    const controller = new AbortController();
    setPhotos([]);
    setActivePhotoIndex(0);
    if (place) {
      void fetchPlacePhotos(place).then(async (fetched) => {
        const available = await firstAvailablePhoto(fetched, controller.signal);
        if (!controller.signal.aborted && available) {
          const index = fetched.findIndex((photo) => photo.id === available.id);
          setPhotos(fetched.map((photo, position) => position === index ? available : photo));
          setActivePhotoIndex(index);
        }
      });
    }
    return () => controller.abort();
  }, [place?.id]);

  useEffect(() => {
    const handlePhotoAdded = (e: Event) => {
      const customEvent = e as CustomEvent<{ placeId: number }>;
      if (place && customEvent.detail?.placeId === place.id) {
        void fetchPlacePhotos(place).then(async (fetched) => {
          if (fetched.length > 0) {
            setPhotos(fetched);
            setActivePhotoIndex(0);
          }
        });
      }
    };

    window.addEventListener("motkarta:photo_added", handlePhotoAdded);
    return () => {
      window.removeEventListener("motkarta:photo_added", handlePhotoAdded);
    };
  }, [place?.id]);

  if (!isOpen || !place) return null;

  // Subtitle tags: AREA • CUISINE / KIND • INDEPENDENT
  const cuisines = cuisineParts(place);
  const areaLabel = (place.area || "Stockholm").toUpperCase();
  const independentLabel = lang === "sv" ? "OBEROENDE" : "INDEPENDENT";
  const primaryTag = place.cuisine ? place.cuisine.toUpperCase() : place.kind.toUpperCase();
  const subtitle = `${areaLabel} • ${primaryTag} • ${independentLabel}`;

  const distanceMeters =
    userLocation && place.latitude && place.longitude
      ? distanceFromPoint(place, userLocation)
      : null;
  const directionsUrl = buildDirectionsUrl(place);
  const activePhoto = photos[activePhotoIndex] ?? null;

  return (
    <div className="place-detail-sheet-overlay" role="dialog" aria-modal="true" aria-label={place.name}>
      <article className="place-detail-sheet">
        {/* Top App Bar */}
        <header className="place-detail-topbar">
          <button
            type="button"
            className="place-detail-back-btn"
            onClick={onClose}
            aria-label={lang === "sv" ? "Tillbaka" : "Back"}
          >
            <ArrowLeft size={22} weight="bold" />
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              className={`place-detail-feedback-btn place-detail-feedback-btn-up ${isLiked ? "is-used" : ""}`}
              disabled={isLiked}
              aria-pressed={isLiked}
              onClick={() => setFeedbackType("up")}
              style={{
                background: isLiked ? "#d1d5db" : "var(--color-paper, #f8fafc)",
                border: "1px solid var(--color-mist, #e2e8f0)",
                borderRadius: "50%",
                width: "40px",
                height: "40px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: isLiked ? "default" : "pointer",
              }}
              title={isLiked
                ? lang === "sv" ? "Du har redan gillat stället" : "You already liked this place"
                : lang === "sv" ? "Hjälpsam / Bra ställe" : "Helpful / Good place"}
            >
              <ThumbsUp size={20} weight={isLiked ? "fill" : "bold"} style={{ color: isLiked ? "#6b7280" : "#166534" }} />
            </button>

            <button
              type="button"
              onClick={() => setFeedbackType("down")}
              style={{
                background: "var(--color-paper, #f8fafc)",
                border: "1px solid var(--color-mist, #e2e8f0)",
                borderRadius: "50%",
                width: "40px",
                height: "40px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
              title={lang === "sv" ? "Inte bra / Felaktig info" : "Not good / Wrong info"}
            >
              <ThumbsDown size={20} weight="bold" style={{ color: "#991b1b" }} />
            </button>

            <button
              type="button"
              className={`place-detail-bookmark-btn ${isSaved ? "is-saved" : ""}`}
              onClick={() => onToggleSave(place.id)}
              aria-label={isSaved ? (lang === "sv" ? "Ta bort bokmärke" : "Remove bookmark") : (lang === "sv" ? "Spara ställe" : "Save place")}
            >
              <BookmarkSimple
                size={24}
                weight={isSaved ? "fill" : "bold"}
                style={{ color: isSaved ? "var(--color-water)" : "var(--color-ink)" }}
              />
            </button>
          </div>
        </header>

        {/* Scrollable Editorial Content */}
        <div className="place-detail-body">
          {/* Main Title & Subtitle */}
          <div className="place-detail-identity">
            <h1 className="place-detail-title">{place.name}</h1>
            {cuisines.length > 0 && onFilterByCuisine ? (
              <p className="place-detail-subtitle">
                <span>{areaLabel} • </span>
                {cuisines.map((c, index) => {
                  const label = cuisineLabel(c, lang);
                  const isActiveCuisine = activeCuisine === c;
                  return (
                    <React.Fragment key={c}>
                      {index > 0 ? <span aria-hidden="true"> · </span> : null}
                      <button
                        type="button"
                        className={`place-detail-cuisine-btn ${isActiveCuisine ? "is-active" : ""}`}
                        aria-pressed={isActiveCuisine}
                        onClick={() => onFilterByCuisine(c)}
                        title={lang === "sv" ? `Filtrera listan på ${label}` : `Filter list by ${label}`}
                      >
                        {label}
                      </button>
                    </React.Fragment>
                  );
                })}
                <span> • {independentLabel}</span>
              </p>
            ) : (
              <p className="place-detail-subtitle">{subtitle}</p>
            )}

            {/* Verified Proven Sources Badges */}
            {(() => {
              const verifiedSources = getPlaceVerifiedSources(place);
              if (verifiedSources.length === 0) return null;
              return (
                <div style={{ marginTop: "12px", marginBottom: "8px" }}>
                  <div style={{ fontFamily: "var(--font-mono)", fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--color-water, #2563eb)", marginBottom: "6px" }}>
                    {lang === "sv" ? "Utvald av oberoende källor" : "Selected by independent sources"}
                  </div>
                  <VerifiedSourceBadgeList sources={verifiedSources} lang={lang} variant="detail" />
                </div>
              );
            })()}

            {/* Hidden Gem Status Badge / Community Nomination */}
            <div style={{ marginTop: "10px", display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
              {place.is_hidden_gem ? (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    background: "#fef3c7",
                    color: "#92400e",
                    border: "1px solid #fde68a",
                    padding: "4px 10px",
                    borderRadius: "999px",
                    fontSize: "12px",
                    fontWeight: 700,
                  }}
                  title={lang === "sv" ? "Officiellt verifierad dold pärla enligt Motkartas 5 beviskrav" : "Officially verified hidden gem passing Motkarta's 5 evidence gates"}
                >
                  <Sparkle size={14} weight="fill" style={{ color: "#d97706" }} />
                  {lang === "sv" ? "Verifierad dold pärla" : "Verified hidden gem"}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsNominateModalOpen(true)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    background: isUserNominated ? "#fef3c7" : "var(--color-paper, #f8fafc)",
                    color: isUserNominated ? "#92400e" : "var(--color-ink, #0f172a)",
                    border: isUserNominated ? "1px solid #fde68a" : "1px solid var(--color-mist, #e2e8f0)",
                    padding: "5px 12px",
                    borderRadius: "999px",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                  title={lang === "sv" ? "Tipsa redaktionen om att denna plats är en dold pärla" : "Nominate this place as a hidden gem"}
                >
                  <Sparkle size={14} weight={isUserNominated ? "fill" : "bold"} style={{ color: isUserNominated ? "#d97706" : "var(--color-water, #2563eb)" }} />
                  {isUserNominated
                    ? (lang === "sv" ? "Nominerad av dig" : "Nominated by you")
                    : (lang === "sv" ? "Tipsa som dold pärla" : "Nominate as hidden gem")}
                </button>
              )}

              {/* Price Tier Badge */}
              {(() => {
                const price = priceDisplay(place.priceSEK);
                if (!price) return null;
                return (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      background: "var(--color-paper, #f8fafc)",
                      color: "var(--color-ink, #0f172a)",
                      border: "1px solid var(--color-mist, #e2e8f0)",
                      padding: "4px 10px",
                      borderRadius: "999px",
                      fontSize: "12px",
                      fontWeight: 600,
                    }}
                    title={`${lang === "sv" ? "Prisnivå" : "Price tier"} ${price.symbol}${price.amount ? ` (${price.amount})` : ""}`}
                  >
                    <CurrencyCircleDollar size={15} weight="bold" style={{ color: "var(--color-water, #2563eb)" }} />
                    <strong>{price.symbol}</strong>
                    {price.amount ? <span style={{ color: "var(--color-slate, #64748b)" }}>· {price.amount}</span> : null}
                  </span>
                );
              })()}
            </div>
            {isFreshPick ? <div className="place-detail-fresh-pill"><FreshPickPill lang={lang} /></div> : null}
            <FreshPickToggle place={place} lang={lang} className="place-detail-fresh-pick" />
          </div>

          <hr className="place-detail-divider" />

          <div className={`place-detail-photo-container ${!activePhoto ? "place-detail-photo-container-dummy" : ""}`}>
            <img
              src={activePhoto?.url ?? DUMMY_PLACE_IMAGE_URL}
              alt={activePhoto?.caption || place.name}
              className={`place-detail-hero-photo ${!activePhoto ? "place-detail-hero-photo-dummy" : ""}`}
              style={activePhoto ? heroImageStyle(activePhoto) : undefined}
              loading="eager"
              onError={(event) => {
                event.currentTarget.src = DUMMY_PLACE_IMAGE_URL;
                event.currentTarget.classList.add("place-detail-hero-photo-dummy");
              }}
            />
            {photos.length > 1 ? (
              <div className="place-detail-photo-dots">
                {photos.map((_: PlacePhoto, idx: number) => (
                  <button
                    key={idx}
                    type="button"
                    className={`photo-dot ${idx === activePhotoIndex ? "is-active" : ""}`}
                    onClick={() => setActivePhotoIndex(idx)}
                    aria-label={`Photo ${idx + 1}`}
                  />
                ))}
              </div>
            ) : null}
          </div>

          {/* Motkarta Score Breakdown */}
          {place.scores ? (
            <MotkartaScoreWidget
              scores={place.scores}
              overallScore={place.scores.recommendation}
              lang={lang}
            />
          ) : null}

          {/* "Varför den syns här" (Why it appears here) Section */}
          <section className="place-detail-section">
            <h2 className="place-detail-section-heading">
              {lang === "sv" ? "Varför den syns här" : "Why it's featured here"}
            </h2>

            <ul className="place-detail-reasons-list">
              <li className="place-detail-reason-item">
                <div className="reason-icon-wrapper">
                  <House size={26} weight="regular" className="reason-icon-blue" />
                </div>
                <div className="reason-text">
                  <strong>{lang === "sv" ? "Lokalt ägd" : "Locally owned"}</strong>
                  <p>{lang === "sv" ? "Drivs av oberoende grundare utan centraliserade franchisekedjor." : "Operated by independent owners without chain or franchise ownership."}</p>
                </div>
              </li>

              <li className="place-detail-reason-item">
                <div className="reason-icon-wrapper">
                  <UsersThree size={26} weight="regular" className="reason-icon-blue" />
                </div>
                <div className="reason-text">
                  <strong>{lang === "sv" ? "Återkommande gäster" : "Returning regulars"}</strong>
                  <p>{lang === "sv" ? "Hög andel lojala stammisar och genuint lokalt engagemang." : "High share of returning local regulars and authentic community love."}</p>
                </div>
              </li>

              <li className="place-detail-reason-item">
                <div className="reason-icon-wrapper">
                  <Prohibit size={26} weight="regular" className="reason-icon-red" />
                </div>
                <div className="reason-text">
                  <strong>{lang === "sv" ? "Ingen betald placering" : "Zero paid placement"}</strong>
                  <p>{lang === "sv" ? "Listad enbart genom transparent hantverk och kvalitetsbevis." : "Ranked purely on objective quality evidence and culinary craft."}</p>
                </div>
              </li>
            </ul>
          </section>

          <hr className="place-detail-divider" />

          {/* Place Note & Story */}
          {place.note && !place.note.toLowerCase().includes("from openstreetmap") && !isInternalDiagnosticNote(place.note) ? (
            <section className="place-detail-section">
              <p className="place-detail-description">{place.note}</p>
            </section>
          ) : null}

          {/* Address & Distance */}
          <div className="place-detail-meta-box">
            <div className="meta-row">
              <MapPin size={18} weight="bold" style={{ color: "var(--color-water)", flexShrink: 0 }} />
              <span>
                {(() => {
                  if (!place.address) return `${place.area}, Stockholm`;
                  const addr = place.address.trim();
                  const area = place.area?.trim();
                  if (area && addr.toLowerCase().includes(area.toLowerCase())) {
                    return addr;
                  }
                  return `${addr}, ${area}`;
                })()}
                {directionsUrl ? (
                  <>
                    {" · "}
                    <a
                      href={directionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="place-detail-directions-link"
                      onClick={() => onGetDirections?.(place)}
                    >
                      {lang === "sv" ? "Hitta hit" : "Get directions"}
                    </a>
                  </>
                ) : null}
              </span>
            </div>
            {place.openingHours ? (
              <div className="meta-row" style={{ alignItems: "flex-start" }}>
                <Clock size={18} weight="bold" style={{ color: "var(--color-water)", flexShrink: 0, marginTop: "2px" }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: "13px" }}>
                    {lang === "sv" ? "Öppettider" : "Opening Hours"}
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--color-slate, #475569)", marginTop: "2px", lineHeight: "1.4" }}>
                    {place.openingHours}
                  </div>
                </div>
              </div>
            ) : null}
            {distanceMeters !== null ? (
              <div className="meta-row">
                <NavigationArrow size={18} weight="bold" style={{ color: "var(--color-signal)", flexShrink: 0 }} />
                <span>{lang === "sv" ? "Avstånd från dig:" : "Distance from you:"} <b>{formatDistance(distanceMeters, lang)}</b></span>
              </div>
            ) : null}
            {(() => {
              const stations = getNearestTransit(place, 2);
              if (stations.length === 0) return null;
              return (
                <div className="meta-row" style={{ alignItems: "flex-start" }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: "18px",
                      height: "18px",
                      borderRadius: "4px",
                      background: primaryTransitModeStyle(stations[0].modes).color,
                      color: "#fff",
                      fontSize: "11px",
                      fontWeight: 800,
                      flexShrink: 0,
                      marginTop: "1px",
                    }}
                    aria-hidden="true"
                  >
                    {primaryTransitModeStyle(stations[0].modes).code}
                  </span>
                  <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                    <div style={{ fontWeight: 600, fontSize: "13px" }}>
                      {lang === "sv" ? "Närmaste SL-trafik" : "Nearest SL transit"}
                    </div>
                    {stations.map((st) => {
                      const style = primaryTransitModeStyle(st.modes);
                      return (
                        <div key={`sheet-transit-${st.name}`} style={{ fontSize: "12px", color: "var(--color-slate, #475569)", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              width: "14px",
                              height: "14px",
                              borderRadius: "3px",
                              background: style.color,
                              color: "#fff",
                              fontSize: "9px",
                              fontWeight: 800,
                            }}
                            aria-hidden="true"
                          >
                            {style.code}
                          </span>
                          <b>{st.name}</b>
                          <span>· {formatTransitDistance(st.distanceM)} ({formatTransitModesLabel(st.modes, lang)})</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
            {place.website ? (
              <div className="meta-row">
                <ArrowSquareOut size={18} weight="bold" style={{ color: "var(--color-water)", flexShrink: 0 }} />
                <a href={place.website} target="_blank" rel="noopener noreferrer" className="place-detail-web-link">
                  {place.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                </a>
              </div>
            ) : null}
          </div>

          {/* Tags */}
          {place.tags?.length > 0 ? (
            <div className="place-detail-tags">
              {place.tags.map((tag) => {
                const isDogTag = tag.toLowerCase().includes("dog") || tag.toLowerCase().includes("hund") || tag.toLowerCase() === "tasstipset";
                return (
                  <span
                    key={tag}
                    className={`place-detail-tag-chip ${isDogTag ? "is-dog-friendly-chip" : ""}`}
                    style={isDogTag ? { display: "inline-flex", alignItems: "center", gap: "4px" } : undefined}
                  >
                    {isDogTag ? <PawPrint size={13} weight="bold" /> : null}
                    {tag}
                  </span>
                );
              })}
            </div>
          ) : null}

          {/* User Star Rating Widget */}
          <div className="place-detail-rating-widget">
            <span className="rating-label">
              {lang === "sv" ? "Ditt omdöme:" : "Your rating:"}
            </span>
            <div className="star-group">
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = userRating >= star;
                return (
                  <button
                    key={star}
                    type="button"
                    className="star-btn"
                    onClick={() => onRatePlace(place.id, star)}
                    title={`Rate ${star}/5`}
                  >
                    <Star
                      size={24}
                      weight={filled ? "fill" : "regular"}
                      style={{ color: filled ? "#F59E0B" : "var(--color-mist)" }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lazy Loaded Media & Reviews with Feedback */}
          <LazyPlaceMediaDrawer
            place={place}
            lang={lang}
            excludePhotoUrl={photos[activePhotoIndex]?.url}
          />
        </div>

        {/* Sticky Primary CTA Action */}
        <footer className="place-detail-footer">
          <div className="place-detail-footer-actions">
            <button
              type="button"
              className={`place-detail-primary-cta ${isAlreadyOnMap ? "is-already-on-map" : ""}`}
              disabled={isAlreadyOnMap}
              title={
                isAlreadyOnMap
                  ? lang === "sv"
                    ? "Redan vald i kartvyn"
                    : "Already selected in map view"
                  : undefined
              }
              onClick={() => onViewOnMap(place)}
            >
              <span>{lang === "sv" ? "VISA PÅ KARTAN" : "VIEW ON MAP"}</span>
            </button>
            {directionsUrl ? (
              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="place-detail-directions-cta"
                onClick={() => onGetDirections?.(place)}
              >
                <NavigationArrow size={18} weight="bold" />
                <span>{lang === "sv" ? "Hitta hit" : "Get directions"}</span>
              </a>
            ) : null}
          </div>
        </footer>
      </article>

      <PlaceFeedbackModal
        isOpen={Boolean(feedbackType)}
        targetId={place.id}
        targetName={place.name}
        initialType={feedbackType ?? "up"}
        lang={lang}
        onClose={() => setFeedbackType(null)}
      />

      <PlaceFeedbackModal
        isOpen={isNominateModalOpen}
        targetId={place.id}
        targetName={place.name}
        mode="nominate_gem"
        lang={lang}
        onClose={() => setIsNominateModalOpen(false)}
        onSubmitFeedback={() => setIsUserNominated(true)}
      />
    </div>
  );
}
