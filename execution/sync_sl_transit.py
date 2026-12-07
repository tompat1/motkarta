#!/usr/bin/env python3
"""Sync Stockholm Tunnelbana, Pendeltåg, and local rail stations from SL Transport API
and enrich public/data/places.json with deterministic nearest-station transit facts.

Data source: Storstockholms Lokaltrafik (SL) Transport API (open, no API key required):
  - https://transport.integration.sl.se/v1/sites?expand=true
  - https://transport.integration.sl.se/v1/stop-points
"""
from __future__ import annotations

import json
import math
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATIONS_PATH = ROOT / "data" / "stockholm-transit-stations.json"
PLACES_PATH = ROOT / "public" / "data" / "places.json"

SL_SITES_URL = "https://transport.integration.sl.se/v1/sites?expand=true"
SL_STOP_POINTS_URL = "https://transport.integration.sl.se/v1/stop-points"

MODE_BY_STOP_AREA_TYPE = {
    "METROSTN": "tunnelbana",
    "RAILWSTN": "pendeltag",
    "TRAMSTN": "lokalbana",
}

MODE_PRIORITY = {"tunnelbana": 0, "pendeltag": 1, "lokalbana": 2}
MAX_TRANSIT_DISTANCE_M = 800
MAX_NEAREST_STATIONS = 2


def fetch_json(url: str) -> list[dict]:
    req = urllib.request.Request(url, headers={"User-Agent": "motkarta-transit-sync/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def build_stations(sites: list[dict], stop_points: list[dict]) -> list[dict]:
    # Map stop_area.id -> (mode, lat_list, lon_list, name)
    area_modes: dict[int, set[str]] = {}
    area_coords: dict[int, list[tuple[float, float]]] = {}
    area_names: dict[int, str] = {}

    for sp in stop_points:
        sa = sp.get("stop_area") or {}
        sa_type = sa.get("type")
        mode = MODE_BY_STOP_AREA_TYPE.get(sa_type)
        if not mode:
            continue
        sa_id = sa.get("id")
        if sa_id is None:
            continue
        area_modes.setdefault(sa_id, set()).add(mode)
        lat, lon = sp.get("lat"), sp.get("lon")
        if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
            area_coords.setdefault(sa_id, []).append((float(lat), float(lon)))
        if sa.get("name"):
            area_names[sa_id] = str(sa["name"]).strip()

    # Aggregate onto SL sites so multi-modal hubs combine all rail modes cleanly
    stations_by_name: dict[str, dict] = {}
    for site in sites:
        sa_ids = site.get("stop_areas") or []
        modes: set[str] = set()
        fallback_coords: list[tuple[float, float]] = []
        for sa_id in sa_ids:
            if sa_id in area_modes:
                modes.update(area_modes[sa_id])
                fallback_coords.extend(area_coords.get(sa_id, []))
        if not modes:
            continue

        name = str(site.get("name") or "").strip()
        if not name:
            continue
        lat, lon = site.get("lat"), site.get("lon")
        if not (isinstance(lat, (int, float)) and isinstance(lon, (int, float))):
            if not fallback_coords:
                continue
            lat = sum(c[0] for c in fallback_coords) / len(fallback_coords)
            lon = sum(c[1] for c in fallback_coords) / len(fallback_coords)

        # Keep within greater Stockholm rail network bounds
        if not (58.8 <= float(lat) <= 60.0 and 17.3 <= float(lon) <= 18.8):
            continue

        key = name.casefold()
        existing = stations_by_name.get(key)
        if existing:
            existing["modes"] = sorted(
                set(existing["modes"]) | modes,
                key=lambda m: (MODE_PRIORITY.get(m, 9), m),
            )
        else:
            stations_by_name[key] = {
                "id": int(site["id"]),
                "name": name,
                "latitude": round(float(lat), 6),
                "longitude": round(float(lon), 6),
                "modes": sorted(modes, key=lambda m: (MODE_PRIORITY.get(m, 9), m)),
            }

    return sorted(stations_by_name.values(), key=lambda s: (s["name"].casefold(), s["id"]))


def enrich_places_with_transit(places_payload: dict | list, stations: list[dict]) -> tuple[int, int]:
    places = places_payload["places"] if isinstance(places_payload, dict) else places_payload
    enriched = 0
    for place in places:
        lat, lon = place.get("latitude"), place.get("longitude")
        if not (isinstance(lat, (int, float)) and isinstance(lon, (int, float))):
            place.pop("nearestTransit", None)
            continue
        nearby = []
        for st in stations:
            # Fast bounding-box pre-filter (~0.01 deg ≈ 1.1 km)
            if abs(lat - st["latitude"]) > 0.012 or abs(lon - st["longitude"]) > 0.02:
                continue
            dist = haversine_m(lat, lon, st["latitude"], st["longitude"])
            if dist <= MAX_TRANSIT_DISTANCE_M:
                nearby.append((dist, st))
        nearby.sort(key=lambda item: (item[0], MODE_PRIORITY.get(item[1]["modes"][0], 9), item[1]["name"]))
        if nearby:
            place["nearestTransit"] = [
                {
                    "name": st["name"],
                    "modes": st["modes"],
                    "distanceM": int(round(dist / 10.0) * 10),
                }
                for dist, st in nearby[:MAX_NEAREST_STATIONS]
            ]
            enriched += 1
        else:
            place.pop("nearestTransit", None)
    return enriched, len(places)


def main() -> None:
    sites = fetch_json(SL_SITES_URL)
    stop_points = fetch_json(SL_STOP_POINTS_URL)
    stations = build_stations(sites, stop_points)

    by_mode = {m: sum(1 for s in stations if m in s["modes"]) for m in ("tunnelbana", "pendeltag", "lokalbana")}
    STATIONS_PATH.parent.mkdir(parents=True, exist_ok=True)
    STATIONS_PATH.write_text(
        json.dumps(
            {
                "version": "sl-transit-stations-v1",
                "source": "Storstockholms Lokaltrafik (SL) Transport API",
                "syncedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "count": len(stations),
                "byMode": by_mode,
                "stations": stations,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    payload = json.loads(PLACES_PATH.read_text(encoding="utf-8"))
    enriched, total = enrich_places_with_transit(payload, stations)
    PLACES_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Synced {len(stations)} SL rail stations ({by_mode}) -> {STATIONS_PATH}")
    print(f"Enriched {enriched}/{total} venues within {MAX_TRANSIT_DISTANCE_M}m of a rail station -> {PLACES_PATH}")


if __name__ == "__main__":
    main()
