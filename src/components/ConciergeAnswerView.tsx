import { useMemo, useState } from "react";
import { parseConciergeAnswer } from "../../lib/concierge-parser";
import type { ConciergeAbstentionReason, ConciergeResponse } from "../../lib/concierge/contracts";
import { safeUrl } from "../../lib/concierge/facts";
import { resolveConciergeMapPlace } from "../../lib/concierge/map-identity";
import type { PlaceInput } from "../../lib/scoring";
import type { Language } from "../app/shared";
import { ArrowSquareOut, CaretDown, CaretRight, CaretUp, CheckCircle, Globe, MagnifyingGlass, MapPin, MapTrifold, PlusCircle, Sliders, Sparkle, ThumbsDown, ThumbsUp } from "@phosphor-icons/react";
import { PlaceFeedbackModal } from "./PlaceFeedbackModal";

import { formatChatTimestamp, formatChatTimestampTooltip } from "../../lib/concierge/format";
import { conciergeModeLabel, buildFollowUpChips } from "../app/concierge-client";
export { formatChatTimestamp, formatChatTimestampTooltip };

function clarificationCopy(reason: ConciergeAbstentionReason | undefined, lang: Language) {
  const sv = lang === "sv";
  switch (reason) {
    case "missing_location":
      return { title: sv ? "Välj ett område" : "Choose an area", placeholder: sv ? "T.ex. Södermalm" : "E.g. Södermalm" };
    case "unsupported_live_hours":
      return { title: sv ? "Aktuella öppettider saknas" : "Live hours unavailable", placeholder: sv ? "T.ex. kaféer i Vasastan" : "E.g. cafés in Vasastan" };
    case "outside_stockholm":
      return { title: sv ? "Bara Stockholm" : "Stockholm only", placeholder: sv ? "T.ex. pizza i Stockholm" : "E.g. pizza in Stockholm" };
    case "excluded_chain":
      return { title: sv ? "Oberoende ställen" : "Independent places", placeholder: sv ? "T.ex. oberoende kafé i Stockholm" : "E.g. independent café in Stockholm" };
    case "insufficient_evidence":
      return { title: sv ? "Inte tillräckligt verifierat underlag" : "Not enough verified information", placeholder: sv ? "T.ex. kaféer i hela Stockholm" : "E.g. cafés across Stockholm" };
    case "no_verified_match":
      return { title: sv ? "Prova en annan sökning" : "Try another search", placeholder: sv ? "T.ex. ramen i hela Stockholm" : "E.g. ramen across Stockholm" };
    case "no_more_results":
      return { title: sv ? "Slut på träffar" : "End of results", placeholder: sv ? "T.ex. kaféer i ett annat område" : "E.g. cafés in another area" };
    default:
      return { title: sv ? "Lägg till en detalj" : "Add one detail", placeholder: sv ? "T.ex. pierogi på Södermalm" : "E.g. pierogi in Södermalm" };
  }
}

export function ConciergeAnswerView({
  answer,
  response,
  places,
  onSelectPlace,
  onRefineQuery,
  onTriggerAction,
  lang = "sv",
  onClose,
  onShowList,
  messages,
  hidePlaceCards = false,
  floatingDark = false,
}: {
  answer: string;
  response?: ConciergeResponse;
  places: PlaceInput[];
  onSelectPlace: (id: number) => void;
  onRefineQuery?: (extra: string) => void;
  onTriggerAction?: (action: 'add_place', prefillName?: string) => void;
  lang?: Language;
  onClose?: () => void;
  onShowList?: () => void;
  messages?: import("../../lib/concierge/contracts").ChatMessage[];
  /** When true, catalog cards render in the main list instead of here (dock/summary mode). */
  hidePlaceCards?: boolean;
  /** When true, renders in the unified bottom-sticky black floating panel without the legacy light header. */
  floatingDark?: boolean;
}) {
  const parsed = useMemo(() => response ? {
    intro: response.intro, cards: response.cards, charter: [],
    clarification: response.status === 'clarification' ? { queryTerm: response.query, question: response.intro } : undefined,
  } : parseConciergeAnswer(answer), [answer, response]);
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [feedbackType, setFeedbackType] = useState<"up" | "down">("up");
  const [historyOpen, setHistoryOpen] = useState(false);
  const clarification = clarificationCopy(response?.abstentionReason, lang);
  const hasExternalWebResults = Boolean(response?.webSearch?.externalResults?.length);

  const followUpChips = useMemo(() => {
    return buildFollowUpChips(response?.query ?? "", response, messages, lang);
  }, [response, messages, lang]);

  const handleSelect = (placeName: string, explicitId?: number) => {
    if (explicitId !== undefined) {
      onSelectPlace(explicitId);
      const target = document.getElementById("place-workspace") || document.getElementById("map");
      target?.scrollIntoView({ behavior: "smooth" });
      return;
    }

    const cleanQuery = placeName
      .replace(/^\d+[\.\)]\s*/, "")
      .replace(/\s*\([^)]*\)/g, "")
      .trim()
      .toLowerCase();

    const match =
      places.find((p) => p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase() === cleanQuery) ||
      places.find((p) => {
        const pClean = p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
        return pClean.startsWith(cleanQuery) || cleanQuery.startsWith(pClean);
      }) ||
      places.find((p) => p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase().includes(cleanQuery)) ||
      places.find((p) => {
        const pClean = p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
        return cleanQuery.includes(pClean) && pClean.length > 4;
      }) ||
      places.find((p) => {
        const tokens = cleanQuery.split(/\s+/).filter((t) => t.length > 2);
        const pLower = p.name.toLowerCase();
        return tokens.length > 0 && tokens.every((t) => pLower.includes(t));
      });

    if (match) {
      onSelectPlace(match.id);
      const target = document.getElementById("place-workspace") || document.getElementById("map");
      target?.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <div className={`concierge-results${hidePlaceCards ? " concierge-results-compact" : ""}${floatingDark ? " concierge-results-floating-dark" : ""}`}>
      {onClose && !floatingDark ? (
        <div className="concierge-results-header">
          <div className="concierge-results-header-title-group">
            <span className="concierge-results-title-badge">
              <Sparkle size={15} weight="bold" /> {lang === "sv" ? "AI-Concierge Svar" : "AI Concierge Result"}
            </span>
            {response && !hidePlaceCards ? (
              <span className="concierge-results-mode-badge">{conciergeModeLabel(response, lang)}</span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="concierge-results-dismiss-btn"
            title={lang === "sv" ? "Dölj svar" : "Hide answer"}
          >
            <CaretUp size={13} weight="bold" aria-hidden="true" /> {lang === "sv" ? "Dölj" : "Hide"}
          </button>
        </div>
      ) : null}
      {messages && messages.length > 0 ? (
        floatingDark ? (
          <div className="concierge-chat-history-collapsible">
            <button
              type="button"
              className="concierge-chat-history-toggle"
              onClick={() => setHistoryOpen((prev) => !prev)}
              aria-expanded={historyOpen}
            >
              <span>
                {lang === "sv"
                  ? `Konversationshistorik (${messages.length})`
                  : `Conversation history (${messages.length})`}
              </span>
              {historyOpen ? <CaretUp size={12} weight="bold" aria-hidden="true" /> : <CaretDown size={12} weight="bold" aria-hidden="true" />}
            </button>
            {historyOpen ? (
              <div className="concierge-chat-history">
                {messages.map((msg, idx) => {
                  const timeStr = formatChatTimestamp(msg.timestamp, lang);
                  const dateObj = msg.timestamp ? new Date(msg.timestamp) : null;
                  const validDate = dateObj && !isNaN(dateObj.getTime()) ? dateObj : null;
                  const isoTime = validDate ? validDate.toISOString() : undefined;
                  const tooltip = formatChatTimestampTooltip(msg.timestamp, lang);

                  return (
                    <div key={idx} className={`concierge-chat-bubble ${msg.role}`}>
                      <div className="concierge-chat-bubble-header">
                        <strong className={`concierge-chat-role ${msg.role}`}>
                          {msg.role === "user" ? (lang === "sv" ? "Du" : "You") : "Concierge"}
                        </strong>
                        {timeStr ? (
                          <time
                            className="concierge-chat-timestamp"
                            dateTime={isoTime}
                            title={tooltip}
                          >
                            {timeStr}
                          </time>
                        ) : null}
                      </div>
                      <div className="concierge-chat-bubble-content">{msg.content}</div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : (
        <div className="concierge-chat-history">
          <div className="concierge-chat-history-title">
            💬 {lang === "sv" ? "Konversationshistorik" : "Conversation History"}
          </div>
          {messages.map((msg, idx) => {
            const timeStr = formatChatTimestamp(msg.timestamp, lang);
            const dateObj = msg.timestamp ? new Date(msg.timestamp) : null;
            const validDate = dateObj && !isNaN(dateObj.getTime()) ? dateObj : null;
            const isoTime = validDate ? validDate.toISOString() : undefined;
            const tooltip = formatChatTimestampTooltip(msg.timestamp, lang);

            return (
              <div key={idx} className={`concierge-chat-bubble ${msg.role}`}>
                <div className="concierge-chat-bubble-header">
                  <strong className={`concierge-chat-role ${msg.role}`}>
                    {msg.role === "user" ? (lang === "sv" ? "Du" : "You") : "Concierge"}
                  </strong>
                  {timeStr ? (
                    <time
                      className="concierge-chat-timestamp"
                      dateTime={isoTime}
                      title={tooltip}
                    >
                      {timeStr}
                    </time>
                  ) : null}
                </div>
                <div className="concierge-chat-bubble-content">{msg.content}</div>
              </div>
            );
          })}
        </div>
        )
      ) : null}
      {parsed.clarification ? (
        <div className="concierge-clarification-box">
          <p className="concierge-clarification-title"><Sliders size={16} /> {clarification.title}</p>
          <p className="concierge-clarification-question">{parsed.clarification.question}</p>
          <form onSubmit={(event) => {
            event.preventDefault();
            const input = event.currentTarget.elements.namedItem('refinedQuery') as HTMLInputElement;
            if (input.value.trim()) onRefineQuery?.(input.value.trim());
          }} className="concierge-clarification-form">
            <input name="refinedQuery" type="text" maxLength={1000}
              aria-label={lang === 'sv' ? 'Ny sökning' : 'New search'}
              placeholder={clarification.placeholder}
              className="concierge-clarification-input" />
            <button type="submit" className="concierge-btn primary">{lang === 'sv' ? 'Sök igen' : 'Search again'}</button>
          </form>
        </div>
      ) : parsed.intro ? <p className="concierge-intro">{parsed.intro}</p> : null}

      {hidePlaceCards && parsed.cards.length > 0 ? (() => {
        const compactCards = (response?.cards?.length ? response.cards : parsed.cards).slice(0, 5);
        return (
          <div className="concierge-list-hint-wrap">
            <div className="concierge-list-hint-row">
              <p className="concierge-list-hint">
                {lang === "sv"
                  ? `Topp ${compactCards.length} — tryck för att visa på kartan`
                  : `Top ${compactCards.length} — tap to view on map`}
              </p>
              {onShowList ? (
                <button
                  type="button"
                  className="concierge-show-list-btn"
                  onClick={onShowList}
                >
                  {lang === "sv" ? "Visa listan" : "Show list"}
                </button>
              ) : null}
            </div>
            <ul className="concierge-compact-distance-list" data-testid="concierge-compact-top-list">
              {compactCards.map((card, idx) => {
                const explicitId = "id" in card && typeof card.id === "number" ? card.id : undefined;
                const distMatch = "whyItMatches" in card
                  ? card.whyItMatches?.match(/^(\d+(?:[.,]\d+)?\s*(?:m|km)\s+(?:från|from)\s+[^.]+)/i)
                  : null;
                const distKm = "distanceKm" in card && typeof card.distanceKm === "number" ? card.distanceKm : undefined;
                const distText = distMatch?.[1] ?? (typeof distKm === "number"
                  ? (distKm < 1 ? `${Math.round(distKm * 1000)} m` : `${distKm.toFixed(1)} km`)
                  : null);
                const areaText = "area" in card && typeof card.area === "string" && card.area.trim() ? card.area.trim() : null;
                const metaText = distText ?? areaText;
                return (
                  <li key={explicitId ?? `${card.name}-${idx}`}>
                    <button
                      type="button"
                      className="concierge-compact-distance-btn"
                      onClick={() => handleSelect(card.name, explicitId)}
                    >
                      <span className="concierge-compact-distance-rank">{String(idx + 1).padStart(2, "0")}</span>
                      <span className="concierge-compact-distance-content">
                        <span className="concierge-compact-distance-name">{card.name}</span>
                        {metaText ? <span className="concierge-compact-distance-meta"> — {metaText}</span> : null}
                      </span>
                      <CaretRight size={14} weight="bold" className="concierge-compact-distance-chevron" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })() : null}

      {parsed.cards.length === 0 && response?.webSearch ? (
        <div className="concierge-inline-web-enrichment">
          <div className="concierge-inline-web-banner">
            <div className="concierge-inline-web-banner-header">
              <span className="concierge-inline-web-pill">
                <Globe size={15} weight="bold" />
                {lang === "sv" ? "Automatisk oberoende webbsökning" : "Automatic independent web search"}
              </span>
              <span className="concierge-inline-web-guarantee">
                <CheckCircle size={13} weight="bold" /> {lang === "sv" ? "Filtrerad från kommersiella annonser & betygssajter" : "Filtered from commercial ads & rating aggregators"}
              </span>
            </div>
            <p className="concierge-inline-web-desc">
              {hasExternalWebResults
                ? (lang === "sv"
                    ? "Inga verifierade ställen matchade i katalogen. Här är oberoende webbträffar som inte är verifierade av Motkarta:"
                    : "No verified places matched in the catalog. These independent web results have not been verified by Motkarta:")
                : (lang === "sv"
                    ? "Inga verifierade ställen matchade i katalogen, och webbsökningen gav ingen oberoende träff som vi kan visa."
                    : "No verified places matched in the catalog, and the web search found no independent result we can show.")}
            </p>
          </div>

          {response?.webSearch?.externalResults && response.webSearch.externalResults.length > 0 ? (
            <div className="concierge-cards-grid concierge-inline-web-grid">
              {response.webSearch.externalResults.map((ext, extIdx) => (
                <div key={extIdx} className="concierge-card concierge-web-card">
                  <div className="concierge-card-main">
                    <div className="concierge-card-head">
                      <div className="concierge-card-title-row">
                        <h4 className="concierge-card-title">
                          <a
                            href={ext.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="concierge-web-title-link"
                          >
                            {ext.title} <ArrowSquareOut size={13} weight="bold" />
                          </a>
                        </h4>
                        <span className="concierge-web-domain-badge">{ext.domain}</span>
                      </div>
                    </div>

                    {ext.snippet ? (
                      <div className="concierge-card-web-snippet">{ext.snippet}</div>
                    ) : null}

                    <div className="concierge-card-web-footer">
                      <span className="concierge-web-tag-unverified">
                        {lang === "sv" ? "🌐 Oberoende webbträff (ej verifierad i Motkarta än)" : "🌐 Independent web result (unverified in Motkarta)"}
                      </span>
                      <div className="concierge-card-web-actions">
                        <a
                          href={ext.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="concierge-card-btn visit-site"
                        >
                          <Globe size={13} weight="bold" /> {lang === "sv" ? "Besök hemsida" : "Visit website"}
                        </a>
                        <button
                          type="button"
                          onClick={() => onTriggerAction?.('add_place', ext.title)}
                          className="concierge-card-btn add-place"
                          title={lang === "sv" ? "Tipsa om att lägga till stället i Motkarta" : "Suggest adding place to Motkarta"}
                        >
                          <PlusCircle size={14} weight="bold" /> {lang === "sv" ? "Tipsa / Lägg till" : "Suggest / Add"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="concierge-inline-web-empty">
              <p>
                {lang === "sv"
                  ? "Känner du till ett ställe i Stockholm som passar? Tipsa oss så granskar vi det."
                  : "Know a Stockholm place that fits? Suggest it for review."}
              </p>
              <button
                type="button"
                onClick={() => onTriggerAction?.('add_place', response?.query || answer)}
                className="concierge-web-btn add-place"
              >
                <PlusCircle size={14} weight="bold" /> {lang === "sv" ? "Tipsa / Lägg till ställe" : "Suggest / Add place"}
              </button>
            </div>
          )}
        </div>
      ) : null}

      {!hidePlaceCards ? parsed.cards.map((card, idx) => {
        const cardNameClean = card.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
        const matchedPlace =
          (response && response.cards[idx] ? resolveConciergeMapPlace(response.cards[idx], places) : undefined) ||
          (card.id !== undefined ? places.find((p) => p.id === card.id) : undefined) ||
          places.find((p) => p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase() === cardNameClean) ||
          places.find((p) => {
            const pClean = p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
            return pClean.startsWith(cardNameClean) || cardNameClean.startsWith(pClean);
          }) ||
          places.find((p) => p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase().includes(cardNameClean)) ||
          places.find((p) => {
            const pClean = p.name.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
            return cardNameClean.includes(pClean) && pClean.length > 4;
          });

        const areaStr = card.area ?? matchedPlace?.area ?? "Stockholm";
        const hoursConf = card.hoursConfidence ?? (lang === "sv" ? "Uppgift saknas" : "Unknown");
        const hasHours = Boolean(card.hoursConfidence && !card.hoursConfidence.toLowerCase().includes("saknas") && !card.hoursConfidence.toLowerCase().includes("unknown"));

        const queryStr = `${card.name} ${areaStr} Stockholm`;
        const osmUrl = `https://www.openstreetmap.org/search?query=${encodeURIComponent(queryStr)}`;
        const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryStr)}`;
        const websiteUrl = safeUrl(card.website ?? matchedPlace?.website);

        return (
          <article key={card.id ?? `${card.name}-${idx}`} className="concierge-card">
            <div className="concierge-card-head">
              <h3 className="concierge-card-title">
                <button
                  type="button"
                  disabled={!matchedPlace && card.id === undefined}
                  onClick={() => handleSelect(card.name, matchedPlace?.id ?? card.id)}
                  title="Click to view and highlight on map"
                >
                  {card.name}
                </button>
              </h3>
              <div className="concierge-badges">
                <span className="concierge-badge area">{areaStr}</span>
                <span className={`concierge-badge ${hasHours ? "high" : "low"}`}>
                  {hasHours ? `🕒 ${lang === "sv" ? "Listade tider" : "Listed hours"}` : (lang === "sv" ? "⚠️ Öppettider saknas" : "⚠️ Hours missing")}
                </span>
              </div>
            </div>

            {card.whyItMatches ? (
              <div className="concierge-match-box">
                <b>{lang === 'sv' ? 'Varför det matchar:' : 'Why it matches:'}</b> {card.whyItMatches}
              </div>
            ) : null}

            <div className="concierge-details">
              {card.hoursConfidence ? (
                <div className="concierge-detail-row">
                  <span className="concierge-label">{lang === 'sv' ? 'Öppettider:' : 'Opening Hours:'}</span>
                  <span>{card.hoursConfidence}</span>
                </div>
              ) : null}

              {card.priceConfidence ? (
                <div className="concierge-detail-row">
                  <span className="concierge-label">{lang === 'sv' ? 'Prisuppgift:' : 'Price Info:'}</span>
                  <span>{card.priceConfidence}</span>
                </div>
              ) : null}

              {card.dataSources ? (
                <div className="concierge-detail-row">
                  <span className="concierge-label">{lang === 'sv' ? 'Källor:' : 'Data Sources:'}</span>
                  <span>{card.dataSources}</span>
                </div>
              ) : null}

              {card.lastVerified ? (
                <div className="concierge-detail-row">
                  <span className="concierge-label">{lang === 'sv' ? 'Senast verifierat:' : 'Last Verified:'}</span>
                  <span>{card.lastVerified}</span>
                </div>
              ) : null}

              {card.missingInfo ? (
                <div className="concierge-detail-row">
                  <span className="concierge-label">{lang === 'sv' ? 'Saknat eller osäkert:' : 'Missing/Uncertain Info:'}</span>
                  <span style={{ color: "#854d0e" }}>{card.missingInfo}</span>
                </div>
              ) : null}
            </div>

            {card.distanceKm !== undefined ? <p>{lang === 'sv' ? 'Avstånd' : 'Distance'}: {card.distanceKm.toFixed(1)} km</p> : null}
            {card.citations?.some((fact) => safeUrl(fact.url)) ? (
              <ul aria-label={lang === 'sv' ? 'Källor' : 'Sources'}>
                {Array.from(new Map(card.citations.filter((fact) => safeUrl(fact.url)).map((fact) => [fact.url, fact])).values()).map((fact) => (
                  <li key={fact.id}><a href={safeUrl(fact.url)} target="_blank" rel="noopener noreferrer">{fact.source}</a>{fact.capturedAt ? ` · ${fact.capturedAt.slice(0, 10)}` : ''}</li>
                ))}
              </ul>
            ) : null}
            <div className="concierge-actions">
              <button
                type="button"
                className="concierge-btn primary"
                disabled={!matchedPlace && card.id === undefined}
                onClick={() => handleSelect(card.name, matchedPlace?.id ?? card.id)}
              >
                <MapPin size={14} weight="fill" /> {lang === 'sv' ? 'Visa på kartan' : 'Select on Map'}
              </button>
              <a
                href={gmapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="concierge-btn"
              >
                <MapTrifold size={14} weight="bold" /> Google Maps <ArrowSquareOut size={11} />
              </a>
              <a
                href={osmUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="concierge-btn"
              >
                <Globe size={14} weight="bold" /> OpenStreetMap <ArrowSquareOut size={11} />
              </a>
              {websiteUrl ? (
                <a
                  href={websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="concierge-btn"
                >
                  <ArrowSquareOut size={14} weight="bold" /> Website
                </a>
              ) : null}
            </div>
          </article>
        );
      }) : null}

      {parsed.charter.length ? (
        <div className="concierge-charter-box">
          <div className="concierge-charter-title">Ethical & Technical Charter</div>
          <div className="concierge-charter-list">
            {parsed.charter.map((bullet, i) => (
              <span key={i} style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <CheckCircle size={14} weight="fill" style={{ color: "#8ed6b5", flexShrink: 0 }} />
                {bullet}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <div className="concierge-answer-footer">
        <div className="concierge-feedback-bar">
          <span className="concierge-feedback-label">
            {response?.status === "clarification"
              ? (lang === "sv" ? "Var vägledningen hjälpsam?" : "Was this guidance helpful?")
              : (lang === "sv" ? "Var svaret hjälpsamt?" : "Was this recommendation helpful?")}
          </span>

          <div className="concierge-feedback-actions">
            <button
              type="button"
              className={`feedback-btn ${feedback === "up" ? "active-up" : ""}`}
              onClick={() => {
                setFeedback("up");
                setFeedbackType("up");
                setIsFeedbackModalOpen(true);
              }}
              title={lang === "sv" ? "Hjälpsamt (Tummen upp)" : "Helpful (Thumbs up)"}
            >
              <ThumbsUp size={14} weight={feedback === "up" ? "fill" : "bold"} />
              {lang === "sv" ? "Ja" : "Yes"}
            </button>
            <button
              type="button"
              className={`feedback-btn ${feedback === "down" ? "active-down" : ""}`}
              onClick={() => {
                setFeedback("down");
                setFeedbackType("down");
                setIsFeedbackModalOpen(true);
              }}
              title={lang === "sv" ? "Inte hjälpsamt (Tummen ner)" : "Not helpful (Thumbs down)"}
            >
              <ThumbsDown size={14} weight={feedback === "down" ? "fill" : "bold"} />
              {lang === "sv" ? "Nej" : "No"}
            </button>
          </div>

          {feedback ? (
            <span className={`concierge-feedback-thanks ${feedback}`}>
              {feedback === "up"
                ? lang === "sv"
                  ? "Tack för din feedback!"
                  : "Thanks for your feedback!"
                : lang === "sv"
                  ? "Tack! Vi förbättrar källorna."
                  : "Thanks! We'll improve our sources."}
            </span>
          ) : null}
        </div>

        <PlaceFeedbackModal
          isOpen={isFeedbackModalOpen}
          targetId={response?.cards?.[0]?.id ?? 0}
          targetName={response?.cards?.[0]?.name ?? (lang === "sv" ? "Concierge-rekommendation" : "Concierge Recommendation")}
          initialType={feedbackType}
          lang={lang}
          onClose={() => setIsFeedbackModalOpen(false)}
        />

        {onRefineQuery && response?.status !== "clarification" ? (
          <div className="concierge-follow-up-box">
            <div className="concierge-follow-up-title">
              {lang === "sv" ? "Följdfråga" : "Follow-up"}
            </div>
            <div className="concierge-follow-up-chips">
              {followUpChips.map((chip, index) => (
                <button
                  key={`${chip.label}-${index}`}
                  type="button"
                  className="concierge-btn"
                  onClick={() => {
                    if (chip.query.startsWith("Lägg till ställe") && onTriggerAction) {
                      const name = chip.query.replace(/^Lägg till ställe\s*/i, "").trim();
                      onTriggerAction("add_place", name);
                    } else {
                      onRefineQuery(chip.query);
                    }
                  }}
                >
                  {chip.label}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const input = e.currentTarget.elements.namedItem("followUpQuery") as HTMLInputElement;
                if (input && input.value.trim()) {
                  onRefineQuery(input.value.trim());
                  input.value = "";
                }
              }}
              className="concierge-follow-up-form"
            >
              <input
                name="followUpQuery"
                type="text"
                maxLength={1000}
                placeholder={
                  lang === "sv"
                    ? "T.ex. Liknande ställen nära Odenplan eller på Södermalm"
                    : "E.g. Similar places near Odenplan or in Södermalm"
                }
                className="concierge-follow-up-input"
              />
              <button type="submit" className="concierge-btn primary">
                {lang === "sv" ? "Skicka" : "Send"}
              </button>
            </form>
          </div>
        ) : null}
      </div>
    </div>
  );
}
