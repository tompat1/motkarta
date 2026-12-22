#!/usr/bin/env python3
"""Data-quality audit for the Motkarta catalogue (roadmap phase 0).

Reports problems with counts and examples; it changes nothing. Checks the
published catalogue (public/data/places.json) and, with --live, the production
D1 database (read-only, see motkarta/d1_remote.py).

Usage:
  python3 scripts/audit_data_quality.py                 # catalogue checks only
  CLOUDFLARE_ACCOUNT_ID=... python3 scripts/audit_data_quality.py --live
  python3 scripts/audit_data_quality.py --fail-on duplicate_same_spot   # exit 1 if any

Writes data/audit/<date>.json and prints a summary table.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from motkarta.catalog_reconcile import (  # noqa: E402
    _haversine_meters,
    has_specific_street_address,
    independent_curated_sources,
    is_same_physical_branch,
)

PLACES_FILE = ROOT / "public" / "data" / "places.json"
AUDIT_DIR = ROOT / "data" / "audit"
# Greater Stockholm, the same box the admin geocoder uses.
LAT_MIN, LAT_MAX, LON_MIN, LON_MAX = 59.05, 59.65, 17.55, 18.75
LOW_VISIBILITY_REASON = "it has lower local visibility"
# Mirrors src/app/shared.ts isInternalDiagnosticNote: notes the app hides from visitors.
DIAGNOSTIC_NOTE = re.compile(
    r"source enrichment|imported from|openstreetmap|google places|added through|added via|quality scoring|"
    r"baseline review|pending community submission|not independently verified",
    re.IGNORECASE,
)
PLACEHOLDER_NOTE = re.compile(r"gold standard specialty coffee venue", re.IGNORECASE)
SPECIALTY_SOURCES = re.compile(r"specialty coffee sweden|white guide|husa|sveriges bästa|visit stockholm|thatsup", re.IGNORECASE)
EXAMPLES = 5

# Review-queue triage: kitchens in the municipal register that are not public places to eat.
NOT_PUBLIC_KITCHEN = [
    ("care_home_or_hospital", re.compile(r"omsorg|vård|äldreboende|servicehus|gruppbostad|sjukhus|hospice|\bLSS\b", re.I)),
    ("school_or_preschool", re.compile(r"förskol|skola\b|skolan\b|gymnasi|fritids|\bschool\b|universitet|högskola", re.I)),
    ("staff_canteen_or_event", re.compile(r"personalmatsal|personalrestaurang|food & co|compass group|sodexo|eurest|konferens|catering", re.I)),
    ("shop_kiosk_or_fuel", re.compile(r"\bica\b|\bcoop\b|hemköp|willys|lidl|pressbyrån|7-eleven|circle k|direkten|\blivs\b|kiosk|preem|okq8", re.I)),
]


def normalized_name(name: Any) -> str:
    text = unicodedata.normalize("NFKD", str(name or "").lower())
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).replace("&", " ")
    text = re.sub(r",.*$", "", text)  # "Restaurang Spisen, Postiljonvägen 6" -> "restaurang spisen"
    text = re.sub(r"[^a-z0-9]+", " ", text)
    text = re.sub(r"\b(restaurang|restaurant|cafe|kafe|bar|ab|stockholm)\b", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _example(place: dict[str, Any], **extra: Any) -> dict[str, Any]:
    return {"id": place.get("id"), "name": place.get("name"), **extra}


def _finding(items: list[dict[str, Any]], description: str, severity: str) -> dict[str, Any]:
    return {"count": len(items), "severity": severity, "description": description, "examples": items[:EXAMPLES], "all": items}


def catalogue_checks(places: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    checks: dict[str, dict[str, Any]] = {}

    by_name: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for place in places:
        key = normalized_name(place.get("name"))
        if len(key) >= 3:
            by_name[key].append(place)
    dupes, conflicts = [], []
    for group in by_name.values():
        for i, a in enumerate(group):
            for b in group[i + 1 :]:
                dist = None
                if all(isinstance(p.get(k), (int, float)) for p in (a, b) for k in ("latitude", "longitude")):
                    dist = round(_haversine_meters(a["latitude"], a["longitude"], b["latitude"], b["longitude"]))
                pair = {"ids": [a.get("id"), b.get("id")], "names": [a.get("name"), b.get("name")], "distanceM": dist}
                if dist is not None and dist < 120:
                    dupes.append(pair)
                elif dist is not None and dist > 300 and is_same_physical_branch(a, b):
                    # Same name and street address, yet the pins are far apart: one address or pin is wrong
                    # (often a chain's head-office address copied onto every branch).
                    conflicts.append({**pair, "address": a.get("address")})
    checks["duplicate_same_spot"] = _finding(dupes, "Same place listed twice: same name, pins under 120 m apart", "high")
    checks["address_pin_conflict"] = _finding(
        conflicts, "Same name and address but pins over 300 m apart: the address or a pin is wrong", "high"
    )

    by_osm: dict[str, list[Any]] = defaultdict(list)
    for place in places:
        if place.get("osmIdentity"):
            by_osm[place["osmIdentity"]].append(place.get("id"))
    shared = [{"osmIdentity": k, "ids": v} for k, v in by_osm.items() if len(v) > 1]
    checks["duplicate_osm_identity"] = _finding(shared, "Two places claim the same OpenStreetMap object", "high")

    bad_coords = []
    for place in places:
        lat, lon = place.get("latitude"), place.get("longitude")
        if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)) or (lat == 0 and lon == 0):
            bad_coords.append(_example(place, problem="missing"))
        elif not (LAT_MIN <= lat <= LAT_MAX and LON_MIN <= lon <= LON_MAX):
            bad_coords.append(_example(place, problem="outside greater Stockholm", latitude=lat, longitude=lon))
    checks["invalid_coordinates"] = _finding(bad_coords, "Pin missing or outside greater Stockholm", "high")

    no_street = [_example(place, address=place.get("address")) for place in places if not has_specific_street_address(place.get("address"))]
    checks["address_without_street"] = _finding(no_street, "No street address, so the pin cannot be checked against it", "medium")

    no_desc = [_example(place) for place in places if not place.get("note") or DIAGNOSTIC_NOTE.search(place.get("note") or "")]
    checks["no_public_description"] = _finding(no_desc, "No description a visitor can see (card shows the generated fact line)", "medium")

    placeholder = [_example(place, note=place.get("note")) for place in places if PLACEHOLDER_NOTE.search(place.get("note") or "")]
    checks["placeholder_description"] = _finding(placeholder, "Description is pipeline boilerplate, not about the place", "medium")

    unbacked = []
    for place in places:
        spec = place.get("specialty") or {}
        if not spec.get("specialtyVerified"):
            continue
        sources_text = " ".join([*(place.get("tags") or []), str(place.get("evidenceLabel") or "")])
        if not SPECIALTY_SOURCES.search(sources_text) and not place.get("sourceFacts"):
            unbacked.append(_example(place, claims=[k for k, v in spec.items() if v is True or (isinstance(v, list) and v)]))
    checks["unbacked_specialty_claims"] = _finding(unbacked, "Specialty-coffee claims with no source that could back them", "high")

    stale = []
    for place in places:
        reasons = place.get("discoveryReasons") or []
        if LOW_VISIBILITY_REASON in reasons and (str(place.get("website") or "").strip() or independent_curated_sources(place)):
            stale.append(_example(place))
    checks["stale_low_visibility"] = _finding(stale, "Says 'lower local visibility' although it has a website or curated source", "low")
    return checks


LIVE_COLUMNS = (
    "id, name, type, latitude, longitude, address, website, opening_hours, osm_type, osm_id, created_at, "
    "lifecycle_state, validation_label, candidate_source_type, duplicate_resolution, merged_into_establishment_id"
)


def fetch_live_rows() -> list[dict[str, Any]]:
    """Every establishment row in one read (a few thousand rows). Pairing happens here, not in SQL:
    a self-join on this table reads tens of millions of rows."""
    from motkarta.d1_remote import query

    return query(f"SELECT {LIVE_COLUMNS} FROM establishments")


def is_published_row(row: dict[str, Any]) -> bool:
    return row.get("lifecycle_state") in {"baseline", "verified", "featured"} and row.get("duplicate_resolution") != "merged"


def live_duplicate_pairs(rows: list[dict[str, Any]]) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    """Published rows with the same name (case-insensitive) within ~50 m: the D1 duplicate rule."""
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        if is_published_row(row) and isinstance(row.get("latitude"), (int, float)) and isinstance(row.get("longitude"), (int, float)):
            groups[str(row.get("name") or "").strip().lower()].append(row)
    pairs = []
    for group in groups.values():
        group.sort(key=lambda r: r["id"])
        for i, a in enumerate(group):
            for b in group[i + 1 :]:
                if abs(a["latitude"] - b["latitude"]) < 0.0005 and abs(a["longitude"] - b["longitude"]) < 0.0005:
                    pairs.append((a, b))
    return pairs


def live_checks(rows: list[dict[str, Any]] | None = None) -> dict[str, dict[str, Any]]:
    rows = rows if rows is not None else fetch_live_rows()
    checks: dict[str, dict[str, Any]] = {}
    published = [r for r in rows if is_published_row(r)]
    distinct = {(str(r.get("name") or "").lower(), round(r.get("latitude") or 0, 3), round(r.get("longitude") or 0, 3)) for r in published}
    pairs = [{"ids": [a["id"], b["id"]], "name": a.get("name")} for a, b in live_duplicate_pairs(rows)]
    checks["d1_duplicate_rows"] = _finding(
        pairs, f"Published rows stored twice in D1 ({len(published)} rows, {len(distinct)} distinct places)", "high"
    )

    candidates = [r for r in rows if r.get("lifecycle_state") == "candidate" and r.get("duplicate_resolution") != "merged"]
    buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in candidates:
        bucket = next((label for label, pattern in NOT_PUBLIC_KITCHEN if pattern.search(row.get("name") or "")), None)
        if bucket:
            buckets[f"archive:{bucket}"].append(row)
        elif not row.get("address"):
            buckets["needs_address"].append(row)
        else:
            buckets[f"review:{row.get('candidate_source_type') or 'unknown'}"].append(row)
    summary = [
        {"bucket": k, "count": len(v), "examples": [r["name"] for r in v[:3]]}
        for k, v in sorted(buckets.items(), key=lambda kv: -len(kv[1]))
    ]
    checks["review_queue"] = {
        "count": len(candidates),
        "severity": "medium",
        "description": "Candidates waiting for review, by suggested triage bucket",
        "examples": summary,
        "all": summary,
    }
    return checks


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--live", action="store_true", help="also audit the production D1 database (read-only)")
    parser.add_argument("--fail-on", nargs="*", default=[], help="exit 1 if any of these checks finds something")
    parser.add_argument("--no-write", action="store_true", help="print only, do not write data/audit/<date>.json")
    args = parser.parse_args()

    data = json.loads(PLACES_FILE.read_text(encoding="utf-8"))
    places = data["places"] if isinstance(data, dict) else data
    checks = catalogue_checks(places)
    if args.live:
        checks.update(live_checks())

    report = {"generatedAt": datetime.now(UTC).isoformat(), "catalogueSize": len(places), "live": args.live, "checks": checks}
    if not args.no_write:
        AUDIT_DIR.mkdir(parents=True, exist_ok=True)
        out = AUDIT_DIR / f"{datetime.now(UTC):%Y-%m-%d}.json"
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Report: {out.relative_to(ROOT)}")

    print(f"\nCatalogue: {len(places)} places{' + live D1' if args.live else ''}\n")
    print(f"{'check':30} {'count':>6}  {'severity':8}  description")
    for name, finding in checks.items():
        print(f"{name:30} {finding['count']:>6}  {finding['severity']:8}  {finding['description']}")
    failed = [name for name in args.fail_on if checks.get(name, {}).get("count")]
    if failed:
        print(f"\nFailing checks: {', '.join(failed)}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
