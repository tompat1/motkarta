#!/usr/bin/env python3
"""Mark coffee venues that roast their own coffee, from OpenStreetMap.

Source: OSM elements tagged craft=coffee_roaster in greater Stockholm
(data/raw/osm_coffee_roasters.json, ODbL). OSM maps the roasting site, which
is often not the café: Johan & Nyström roasts at Lyftkransvägen but serves on
Swedenborgsgatan. So a venue is marked when

- on_site: a roaster with a matching name is within 150 m, or
- brand:   a roaster has exactly the venue's name, located elsewhere.

Either way the venue serves its own roast: specialty.ownRoastery = True, the
"Own roastery" tag, and one sentence in the note saying where it roasts.
Names are never changed (they key de-duplication). This is a neutral,
grounded attribute: it touches no guide/editorial evidence fields.

Usage:  python3 scripts/enrich_osm_roasteries.py [--fetch]
"""

from __future__ import annotations

import argparse
import json
import math
import re
import unicodedata
import urllib.parse
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
PLACES_FILE = ROOT / "public" / "data" / "places.json"
ROASTERS_FILE = ROOT / "data" / "raw" / "osm_coffee_roasters.json"
OVERPASS_URL = "https://overpass-api.de/api/interpreter"
# Greater Stockholm as south,west,north,east (same box as the admin geocoder).
QUERY = '[out:json][timeout:60];nwr["craft"~"coffee_roaster"](59.05,17.55,59.65,18.75);out center tags;'
ON_SITE_METERS = 150
COFFEE_KINDS = {"Specialty coffee", "Café", "Bakery"}
GENERIC = {
    "cafe", "kafe", "coffee", "kaffe", "roasters", "roaster", "roastery", "rosteri", "rosteriet",
    "kafferosteri", "kafferosteriet", "bar", "kaffebar", "and", "och", "the", "stockholm", "ab",
}
# The app hides notes that read as pipeline placeholders (src/app/shared.ts
# isInternalDiagnosticNote), so the sentence must not name the data source,
# and a placeholder note is replaced rather than extended.
PLACEHOLDER_NOTE = re.compile(r"openstreetmap|imported from|google places|gold standard specialty coffee venue", re.I)
ALREADY_SAID = re.compile(r"roast|rost", re.I)


def normalize(value: str) -> str:
    text = unicodedata.normalize("NFKD", value.lower())
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).replace("&", " ")
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def core(value: str) -> list[str]:
    tokens = normalize(value).split()
    kept = [t for t in tokens if t not in GENERIC]
    return kept or tokens


def same_brand(a: str, b: str) -> bool:
    """Exact name once generic words are dropped: "Drop Coffee" == "Drop Coffee Roasters"."""
    ca, cb = "".join(core(a)), "".join(core(b))
    return len(ca) >= 3 and ca == cb


def shares_word(a: str, b: str) -> bool:
    tb = set(core(b))
    return any(len(t) >= 4 and t in tb for t in core(a))


def meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    rad = math.pi / 180
    h = math.sin((lat2 - lat1) * rad / 2) ** 2 + math.cos(lat1 * rad) * math.cos(lat2 * rad) * math.sin((lon2 - lon1) * rad / 2) ** 2
    return 2 * 6_371_000 * math.asin(math.sqrt(h))


def roasters_from_overpass(payload: dict[str, Any]) -> list[dict[str, Any]]:
    out = []
    for element in payload.get("elements", []):
        tags = element.get("tags", {})
        center = element.get("center", {})
        lat, lon = element.get("lat", center.get("lat")), element.get("lon", center.get("lon"))
        if not tags.get("name") or lat is None or lon is None:
            continue
        street = " ".join(filter(None, [tags.get("addr:street"), tags.get("addr:housenumber")]))
        out.append({"osm": f"{element['type']}/{element['id']}", "name": tags["name"], "address": street or None, "lat": lat, "lon": lon})
    return out


def match_roaster(place: dict[str, Any], roasters: list[dict[str, Any]]) -> tuple[str, dict[str, Any]] | None:
    name = place.get("name") or ""
    lat, lon = place.get("latitude"), place.get("longitude")
    best: tuple[str, dict[str, Any]] | None = None
    for roaster in roasters:
        if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
            close = meters(lat, lon, roaster["lat"], roaster["lon"]) <= ON_SITE_METERS
            if close and (same_brand(name, roaster["name"]) or shares_word(name, roaster["name"])):
                return ("on_site", roaster)
        if best is None and same_brand(name, roaster["name"]):
            best = ("brand", roaster)
    return best


def roastery_sentence(kind: str, roaster: dict[str, Any]) -> str:
    if kind == "on_site":
        return "Roasts its own coffee on site."
    where = f" on {roaster['address']}" if roaster.get("address") else ""
    return f"Roasts its own coffee at its own roastery{where}."


def apply(places: list[dict[str, Any]], roasters: list[dict[str, Any]]) -> list[str]:
    changed = []
    for place in places:
        if place.get("kind") not in COFFEE_KINDS:
            continue
        found = match_roaster(place, roasters)
        if not found:
            continue
        kind, roaster = found
        tags = list(place.get("tags") or [])
        if "Own roastery" not in tags:
            place["tags"] = [*tags, "Own roastery"]
        if isinstance(place.get("specialty"), dict):
            place["specialty"]["ownRoastery"] = True
        note = (place.get("note") or "").strip()
        sentence = roastery_sentence(kind, roaster)
        if not note or PLACEHOLDER_NOTE.search(note):
            place["note"] = sentence
        elif not ALREADY_SAID.search(note):  # e.g. "Their coffee is roasted at ..."
            place["note"] = f"{note} {sentence}"
        changed.append(f"{place['name']} ({kind}: {roaster['name']})")
    return changed


def fetch() -> dict[str, Any]:
    body = urllib.parse.urlencode({"data": QUERY}).encode()
    request = urllib.request.Request(OVERPASS_URL, data=body, headers={"User-Agent": "Motkarta-admin/1.0"})
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.load(response)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="refresh the OSM snapshot first")
    args = parser.parse_args()
    if args.fetch:
        payload = fetch()
        snapshot = {
            "source": "OpenStreetMap Overpass API",
            "license": "OpenStreetMap data is available under the Open Database License (ODbL).",
            "query": QUERY,
            "fetchedAt": datetime.now(UTC).isoformat(),
            "osmBase": payload.get("osm3s", {}).get("timestamp_osm_base"),
            "roasters": roasters_from_overpass(payload),
        }
        ROASTERS_FILE.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    roasters = json.loads(ROASTERS_FILE.read_text(encoding="utf-8"))["roasters"]
    raw = PLACES_FILE.read_text(encoding="utf-8")
    data = json.loads(raw)
    places = data["places"] if isinstance(data, dict) else data
    changed = apply(places, roasters)
    PLACES_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Marked {len(changed)} venues as roasting their own coffee:")
    for line in changed:
        print(f"  - {line}")


if __name__ == "__main__":
    main()
