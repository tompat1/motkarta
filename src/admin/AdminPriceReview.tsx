import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowSquareOut, Check, CircleNotch, X } from "@phosphor-icons/react";
import { priceDisplay } from "../../lib/price-display";
import type { Language } from "../app/shared";

type Suggestion = {
  placeId: number;
  name: string;
  type: string;
  district: string;
  website: string | null;
  value: string;
  reason: string;
  sourceUrl: string | null;
  amountCount: number | null;
};

type ReasonGroup = "few" | "wide" | "unmarked" | "shared" | "high" | "wrong_site" | "other";

/** Groups the price plan's reasons; the stored text stays as written for the audit trail. */
export function reasonGroup(reason: string): ReasonGroup {
  if (reason.startsWith("only ")) return "few";
  if (reason.startsWith("wide price range")) return "wide";
  if (reason.startsWith("prices without")) return "unmarked";
  if (reason.startsWith("website shared")) return "shared";
  if (reason.startsWith("$") || reason.startsWith("café or bakery")) return "high";
  if (reason.startsWith("venue name not on the site")) return "wrong_site";
  return "other";
}

const GROUP_LABELS: Record<ReasonGroup, { sv: string; en: string; hint: { sv: string; en: string } }> = {
  few: { sv: "Få priser", en: "Few prices", hint: { sv: "Bara 4–7 priser på menyn.", en: "Only 4–7 prices on the menu." } },
  wide: { sv: "Brett spann", en: "Wide range", hint: { sv: "Mat och dryck kan vara blandat.", en: "Food and drinks may be mixed." } },
  unmarked: { sv: "Utan kr", en: "No kr marks", hint: { sv: "Priserna saknar kr/SEK.", en: "Prices lack kr/SEK marks." } },
  shared: { sv: "Delad webbplats", en: "Shared website", hint: { sv: "Samma webbplats som en annan plats.", en: "Same website as another place." } },
  high: { sv: "Högt pris", en: "High price", hint: { sv: "$$$ eller mer: kontrollera att det är matmenyn.", en: "$$$ or more: check it is the food menu." } },
  wrong_site: { sv: "Fel webbplats?", en: "Wrong website?", hint: { sv: "Platsens namn finns inte på sidan.", en: "The venue's name is not on the site." } },
  other: { sv: "Övrigt", en: "Other", hint: { sv: "", en: "" } },
};

/** The reason in the admin's language; the stored plan text stays in the tooltip. */
function reasonText(reason: string, lang: Language) {
  const key = reasonGroup(reason);
  const label = GROUP_LABELS[key];
  if (key === "shared") {
    const other = reason.replace(/^website shared with\s*/, "");
    return `${label[lang]}: ${lang === "sv" ? `samma webbplats som ${other}` : `same website as ${other}`}`;
  }
  return label.hint[lang] ? `${label[lang]}: ${label.hint[lang]}` : reason;
}

export function AdminPriceReview({
  lang,
  adminHeaders,
  hasAdminAuth,
}: {
  lang: Language;
  adminHeaders: (tokenOverride?: string, extraHeaders?: Record<string, string>) => Record<string, string>;
  hasAdminAuth: boolean;
}) {
  const sv = lang === "sv";
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [unpricedCount, setUnpricedCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [group, setGroup] = useState<ReasonGroup | "all">("all");
  const [decided, setDecided] = useState(0);

  const load = useCallback(async () => {
    if (!hasAdminAuth) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/price-suggestions", { headers: adminHeaders() });
      const payload = (await response.json().catch(() => ({}))) as { suggestions?: Suggestion[]; unpricedCount?: number | null; error?: string };
      if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
      setSuggestions(payload.suggestions ?? []);
      setUnpricedCount(payload.unpricedCount ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [adminHeaders, hasAdminAuth]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (suggestion: Suggestion, action: "accept" | "set_level" | "reject", level?: number) => {
    setBusyId(suggestion.placeId);
    setError(null);
    try {
      const response = await fetch("/api/admin/price-suggestions", {
        method: "POST",
        headers: adminHeaders(undefined, { "content-type": "application/json" }),
        body: JSON.stringify({ placeId: suggestion.placeId, action, level }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      // 409: priced elsewhere in the meantime, so the row is done either way.
      if (!response.ok && response.status !== 409) throw new Error(payload.error ?? `HTTP ${response.status}`);
      setSuggestions((rows) => rows.filter((row) => row.placeId !== suggestion.placeId));
      setUnpricedCount((n) => (n !== null && action !== "reject" ? n - 1 : n));
      setDecided((n) => n + 1);
    } catch (err) {
      setError(`${suggestion.name}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyId(null);
    }
  };

  const counts = useMemo(() => {
    const byGroup = new Map<ReasonGroup, number>();
    for (const row of suggestions) byGroup.set(reasonGroup(row.reason), (byGroup.get(reasonGroup(row.reason)) ?? 0) + 1);
    return byGroup;
  }, [suggestions]);
  const visible = group === "all" ? suggestions : suggestions.filter((row) => reasonGroup(row.reason) === group);

  if (!hasAdminAuth) {
    return <div className="admin-review-empty"><span>{sv ? "Logga in för att granska priser." : "Sign in to review prices."}</span></div>;
  }

  return (
    <section className="admin-price-review" aria-label={sv ? "Pris saknas" : "Missing prices"}>
      <header className="admin-price-review-head">
        <p className="admin-price-review-summary">
          {sv
            ? `${suggestions.length} prisförslag från platsernas egna menyer att granska`
            : `${suggestions.length} price suggestions from the venues' own menus to review`}
          {unpricedCount !== null ? (sv ? ` · ${unpricedCount} platser saknar pris totalt` : ` · ${unpricedCount} places have no price in total`) : ""}
          {decided ? (sv ? ` · ${decided} klara nu` : ` · ${decided} done now`) : ""}
        </p>
        <div className="admin-price-review-groups" role="group" aria-label={sv ? "Filtrera på orsak" : "Filter by reason"}>
          <button type="button" aria-pressed={group === "all"} className={group === "all" ? "active" : ""} onClick={() => setGroup("all")}>
            {sv ? "Alla" : "All"} <span>{suggestions.length}</span>
          </button>
          {(Object.keys(GROUP_LABELS) as ReasonGroup[]).filter((key) => counts.get(key)).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={group === key}
              className={group === key ? "active" : ""}
              title={GROUP_LABELS[key].hint[lang]}
              onClick={() => setGroup(key)}
            >
              {GROUP_LABELS[key][lang]} <span>{counts.get(key)}</span>
            </button>
          ))}
        </div>
      </header>

      {error ? <p className="admin-price-review-error" role="alert">{error}</p> : null}
      {loading ? (
        <div className="admin-review-empty"><CircleNotch size={18} className="animate-spin" /><span>{sv ? "Laddar prisförslag..." : "Loading price suggestions..."}</span></div>
      ) : visible.length === 0 ? (
        <div className="admin-review-empty"><span>{sv ? "Inga prisförslag kvar att granska." : "No price suggestions left to review."}</span></div>
      ) : (
        <ul className="admin-price-review-list">
          {visible.map((row) => {
            const shown = priceDisplay(row.value);
            const busy = busyId === row.placeId;
            return (
              <li key={row.placeId} className="admin-price-review-row" data-place-id={row.placeId}>
                <div className="admin-price-review-place">
                  <strong>{row.name}</strong>
                  <span>{row.type} · {row.district}</span>
                </div>
                <div className="admin-price-review-evidence">
                  <span className="admin-price-review-value">
                    {shown ? <b>{shown.symbol}</b> : null} {row.value}
                    {row.amountCount ? <small>{sv ? ` · ${row.amountCount} priser` : ` · ${row.amountCount} prices`}</small> : null}
                  </span>
                  <span className="admin-price-review-reason" title={row.reason}>{reasonText(row.reason, lang)}</span>
                  {row.sourceUrl ? (
                    <a href={row.sourceUrl} target="_blank" rel="noopener noreferrer" className="admin-price-review-source">
                      {sv ? "Öppna menyn" : "Open the menu"} <ArrowSquareOut size={12} weight="bold" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
                <div className="admin-price-review-actions">
                  <button type="button" className="is-accept" disabled={busy || !shown} onClick={() => void decide(row, "accept")}>
                    {busy ? <CircleNotch size={13} className="animate-spin" /> : <Check size={13} weight="bold" />}
                    {sv ? `Godkänn ${row.value}` : `Accept ${row.value}`}
                  </button>
                  <span className="admin-price-review-levels" role="group" aria-label={sv ? `Välj prisnivå för ${row.name}` : `Pick a price level for ${row.name}`}>
                    {[1, 2, 3, 4].map((level) => (
                      <button key={level} type="button" disabled={busy} onClick={() => void decide(row, "set_level", level)}
                        title={sv ? `Sätt prisnivå ${"$".repeat(level)}` : `Set price level ${"$".repeat(level)}`}>
                        {"$".repeat(level)}
                      </button>
                    ))}
                  </span>
                  <button type="button" className="is-reject" disabled={busy} onClick={() => void decide(row, "reject")}
                    title={sv ? "Fel pris: lämna platsen utan pris" : "Wrong price: leave the place unpriced"}>
                    <X size={13} weight="bold" /> {sv ? "Avvisa" : "Reject"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
