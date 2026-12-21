import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, CircleNotch, Lightning, MagnifyingGlass, MapPin, Warning } from "@phosphor-icons/react";
import type { EstablishmentType, PlaceInput } from "../../lib/scoring";
import {
  findCatalogMatches,
  scanCuratedSources,
  type CatalogMatch,
  type CuratedSourceHit,
  type CuratedSourceList,
} from "../../lib/place-lookup";
import type { GeocodeResult } from "../../lib/geocode";
import { FRESH_PICK_TTL_DAYS } from "../../lib/fresh-picks";
import type { Language } from "../app/shared";
import { PinPicker, type Pin } from "./PinPicker";
import { makesHandpicked, placeFromCreated } from "../app/fresh-place";

const KINDS: Array<{ value: EstablishmentType; sv: string; en: string }> = [
  { value: "Restaurant", sv: "Restaurang", en: "Restaurant" },
  { value: "Café", sv: "Kafé", en: "Café" },
  { value: "Bakery", sv: "Bageri", en: "Bakery" },
  { value: "Specialty coffee", sv: "Specialkaffe", en: "Specialty coffee" },
];

type ServerMatch = { id: number; name: string; area: string | null; lifecycleState: string | null; match: string };

/** Same admin token the CMS sends (Cloudflare Access cookies ride along via same-origin). */
function adminHeaders(_token?: string, extra: Record<string, string> = {}): Record<string, string> {
  const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("motkarta_admin_token")?.trim() : "";
  return token ? { ...extra, "x-motkarta-admin-token": token } : { ...extra };
}

let sourceListsPromise: Promise<readonly CuratedSourceList[]> | null = null;
/** The saved source lists are admin-only and large, so they load on first use. */
function loadSourceLists() {
  sourceListsPromise ??= import("../../lib/curated-source-lists").then((mod) => mod.CURATED_SOURCE_LISTS);
  return sourceListsPromise;
}

function formatCheckedDate(iso: string, lang: Language) {
  return new Intl.DateTimeFormat(lang === "sv" ? "sv-SE" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Stockholm" }).format(new Date(iso));
}

/**
 * Admin: add a venue that is not on the map yet and fast-track it in one go.
 * While typing it checks the map (every place loaded) and our saved curated
 * source lists; the server repeats the duplicate check against all of D1.
 */
export function FreshPlaceAdd({
  places,
  initialName,
  lang,
  onCancel,
  onPinExisting,
  onCreated,
}: {
  places: readonly PlaceInput[];
  initialName: string;
  lang: Language;
  onCancel: () => void;
  onPinExisting: (place: PlaceInput) => void;
  onCreated: (place: PlaceInput) => void;
}) {
  const sv = lang === "sv";
  const [name, setName] = useState(initialName);
  const [kind, setKind] = useState<EstablishmentType>("Restaurant");
  const [address, setAddress] = useState("");
  const [area, setArea] = useState("");
  const [website, setWebsite] = useState("");
  const [note, setNote] = useState("");
  const [pin, setPin] = useState<Pin | null>(null);
  const [geocodeResults, setGeocodeResults] = useState<GeocodeResult[] | null>(null);
  const [geocoding, setGeocoding] = useState(false);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);
  const [sourceLists, setSourceLists] = useState<readonly CuratedSourceList[] | null>(null);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverMatches, setServerMatches] = useState<ServerMatch[] | null>(null);

  useEffect(() => {
    let alive = true;
    void loadSourceLists().then((lists) => alive && setSourceLists(lists));
    return () => { alive = false; };
  }, []);

  const trimmedName = name.trim();
  const catalogMatches: CatalogMatch<PlaceInput>[] = useMemo(
    () => (trimmedName.length >= 2 ? findCatalogMatches({ name: trimmedName, area, latitude: pin?.latitude, longitude: pin?.longitude }, places as PlaceInput[], 4) : []),
    [trimmedName, area, pin, places],
  );
  const sourceHits: CuratedSourceHit[] = useMemo(
    () => (sourceLists && trimmedName.length >= 2 ? scanCuratedSources({ name: trimmedName, area }, sourceLists) : []),
    [sourceLists, trimmedName, area],
  );
  const isConfirmed = (hit: CuratedSourceHit) => confirmed[hit.sourceId] ?? hit.suggested;
  const confirmedHits = sourceHits.filter(isConfirmed);
  // Only the same name close by (or with no pin yet) blocks here; anything looser goes
  // to the server check, which lists the rows and offers "add anyway".
  const blockingMatch = catalogMatches.find((match) => match.match === "exact" && (match.distanceM == null || match.distanceM <= 400));

  const lookUpAddress = async () => {
    const query = [address.trim() || trimmedName, "Stockholm"].join(", ");
    setGeocoding(true);
    setGeocodeError(null);
    try {
      const response = await fetch(`/api/admin/geocode?q=${encodeURIComponent(query)}`, { headers: adminHeaders() });
      const payload = (await response.json().catch(() => ({}))) as { results?: GeocodeResult[]; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "lookup failed");
      const results = payload.results ?? [];
      setGeocodeResults(results);
      if (results[0]) choose(results[0]);
      else setGeocodeError(sv ? "Hittade inte adressen. Tryck på kartan där stället ligger." : "Address not found. Tap the map where the place is.");
    } catch {
      setGeocodeError(sv ? "Adressökningen svarar inte. Tryck på kartan där stället ligger." : "Address lookup isn't responding. Tap the map where the place is.");
    } finally {
      setGeocoding(false);
    }
  };

  const choose = (result: GeocodeResult) => {
    setPin({ latitude: result.latitude, longitude: result.longitude });
    if (!area && result.area) setArea(result.area);
    if (!address.trim()) setAddress(result.label.split(",").slice(0, 2).join(",").trim());
  };

  const submit = async (allowDuplicate = false) => {
    if (!trimmedName || !pin) return;
    setBusy(true);
    setError(null);
    try {
      const formattedWebsite = website.trim() && !/^https?:\/\//i.test(website.trim()) ? `https://${website.trim()}` : website.trim();
      const response = await fetch("/api/admin/candidates", {
        method: "POST",
        headers: adminHeaders(undefined, { "content-type": "application/json" }),
        body: JSON.stringify({
          action: "create_place",
          name: trimmedName,
          kind,
          area: area.trim() || "Stockholm",
          address: address.trim(),
          website: formattedWebsite,
          note: note.trim(),
          latitude: pin.latitude,
          longitude: pin.longitude,
          lifecycleState: "verified",
          // A Fresh pick is no hidden-gem or mainstream judgement: store no label at all,
          // so nothing reaches the training-label export and the gem gates decide from evidence.
          validationLabel: null,
          validationNotes: "Färskt tips: tillagt och snabbspårat av admin.",
          sourceHitIds: confirmedHits.map((hit) => hit.sourceId),
          allowDuplicate,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { candidate?: Record<string, unknown>; error?: string; duplicate?: boolean; matches?: ServerMatch[] };
      if (response.status === 409 && payload.duplicate) {
        setServerMatches(payload.matches ?? []);
        return;
      }
      if (!response.ok || !payload.candidate) throw new Error(payload.error ?? "save failed");
      onCreated(placeFromCreated(payload.candidate, { name: trimmedName, kind, area: area.trim(), address: address.trim(), website: formattedWebsite, note: note.trim(), pin }));
    } catch {
      setError(sv ? "Stället kunde inte sparas. Kontrollera anslutningen och försök igen." : "The place couldn't be saved. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="superpower-form fresh-place-add"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(false);
      }}
    >
      <div className="superpower-form-group">
        <label htmlFor="fresh-add-name">{sv ? "Namn *" : "Name *"}</label>
        <input id="fresh-add-name" required value={name} onChange={(event) => { setName(event.target.value); setServerMatches(null); }} autoComplete="off" />
      </div>

      <section className="fresh-add-check" aria-live="polite" aria-label={sv ? "Finns det redan?" : "Is it already here?"}>
        <h4>{sv ? "På kartan" : "On the map"}</h4>
        {trimmedName.length < 2 ? (
          <p className="fresh-add-muted">{sv ? "Skriv namnet så kollar vi." : "Type the name and we'll check."}</p>
        ) : catalogMatches.length === 0 ? (
          <p className="fresh-add-ok"><Check size={14} weight="bold" aria-hidden="true" />{sv ? "Inte på kartan ännu." : "Not on the map yet."}</p>
        ) : (
          <ul className="fresh-add-matches">
            {catalogMatches.map(({ place, match, distanceM }) => (
              <li key={`${place.idNamespace ?? "public"}:${place.id}`}>
                <span>
                  <strong>{place.name}</strong> · {place.area}
                  <em>
                    {match === "exact" ? (sv ? "samma namn" : "same name")
                      : match === "nearby" ? (sv ? `liknande namn, ${distanceM} m bort` : `similar name, ${distanceM} m away`)
                      : match === "partial" ? (sv ? "nästan samma namn" : "nearly the same name")
                      : (sv ? "liknande namn" : "similar name")}
                  </em>
                </span>
                <button type="button" onClick={() => onPinExisting(place)}>
                  <Lightning size={14} weight="bold" aria-hidden="true" />
                  {sv ? "Snabbspåra det" : "Fast-track it"}
                </button>
              </li>
            ))}
          </ul>
        )}

        <h4>{sv ? "I våra källor" : "In our sources"}</h4>
        {trimmedName.length < 2 ? null : !sourceLists ? (
          <p className="fresh-add-muted"><CircleNotch size={14} className="animate-spin" aria-hidden="true" />{sv ? "Läser källistorna…" : "Reading the source lists…"}</p>
        ) : sourceHits.length === 0 ? (
          <p className="fresh-add-muted">
            {sv
              ? `Ingen av våra ${sourceLists.length} sparade källistor nämner det. Det blir ett Färskt tips, inte Handplockat.`
              : `None of our ${sourceLists.length} saved source lists names it. It becomes a Fresh pick, not Handplockat.`}
          </p>
        ) : (
          <ul className="fresh-add-sources">
            {sourceHits.map((hit) => (
              <li key={hit.sourceId}>
                <label>
                  <input type="checkbox" checked={isConfirmed(hit)} onChange={(event) => setConfirmed((prev) => ({ ...prev, [hit.sourceId]: event.target.checked }))} />
                  <span>
                    <strong>{hit.label}</strong>
                    {" · "}{hit.entryName}{hit.entryArea ? `, ${hit.entryArea}` : ""}{hit.detail ? ` · ${hit.detail}` : ""}
                    <em>
                      {hit.match === "exact" ? "" : sv ? "liknande namn · " : "similar name · "}
                      {sv ? `listan hämtad ${formatCheckedDate(hit.scrapedAt, lang)}` : `list fetched ${formatCheckedDate(hit.scrapedAt, lang)}`}
                    </em>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {sourceHits.length > 0 ? (
          <p className="fresh-add-verdict">
            {makesHandpicked(confirmedHits)
              ? sv ? "Bocka bara i samma ställe. Ibockade källor blir källmärken, och stället blir Handplockat." : "Tick only the same place. Ticked sources become source pills, and the place becomes Handplockat."
              : sv ? "Bocka bara i samma ställe. Utan en guide- eller tidningskälla blir det inte Handplockat." : "Tick only the same place. Without a guide or press source it won't be Handplockat."}
          </p>
        ) : null}
      </section>

      <div className="superpower-form-group">
        <span className="fresh-add-label" id="fresh-add-kind-label">{sv ? "Typ" : "Type"}</span>
        <div className="fresh-add-kinds" role="radiogroup" aria-labelledby="fresh-add-kind-label">
          {KINDS.map((option) => (
            <button key={option.value} type="button" role="radio" aria-checked={kind === option.value} className={kind === option.value ? "is-active" : ""} onClick={() => setKind(option.value)}>
              {sv ? option.sv : option.en}
            </button>
          ))}
        </div>
      </div>

      <div className="superpower-form-group">
        <label htmlFor="fresh-add-address">{sv ? "Adress" : "Address"}</label>
        <div className="fresh-add-address-row">
          <input id="fresh-add-address" value={address} onChange={(event) => setAddress(event.target.value)} placeholder={sv ? "t.ex. Sankt Paulsgatan 19" : "e.g. Sankt Paulsgatan 19"} autoComplete="off"
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void lookUpAddress(); } }} />
          <button type="button" className="fresh-add-lookup" onClick={() => void lookUpAddress()} disabled={geocoding || (!address.trim() && !trimmedName)}>
            {geocoding ? <CircleNotch size={16} className="animate-spin" aria-hidden="true" /> : <MagnifyingGlass size={16} weight="bold" aria-hidden="true" />}
            {sv ? "Hitta" : "Find"}
          </button>
        </div>
        {geocodeResults && geocodeResults.length > 1 ? (
          <ul className="fresh-add-geocode">
            {geocodeResults.map((result) => (
              <li key={`${result.latitude},${result.longitude}`}>
                <button type="button" onClick={() => choose(result)} aria-pressed={pin?.latitude === result.latitude && pin?.longitude === result.longitude}>
                  <MapPin size={14} weight="bold" aria-hidden="true" />{result.label}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {geocodeError ? <p className="fresh-add-muted" role="status">{geocodeError}</p> : null}
      </div>

      <PinPicker pin={pin} onChange={setPin} lang={lang} />

      <div className="fresh-add-two">
        <div className="superpower-form-group">
          <label htmlFor="fresh-add-area">{sv ? "Stadsdel" : "District"}</label>
          <input id="fresh-add-area" value={area} onChange={(event) => setArea(event.target.value)} placeholder="Södermalm" />
        </div>
        <div className="superpower-form-group">
          <label htmlFor="fresh-add-website">{sv ? "Webbplats" : "Website"}</label>
          <input id="fresh-add-website" type="text" inputMode="url" value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="sanktpaul.se" />
        </div>
      </div>
      <div className="superpower-form-group">
        <label htmlFor="fresh-add-note">{sv ? "Kort om stället" : "In a line"}</label>
        <input id="fresh-add-note" value={note} onChange={(event) => setNote(event.target.value)} placeholder={sv ? "Vad gör det till ett färskt tips?" : "What makes it a fresh pick?"} maxLength={160} />
      </div>

      {serverMatches && serverMatches.length > 0 ? (
        <div className="fresh-add-conflict" role="alert">
          <Warning size={16} weight="bold" aria-hidden="true" />
          <div>
            <p>
              {sv
                ? `Katalogen har redan ${serverMatches.map((match) => `"${match.name}"${match.area ? ` (${match.area})` : ""}${match.lifecycleState && match.lifecycleState !== "verified" && match.lifecycleState !== "featured" ? `, ${match.lifecycleState}` : ""}`).join(", ")}. Det kan vara dolt eller borttaget.`
                : `The catalog already has ${serverMatches.map((match) => `"${match.name}"${match.area ? ` (${match.area})` : ""}`).join(", ")}. It may be hidden or removed.`}
            </p>
            <button type="button" onClick={() => void submit(true)} disabled={busy}>
              {sv ? "Det är ett annat ställe, lägg till ändå" : "It's a different place, add anyway"}
            </button>
          </div>
        </div>
      ) : null}
      {error ? <p className="fresh-add-error" role="alert">{error}</p> : null}

      <div className="fresh-add-actions">
        <button type="button" className="fresh-add-cancel" onClick={onCancel}>{sv ? "Tillbaka" : "Back"}</button>
        <button type="submit" className="superpower-submit-btn" disabled={busy || !trimmedName || !pin || Boolean(blockingMatch) || Boolean(serverMatches?.length)}>
          {busy ? <CircleNotch size={16} className="animate-spin" aria-hidden="true" /> : <ArrowRight size={16} weight="bold" aria-hidden="true" />}
          {sv ? `Lägg till och snabbspåra i ${FRESH_PICK_TTL_DAYS} dagar` : `Add and fast-track for ${FRESH_PICK_TTL_DAYS} days`}
        </button>
      </div>
      {blockingMatch ? (
        <p className="fresh-add-muted">{sv ? "Finns redan på kartan, så snabbspåra det ovan istället." : "Already on the map, so fast-track it above instead."}</p>
      ) : !pin ? (
        <p className="fresh-add-muted">{sv ? "Sätt nålen på kartan för att spara." : "Place the pin on the map to save."}</p>
      ) : null}
    </form>
  );
}
