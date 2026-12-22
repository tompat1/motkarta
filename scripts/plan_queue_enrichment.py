#!/usr/bin/env python3
"""Plan filling in missing data for the admin review queue (roadmap phase 3).

Most queued candidates lack the facts a reviewer needs: an address, a website,
opening hours. This script fills the empty fields from open data:

  OpenStreetMap   data/raw/osm_stockholm_food_places.json (ODbL): address,
                  website, opening hours and the OSM identity
  Nominatim       reverse geocoding of the candidate's own position (ODbL),
                  only with --reverse-geocode, cached in data/raw/
                  nominatim_reverse.json: street address for rows that have
                  none after the OSM step

A match must be strict, because a wrong opening time is worse than none: the
names are equal, or one name's distinctive words all appear in the other, and
the positions are at most 80 m apart. An OSM object that already belongs to a
published place means the candidate is that place: it is listed for merging.

Only empty fields are filled. Nothing is overwritten, no admin_review_events
are written, and every filled field is recorded in audit_enrich for undo.

This script only READS production. It writes data/audit/enrich-plan-<batch>.{json,md,sql}
and -undo.sql for review.

Usage: CLOUDFLARE_ACCOUNT_ID=... python3 scripts/plan_queue_enrichment.py [--reverse-geocode]
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from motkarta.catalog_reconcile import _haversine_meters  # noqa: E402
from scripts.audit_data_quality import AUDIT_DIR, PLACES_FILE, is_published_row, normalized_name  # noqa: E402
from scripts.plan_review_queue_triage import QUEUE_COLUMNS, in_queue, name_tokens, sql_text  # noqa: E402

OSM_FILE = ROOT / "data" / "raw" / "osm_stockholm_food_places.json"
NOMINATIM_CACHE = ROOT / "data" / "raw" / "nominatim_reverse.json"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/reverse"
MATCH_METERS = 80
FILL_COLUMNS = ("address", "website", "opening_hours")


def osm_position(element: dict[str, Any]) -> tuple[float | None, float | None]:
    center = element.get("center") or {}
    return element.get("lat", center.get("lat")), element.get("lon", center.get("lon"))


def osm_address(tags: dict[str, str]) -> str | None:
    street, number = tags.get("addr:street"), tags.get("addr:housenumber")
    return f"{street} {number}" if street and number else None


def names_match(a: Any, b: Any) -> bool:
    ta, tb = name_tokens(a), name_tokens(b)
    return bool(ta and tb) and (ta <= tb or tb <= ta)


class OsmIndex:
    def __init__(self, elements: list[dict[str, Any]]):
        self.elements = [e for e in elements if (e.get("tags") or {}).get("name") and osm_position(e)[0] is not None]

    def match(self, row: dict[str, Any]) -> tuple[dict[str, Any], float] | None:
        lat, lon = row.get("latitude"), row.get("longitude")
        if lat is None or lon is None:
            return None
        best = None
        for element in self.elements:
            elat, elon = osm_position(element)
            if abs(elat - lat) > 0.001 or abs(elon - lon) > 0.002:
                continue
            distance = _haversine_meters(lat, lon, elat, elon)
            if distance <= MATCH_METERS and names_match(row.get("name"), element["tags"]["name"]):
                if best is None or distance < best[1]:
                    best = (element, distance)
        return best


def plan(rows: list[dict[str, Any]], osm: OsmIndex, reverse: dict[str, str],
         static_places: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    owners = {(r.get("osm_type"), str(r.get("osm_id"))): r for r in rows if r.get("osm_id")}
    # The places API matches public/data/places.json to D1 rows by OSM identity, so a candidate holding
    # the OSM id of a static place would hide that place from the map.
    for place in static_places or []:
        kind, _, number = str(place.get("osmIdentity") or "").partition(":")
        if number and (kind, number) not in owners:
            owners[(kind, number)] = {**place, "lifecycle_state": place.get("lifecycleState") or "baseline"}
    decisions = []
    for row in rows:
        if not in_queue(row):
            continue
        fills: dict[str, tuple[str, str]] = {}
        merge_into = renamed = None
        hit = osm.match(row)
        if hit:
            element, distance = hit
            key = (element["type"], str(element["id"]))
            owner = owners.get(key)
            if owner and owner["id"] != row["id"]:
                # The published place holds this OSM object. With a matching name it is the same place;
                # with another name the venue has probably changed hands and the published place needs a look.
                if is_published_row(owner) and normalized_name(row.get("name")) == normalized_name(owner.get("name")):
                    merge_into = owner["id"]
                elif is_published_row(owner) and names_match(row.get("name"), owner.get("name")):
                    # Shares only some words, often a district name: a person decides.
                    renamed = {"id": owner["id"], "name": owner.get("name"), "osmName": element["tags"]["name"], "kind": "probably the same"}
                elif is_published_row(owner):
                    renamed = {"id": owner["id"], "name": owner.get("name"), "osmName": element["tags"]["name"], "kind": "renamed or closed"}
            else:
                tags = element["tags"]
                source = f"OpenStreetMap {element['type']}/{element['id']} ({distance:.0f} m)"
                for column, value in (
                    ("address", osm_address(tags)),
                    ("website", tags.get("website") or tags.get("contact:website")),
                    ("opening_hours", tags.get("opening_hours")),
                ):
                    if value and not str(row.get(column) or "").strip():
                        fills[column] = (value.strip(), source)
                if not row.get("osm_id"):
                    fills["osm"] = (f"{element['type']}:{element['id']}", source)
        if "address" not in fills and not str(row.get("address") or "").strip() and str(row["id"]) in reverse:
            fills["address"] = (reverse[str(row["id"])], "Nominatim reverse geocoding of the candidate position")
        if fills or merge_into or renamed:
            decisions.append({"id": row["id"], "name": row.get("name"), "mergeInto": merge_into, "renamedPublished": renamed,
                              "fills": {k: {"value": v, "source": s} for k, (v, s) in fills.items()}})
    # Two queued rows on one OSM object are duplicates of each other: neither gets the (unique) OSM id.
    shared = Counter(d["fills"]["osm"]["value"] for d in decisions if "osm" in d["fills"])
    for d in decisions:
        if "osm" in d["fills"] and shared[d["fills"]["osm"]["value"]] > 1:
            d["sameOsmAs"] = d["fills"].pop("osm")["value"]
    return [d for d in decisions if d["fills"] or d["mergeInto"] or d.get("renamedPublished") or d.get("sameOsmAs")]


def reverse_geocode(rows: list[dict[str, Any]], osm: OsmIndex) -> dict[str, str]:
    """Street address for queued rows that still lack one. Cached; at most one request a second."""
    cache: dict[str, str | None] = json.loads(NOMINATIM_CACHE.read_text(encoding="utf-8")) if NOMINATIM_CACHE.exists() else {}
    todo = [r for r in rows if in_queue(r) and not str(r.get("address") or "").strip() and r.get("latitude") is not None
            and str(r["id"]) not in cache]
    for row in todo:
        query = urllib.parse.urlencode({"lat": row["latitude"], "lon": row["longitude"], "format": "jsonv2", "zoom": 18,
                                        "addressdetails": 1})
        request = urllib.request.Request(f"{NOMINATIM_URL}?{query}", headers={"User-Agent": "motkarta-data-audit/1.0"})
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                address = json.load(response).get("address") or {}
            road, number = address.get("road") or address.get("pedestrian"), address.get("house_number")
            cache[str(row["id"])] = f"{road} {number}" if road and number else None
        except (OSError, ValueError):
            cache[str(row["id"])] = None
        NOMINATIM_CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        time.sleep(1.1)
    return {k: v for k, v in cache.items() if v}


def build_sql(batch: str, decisions: list[dict[str, Any]]) -> tuple[str, str]:
    b = sql_text(batch)
    now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
    lines = [
        f"-- Review-queue enrichment, batch {batch}. Generated by scripts/plan_queue_enrichment.py.",
        "-- Fills empty fields only. Reversible: see the matching -undo.sql.",
        "CREATE TABLE IF NOT EXISTS audit_enrich (batch TEXT NOT NULL, id INTEGER NOT NULL, col TEXT NOT NULL, new_value TEXT,"
        " source TEXT, old_value, applied INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (batch, id, col));",
    ]
    values = []
    for d in decisions:
        for column, fill in d["fills"].items():
            values.append(f"({b},{d['id']},{sql_text(column)},{sql_text(fill['value'])},{sql_text(fill['source'])})")
        if d["mergeInto"]:
            values.append(f"({b},{d['id']},'merge_into',{sql_text(str(d['mergeInto']))},'OpenStreetMap object of a published place')")
    for i in range(0, len(values), 200):
        lines.append(f"INSERT OR IGNORE INTO audit_enrich (batch, id, col, new_value, source) VALUES {','.join(values[i : i + 200])};")
    pending = f"batch = {b} AND applied = 0"
    queued = ("SELECT id FROM establishments WHERE lifecycle_state = 'candidate' AND duplicate_resolution IS NULL"
              " AND COALESCE(validation_label, '') != 'closed_wrong_category' AND COALESCE(chain_status, '') != 'chain'")
    lines.append(f"DELETE FROM audit_enrich WHERE {pending} AND id NOT IN ({queued});")
    for column in FILL_COLUMNS:
        # A field someone filled since the plan was made is kept.
        lines.append(f"DELETE FROM audit_enrich WHERE {pending} AND col = '{column}' AND id IN"
                     f" (SELECT id FROM establishments WHERE COALESCE(TRIM({column}), '') != '');")
    lines.append(f"DELETE FROM audit_enrich WHERE {pending} AND col = 'osm' AND (id IN (SELECT id FROM establishments WHERE osm_id IS NOT NULL)"
                 " OR new_value IN (SELECT osm_type || ':' || osm_id FROM establishments WHERE osm_id IS NOT NULL));")
    lines.append(f"DELETE FROM audit_enrich WHERE {pending} AND col = 'osm' AND new_value IN (SELECT new_value FROM audit_enrich"
                 f" WHERE {pending} AND col = 'osm' GROUP BY new_value HAVING COUNT(*) > 1);")
    lines.append(f"DELETE FROM audit_enrich WHERE {pending} AND col = 'merge_into' AND CAST(new_value AS INTEGER) NOT IN"
                 " (SELECT id FROM establishments WHERE lifecycle_state IN ('baseline', 'verified', 'featured') AND duplicate_resolution IS NULL);")
    lines.append(f"INSERT OR IGNORE INTO audit_enrich (batch, id, col, source) SELECT DISTINCT batch, id, 'updated_at', 'timestamp'"
                 f" FROM audit_enrich WHERE {pending} AND col IN ('address', 'website', 'opening_hours', 'osm');")
    lines.append(f"UPDATE audit_enrich SET old_value = (SELECT updated_at FROM establishments e WHERE e.id = audit_enrich.id)"
                 f" WHERE {pending} AND col = 'updated_at';")
    for column in FILL_COLUMNS:
        lines.append(f"UPDATE audit_enrich SET old_value = (SELECT {column} FROM establishments e WHERE e.id = audit_enrich.id)"
                     f" WHERE {pending} AND col = '{column}';")
        lines.append(f"UPDATE establishments SET {column} = (SELECT new_value FROM audit_enrich a WHERE a.batch = {b} AND a.applied = 0"
                     f" AND a.col = '{column}' AND a.id = establishments.id), updated_at = {now}"
                     f" WHERE id IN (SELECT id FROM audit_enrich WHERE {pending} AND col = '{column}');")
    osm_value = f"(SELECT new_value FROM audit_enrich a WHERE a.batch = {b} AND a.applied = 0 AND a.col = 'osm' AND a.id = establishments.id)"
    lines.append(f"UPDATE establishments SET osm_type = substr({osm_value}, 1, instr({osm_value}, ':') - 1),"
                 f" osm_id = substr({osm_value}, instr({osm_value}, ':') + 1)"
                 f" WHERE id IN (SELECT id FROM audit_enrich WHERE {pending} AND col = 'osm');")
    lines.append(f"UPDATE audit_enrich SET old_value = (SELECT updated_at FROM establishments e WHERE e.id = audit_enrich.id)"
                 f" WHERE {pending} AND col = 'merge_into';")
    lines.append("UPDATE establishments SET duplicate_resolution = 'merged', candidate_review_status = 'merged_duplicate',"
                 f" merged_into_establishment_id = (SELECT CAST(new_value AS INTEGER) FROM audit_enrich a WHERE a.batch = {b}"
                 f" AND a.applied = 0 AND a.col = 'merge_into' AND a.id = establishments.id), updated_at = {now}"
                 f" WHERE id IN (SELECT id FROM audit_enrich WHERE {pending} AND col = 'merge_into');")
    lines.append(f"UPDATE audit_enrich SET applied = 1 WHERE {pending};")
    apply_sql = "\n".join(lines) + "\n"

    done = f"batch = {b} AND applied = 1"
    undo = [f"-- Undo review-queue enrichment batch {batch}."]
    for column in FILL_COLUMNS:
        undo.append(f"UPDATE establishments SET {column} = (SELECT old_value FROM audit_enrich a WHERE a.batch = {b} AND a.col = '{column}'"
                    f" AND a.id = establishments.id) WHERE id IN (SELECT id FROM audit_enrich WHERE {done} AND col = '{column}');")
    undo.append(f"UPDATE establishments SET osm_type = NULL, osm_id = NULL WHERE id IN (SELECT id FROM audit_enrich WHERE {done} AND col = 'osm');")
    undo.append(f"UPDATE establishments SET updated_at = (SELECT old_value FROM audit_enrich a WHERE a.batch = {b} AND a.col = 'updated_at'"
                f" AND a.id = establishments.id) WHERE id IN (SELECT id FROM audit_enrich WHERE {done} AND col = 'updated_at');")
    undo.append("UPDATE establishments SET duplicate_resolution = NULL, merged_into_establishment_id = NULL, candidate_review_status = NULL,"
                f" updated_at = (SELECT old_value FROM audit_enrich a WHERE a.batch = {b} AND a.col = 'merge_into' AND a.id = establishments.id)"
                f" WHERE id IN (SELECT id FROM audit_enrich WHERE {done} AND col = 'merge_into');")
    undo.append(f"DELETE FROM audit_enrich WHERE batch = {b};")
    return apply_sql, "\n".join(undo) + "\n"


def main() -> int:
    from motkarta.d1_remote import query

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--batch", default=f"enrich-{datetime.now(UTC):%Y-%m-%d}")
    parser.add_argument("--reverse-geocode", action="store_true", help="look up missing addresses with Nominatim (1 request/second)")
    args = parser.parse_args()

    rows = query(f"SELECT {QUEUE_COLUMNS}, opening_hours, osm_type, osm_id FROM establishments")
    osm = OsmIndex(json.loads(OSM_FILE.read_text(encoding="utf-8"))["elements"])
    reverse = reverse_geocode(rows, osm) if args.reverse_geocode else {}
    static = json.loads(PLACES_FILE.read_text(encoding="utf-8"))
    decisions = plan(rows, osm, reverse, static["places"] if isinstance(static, dict) else static)

    AUDIT_DIR.mkdir(parents=True, exist_ok=True)
    base = AUDIT_DIR / f"enrich-plan-{args.batch}"
    apply_sql, undo_sql = build_sql(args.batch, decisions)
    base.with_suffix(".sql").write_text(apply_sql, encoding="utf-8")
    Path(f"{base}-undo.sql").write_text(undo_sql, encoding="utf-8")
    base.with_suffix(".json").write_text(json.dumps({"batch": args.batch, "rows": decisions}, ensure_ascii=False, indent=2) + "\n",
                                         encoding="utf-8")

    queue = sum(1 for r in rows if in_queue(r))
    fills = Counter(f"{c} from {'Nominatim' if v['source'].startswith('Nominatim') else 'OpenStreetMap'}"
                    for d in decisions for c, v in d["fills"].items())
    merges = [d for d in decisions if d["mergeInto"]]
    md = [f"# Review-queue enrichment plan, batch {args.batch}", "",
          f"Queue today: **{queue}**. Rows that gain data: **{sum(1 for d in decisions if d['fills'])}**."
          f" Rows that are already on the map: **{len(merges)}**."
          f" Candidates that touch a published place, for review: **{sum(1 for d in decisions if d.get('renamedPublished'))}**.", "",
          "| field | rows |", "|---|---:|", *[f"| {k} | {v} |" for k, v in fills.most_common()], "",
          "## Already on the map (merged)", "", "| id | name | published id |", "|---:|---|---:|",
          *[f"| {d['id']} | {d['name']} | {d['mergeInto']} |" for d in merges], "",
          "## Queued candidates whose OSM object belongs to a published place (no change, for review)", "",
          "'renamed or closed': OSM now names the published place's object like the candidate."
          " 'probably the same': the names share only some words.", "",
          "| published id | published name | name in OSM now | queued | kind |", "|---:|---|---|---|---|",
          *[f"| {d['renamedPublished']['id']} | {d['renamedPublished']['name']} | {d['renamedPublished']['osmName']} | {d['name']} | {d['renamedPublished']['kind']} |"
            for d in decisions if d.get("renamedPublished")], "",
          "## Queued candidates on the same OSM object (likely duplicates of each other, for review)", "",
          "| id | name | OSM object |", "|---:|---|---|",
          *[f"| {d['id']} | {d['name']} | {d['sameOsmAs']} |" for d in sorted(decisions, key=lambda d: d.get("sameOsmAs") or "") if d.get("sameOsmAs")], "",
          "## Filled fields", "", "| id | name | field | value | source |", "|---:|---|---|---|---|",
          *[f"| {d['id']} | {d['name']} | {c} | {v['value']} | {v['source']} |" for d in decisions for c, v in d["fills"].items()]]
    base.with_suffix(".md").write_text("\n".join(md) + "\n", encoding="utf-8")
    print("\n".join(md[:7 + len(fills)]))
    print(f"\nWrote {base.relative_to(ROOT)}.{{json,md,sql}} and -undo.sql")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
