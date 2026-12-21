/**
 * Address lookup for the admin add-place flow, via OpenStreetMap Nominatim.
 * Only the typed address/name leaves our servers (no user data), bounded to
 * greater Stockholm. The admin always confirms or drags the pin afterwards.
 */

export type GeocodeResult = {
  label: string;
  latitude: number;
  longitude: number;
  area: string | null;
};

/** Greater Stockholm, as west,south,east,north for Nominatim's viewbox. */
export const STOCKHOLM_VIEWBOX = "17.55,59.05,18.75,59.65";

export function nominatimSearchUrl(query: string): string {
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    addressdetails: "1",
    countrycodes: "se",
    viewbox: STOCKHOLM_VIEWBOX,
    bounded: "1",
    limit: "5",
    "accept-language": "sv",
  });
  return `https://nominatim.openstreetmap.org/search?${params.toString()}`;
}

type NominatimRow = {
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: Record<string, string | undefined>;
};

export function parseNominatimResults(rows: unknown): GeocodeResult[] {
  if (!Array.isArray(rows)) return [];
  const results: GeocodeResult[] = [];
  for (const row of rows as NominatimRow[]) {
    const latitude = Number(row?.lat);
    const longitude = Number(row?.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    const address = row.address ?? {};
    const street = [address.road, address.house_number].filter(Boolean).join(" ");
    const area = address.suburb ?? address.city_district ?? address.quarter ?? address.neighbourhood ?? null;
    const place = address.amenity ?? address.shop ?? address.tourism ?? null;
    const label = [place, street, area].filter(Boolean).join(", ") || (row.display_name ?? "").split(",").slice(0, 3).join(",").trim();
    results.push({ label, latitude: Math.round(latitude * 1e6) / 1e6, longitude: Math.round(longitude * 1e6) / 1e6, area });
  }
  return results;
}

/** Fixed answer for local/e2e runs, so tests never call the real service. */
export function mockGeocode(query: string): GeocodeResult[] {
  if (!query.trim()) return [];
  return [{ label: `${query.trim()}, Södermalm`, latitude: 59.3181, longitude: 18.0717, area: "Södermalm" }];
}
