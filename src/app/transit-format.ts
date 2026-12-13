import type { Language } from "./shared";

export type TransitMode = "tunnelbana" | "pendeltag" | "lokalbana";

export interface NearestTransitEntry {
  name: string;
  modes: TransitMode[];
  distanceM: number;
}

export interface SelectedTransitStation {
  id: number;
  name: string;
  modes: string[];
  latitude: number;
  longitude: number;
}

export interface TransitModeStyle {
  code: "T" | "J" | "L";
  color: string;
  labelSv: string;
  labelEn: string;
}

const MODE_STYLES: Record<TransitMode, TransitModeStyle> = {
  tunnelbana: { code: "T", color: "#1E293B", labelSv: "Tunnelbana", labelEn: "Subway" },
  pendeltag: { code: "J", color: "#EC619F", labelSv: "Pendeltåg", labelEn: "Commuter rail" },
  lokalbana: { code: "L", color: "#008982", labelSv: "Lokalbana", labelEn: "Light rail" },
};

export function formatTransitDistance(distanceM: number): string {
  if (!Number.isFinite(distanceM) || distanceM < 0) return "";
  if (distanceM < 1000) return `${Math.round(distanceM)} m`;
  return `${(distanceM / 1000).toFixed(1)} km`;
}

export function primaryTransitModeStyle(modes: readonly string[] | undefined): TransitModeStyle {
  const list = Array.isArray(modes) ? modes : [];
  if (list.includes("tunnelbana")) return MODE_STYLES.tunnelbana;
  if (list.includes("pendeltag")) return MODE_STYLES.pendeltag;
  return MODE_STYLES.lokalbana;
}

export function formatTransitModesLabel(modes: readonly string[] | undefined, lang: Language): string {
  const list = Array.isArray(modes) ? modes : [];
  const labels = list
    .map((m) => MODE_STYLES[m as TransitMode])
    .filter((s): s is TransitModeStyle => Boolean(s))
    .map((s) => (lang === "sv" ? s.labelSv : s.labelEn));
  return labels.length > 0 ? labels.join(" · ") : (lang === "sv" ? "SL-station" : "SL station");
}

export function getNearestTransit(
  place: { nearestTransit?: Array<{ name?: string; modes?: string[]; distanceM?: number }> } | null | undefined,
  maxItems = 2,
): NearestTransitEntry[] {
  if (!place || !Array.isArray(place.nearestTransit)) return [];
  return place.nearestTransit
    .filter(
      (entry): entry is NearestTransitEntry =>
        Boolean(entry && typeof entry.name === "string" && entry.name.trim() && typeof entry.distanceM === "number" && Number.isFinite(entry.distanceM)),
    )
    .slice()
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, maxItems);
}
