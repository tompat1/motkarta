#!/usr/bin/env python3
"""Plan the merge of duplicate published rows in production D1 (roadmap phase 1).

Background: a re-import on 2026-09-22 added a second row for ~3,200 published
places that were imported on 2026-08-26. The newer row is the one the public
catalogue uses (its id is in public/data/places.json) and holds the tags,
photos, websites and hours; the older row holds the OSM id.

This script only READS production. It writes, for review:
  data/audit/merge-plan-<batch>.json   every pair, the decision and why
  data/audit/merge-plan-<batch>.md     summary and the pairs left for a human
  data/audit/merge-plan-<batch>.sql    the merge, for the auto pairs only
  data/audit/merge-plan-<batch>-undo.sql

The SQL is reversible: it records every moved child row and filled field in
audit_merge_* tables, marks the dropped row duplicate_resolution='merged'
(nothing is deleted), and writes no admin_review_events, so the merge does
not appear as human labels in the ML label export.

Usage: CLOUDFLARE_ACCOUNT_ID=... python3 scripts/plan_d1_duplicate_merge.py
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from scripts.audit_data_quality import AUDIT_DIR, PLACES_FILE, fetch_live_rows, live_duplicate_pairs  # noqa: E402

# Child tables that point at an establishment: (table, id column, establishment column).
CHILD_TABLES = [
    ("evidence_sources", "id", "establishment_id"),
    ("establishment_tags", "id", "establishment_id"),
    ("place_photos", "id", "place_id"),
    ("place_photo_uploads", "id", "place_id"),
    ("place_source_facts", "id", "place_id"),
    ("rating_snapshots", "id", "establishment_id"),
    ("score_snapshots", "id", "establishment_id"),
    ("engagement_snapshots", "id", "establishment_id"),
    ("recommendation_events", "id", "establishment_id"),
    ("admin_review_events", "id", "establishment_id"),
    ("admin_review_events", "id", "target_establishment_id"),
]
# Plain text columns copied from the dropped row when the kept row has none.
FILL_COLUMNS = ["address", "website", "opening_hours", "description", "district", "price_level", "price_sek"]


def child_counts() -> dict[str, Counter]:
    from motkarta.d1_remote import query

    counts: dict[str, Counter] = {}
    for table, _, column in CHILD_TABLES + [("specialty_coffee_attributes", "establishment_id", "establishment_id")]:
        rows = query(f"SELECT {column} AS place, COUNT(*) AS n FROM {table} WHERE {column} IS NOT NULL GROUP BY {column}")
        counts[f"{table}.{column}"] = Counter({r["place"]: r["n"] for r in rows})
    return counts


def richness(row: dict[str, Any], counts: dict[str, Counter]) -> int:
    filled = sum(1 for col in ("website", "opening_hours", "address") if str(row.get(col) or "").strip())
    return filled + sum(c.get(row["id"], 0) for c in counts.values())


def decide(pairs, counts, public_ids: set[int]) -> list[dict[str, Any]]:
    membership = Counter(i for a, b in pairs for i in (a["id"], b["id"]))
    decisions = []
    for a, b in pairs:
        reasons = []
        if a.get("duplicate_resolution") or b.get("duplicate_resolution"):
            reasons.append("an admin already decided (keep separate)")
        if membership[a["id"]] > 1 or membership[b["id"]] > 1:
            reasons.append("three or more copies")
        if a.get("osm_id") and b.get("osm_id") and (a["osm_id"], a.get("osm_type")) != (b["osm_id"], b.get("osm_type")):
            reasons.append("different OSM objects: may be two real places")
        for col, label in (("type", "type"), ("lifecycle_state", "publish state"), ("validation_label", "review label")):
            if (a.get(col) or "") != (b.get(col) or ""):
                reasons.append(f"{label} differs ({a.get(col)} / {b.get(col)})")
        in_public = [r for r in (a, b) if r["id"] in public_ids]
        older, newer = sorted((a, b), key=lambda r: (str(r.get("created_at")), r["id"]))
        if len(in_public) == 1:
            keep = in_public[0]
        elif in_public:
            keep = max((a, b), key=lambda r: (richness(r, counts), r["id"]))
            reasons.append("both ids in the public catalogue")
        elif str(newer.get("created_at"))[:10] > str(older.get("created_at"))[:10]:
            # Hidden from the public catalogue (chains, filtered places): keep the re-import, like the rest.
            keep = newer
        else:
            keep = max((a, b), key=lambda r: (richness(r, counts), r["id"]))
            reasons.append("neither id public and both imported the same day")
        drop = b if keep is a else a
        decisions.append({
            "keep": keep["id"],
            "drop": drop["id"],
            "name": keep.get("name"),
            "auto": not reasons,
            "reasons": reasons,
            "keepCreated": str(keep.get("created_at"))[:10],
            "dropCreated": str(drop.get("created_at"))[:10],
            "dropOsm": [drop.get("osm_type"), drop.get("osm_id")],
            "keepHasOsm": bool(keep.get("osm_id")),
            "moves": {k: counts[k].get(drop["id"], 0) for k in counts if counts[k].get(drop["id"], 0)},
        })
    return decisions


def sql_text(value: Any) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


PUBLISHED_LIVE = "SELECT id FROM establishments WHERE duplicate_resolution IS NULL AND lifecycle_state IN ('baseline','verified','featured')"


def build_sql(batch: str, auto: list[dict[str, Any]], live: str = PUBLISHED_LIVE, merged_set: str = "") -> tuple[str, str]:
    """`live` selects the ids a pair may still be merged from; `merged_set` adds columns to the merged row's update."""
    b = sql_text(batch)
    now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
    lines = [
        f"-- Merge {len(auto)} duplicate published rows (batch {batch}). Generated by scripts/plan_d1_duplicate_merge.py.",
        "-- Reversible: see the matching -undo.sql. Nothing is deleted.",
        "CREATE TABLE IF NOT EXISTS audit_merge_map (batch TEXT NOT NULL, drop_id INTEGER NOT NULL, keep_id INTEGER NOT NULL,"
        " drop_osm_type TEXT, drop_osm_id TEXT, drop_updated_at TEXT, PRIMARY KEY (batch, drop_id));",
        "CREATE TABLE IF NOT EXISTS audit_merge_moves (batch TEXT NOT NULL, tbl TEXT NOT NULL, col TEXT NOT NULL,"
        " row_key TEXT NOT NULL, from_id INTEGER NOT NULL, to_id INTEGER NOT NULL);",
        "CREATE INDEX IF NOT EXISTS audit_merge_moves_idx ON audit_merge_moves (batch, tbl, col, row_key);",
        "CREATE TABLE IF NOT EXISTS audit_merge_fills (batch TEXT NOT NULL, keep_id INTEGER NOT NULL, col TEXT NOT NULL, old_value);",
    ]
    for i in range(0, len(auto), 400):
        values = ",".join(f"({b},{d['drop']},{d['keep']})" for d in auto[i : i + 400])
        lines.append(f"INSERT OR IGNORE INTO audit_merge_map (batch, drop_id, keep_id) VALUES {values};")
    # Guard: skip pairs whose rows changed since the plan was made (already merged, unpublished or gone).
    # A row with any duplicate decision (merged, or kept separate by an admin) is never touched.
    # Rows already merged by an earlier run of this batch stay, so a second run changes nothing.
    lines.append(
        f"DELETE FROM audit_merge_map WHERE batch = {b} AND (drop_id NOT IN ({live}) OR keep_id NOT IN ({live}))"
        " AND NOT EXISTS (SELECT 1 FROM establishments e WHERE e.id = drop_id AND e.merged_into_establishment_id = keep_id);"
    )
    lines.append(
        f"UPDATE audit_merge_map SET drop_osm_type = (SELECT osm_type FROM establishments WHERE id = drop_id),"
        f" drop_osm_id = (SELECT osm_id FROM establishments WHERE id = drop_id),"
        f" drop_updated_at = (SELECT updated_at FROM establishments WHERE id = drop_id) WHERE batch = {b} AND drop_updated_at IS NULL;"
    )
    in_map = f"(SELECT drop_id FROM audit_merge_map WHERE batch = {b})"
    keep_of = lambda col: f"(SELECT m.keep_id FROM audit_merge_map m WHERE m.batch = {b} AND m.drop_id = {col})"  # noqa: E731

    for table, id_col, col in CHILD_TABLES:
        extra = ""
        if table == "establishment_tags":
            # A tag the kept row already has stays on the dropped row (hidden anyway).
            extra = (" AND NOT EXISTS (SELECT 1 FROM establishment_tags k WHERE k.establishment_id = m.keep_id"
                     " AND lower(k.tag) = lower(t.tag))")
        lines.append(
            f"INSERT INTO audit_merge_moves (batch, tbl, col, row_key, from_id, to_id) SELECT {b}, '{table}', '{col}',"
            f" CAST(t.{id_col} AS TEXT), t.{col}, m.keep_id FROM {table} t JOIN audit_merge_map m"
            f" ON m.batch = {b} AND t.{col} = m.drop_id{extra};"
        )
        moved = f"(SELECT row_key FROM audit_merge_moves WHERE batch = {b} AND tbl = '{table}' AND col = '{col}')"
        lines.append(f"UPDATE {table} SET {col} = {keep_of(col)} WHERE {col} IN {in_map} AND CAST({id_col} AS TEXT) IN {moved};")
    # Specialty attributes are one row per place: move only when the kept row has none.
    lines.append(
        f"INSERT INTO audit_merge_moves (batch, tbl, col, row_key, from_id, to_id) SELECT {b}, 'specialty_coffee_attributes',"
        f" 'establishment_id', CAST(s.establishment_id AS TEXT), s.establishment_id, m.keep_id FROM specialty_coffee_attributes s"
        f" JOIN audit_merge_map m ON m.batch = {b} AND s.establishment_id = m.drop_id"
        " WHERE NOT EXISTS (SELECT 1 FROM specialty_coffee_attributes k WHERE k.establishment_id = m.keep_id);"
    )
    lines.append(
        f"UPDATE specialty_coffee_attributes SET establishment_id = {keep_of('establishment_id')} WHERE establishment_id IN {in_map}"
        " AND CAST(establishment_id AS TEXT) IN"
        f" (SELECT row_key FROM audit_merge_moves WHERE batch = {b} AND tbl = 'specialty_coffee_attributes');"
    )
    # Fill empty fields on the kept row from the dropped one.
    for col in FILL_COLUMNS:
        lines.append(
            f"INSERT INTO audit_merge_fills (batch, keep_id, col, old_value) SELECT DISTINCT {b}, m.keep_id, '{col}', k.{col} FROM audit_merge_map m"
            f" JOIN establishments k ON k.id = m.keep_id JOIN establishments d ON d.id = m.drop_id"
            f" WHERE m.batch = {b} AND COALESCE(CAST(k.{col} AS TEXT), '') = '' AND COALESCE(CAST(d.{col} AS TEXT), '') <> '';"
        )
        lines.append(
            f"UPDATE establishments SET {col} = (SELECT d.{col} FROM audit_merge_map m JOIN establishments d ON d.id = m.drop_id"
            f" WHERE m.batch = {b} AND m.keep_id = establishments.id AND COALESCE(CAST(d.{col} AS TEXT), '') <> ''"
            f" ORDER BY m.drop_id LIMIT 1)"
            f" WHERE id IN (SELECT keep_id FROM audit_merge_fills WHERE batch = {b} AND col = '{col}');"
        )
    # The OSM id is unique: clear it on the dropped row, then give it to the kept row if that has none.
    lines.append(
        f"INSERT INTO audit_merge_fills (batch, keep_id, col) SELECT DISTINCT {b}, m.keep_id, 'osm' FROM audit_merge_map m"
        f" JOIN establishments k ON k.id = m.keep_id WHERE m.batch = {b} AND k.osm_id IS NULL AND m.drop_osm_id IS NOT NULL;"
    )
    lines.append(f"UPDATE establishments SET osm_type = NULL, osm_id = NULL WHERE id IN {in_map} AND osm_id IS NOT NULL"
                 f" AND id IN (SELECT m.drop_id FROM audit_merge_map m JOIN audit_merge_fills f ON f.batch = m.batch AND f.keep_id = m.keep_id"
                 f" AND f.col = 'osm' WHERE m.batch = {b});")
    lines.append(
        f"UPDATE establishments SET osm_type = (SELECT drop_osm_type FROM audit_merge_map m"
        f" WHERE m.batch = {b} AND m.keep_id = establishments.id AND m.drop_osm_id IS NOT NULL ORDER BY m.drop_id LIMIT 1),"
        f" osm_id = (SELECT drop_osm_id FROM audit_merge_map m"
        f" WHERE m.batch = {b} AND m.keep_id = establishments.id AND m.drop_osm_id IS NOT NULL ORDER BY m.drop_id LIMIT 1)"
        f" WHERE id IN (SELECT keep_id FROM audit_merge_fills WHERE batch = {b} AND col = 'osm');"
    )
    lines.append(
        f"UPDATE establishments SET duplicate_resolution = 'merged', merged_into_establishment_id = {keep_of('establishments.id')},{merged_set}"
        f" updated_at = {now} WHERE id IN {in_map} AND duplicate_resolution IS NULL;"
    )
    # Saved lists keep their places: a dropped id becomes the kept id (once, in the same position).
    lines.append("CREATE TABLE IF NOT EXISTS audit_merge_saved (batch TEXT NOT NULL, code TEXT NOT NULL, old_saved_ids TEXT NOT NULL,"
                 " PRIMARY KEY (batch, code));")
    refers = (f"EXISTS (SELECT 1 FROM json_each(sync_codes.saved_ids) j JOIN audit_merge_map m ON m.batch = {b}"
              " AND m.drop_id = j.value)")
    lines.append(f"INSERT OR IGNORE INTO audit_merge_saved (batch, code, old_saved_ids) SELECT {b}, code, saved_ids FROM sync_codes"
                 f" WHERE json_valid(saved_ids) AND {refers};")
    lines.append(
        "UPDATE sync_codes SET saved_ids = (SELECT json_group_array(pid) FROM (SELECT pid, MIN(pos) AS pos FROM"
        f" (SELECT COALESCE(m.keep_id, j.value) AS pid, CAST(j.key AS INTEGER) AS pos FROM json_each(sync_codes.saved_ids) j"
        f" LEFT JOIN audit_merge_map m ON m.batch = {b} AND m.drop_id = j.value) GROUP BY pid ORDER BY pos))"
        f" WHERE code IN (SELECT code FROM audit_merge_saved WHERE batch = {b}) AND {refers};"
    )
    apply_sql = "\n".join(lines) + "\n"

    undo = [f"-- Undo merge batch {batch}: restores every moved row and filled field, then forgets the batch."]
    undo.append(
        f"UPDATE establishments SET duplicate_resolution = NULL, merged_into_establishment_id = NULL, updated_at ="
        f" (SELECT drop_updated_at FROM audit_merge_map m WHERE m.batch = {b} AND m.drop_id = establishments.id) WHERE id IN {in_map};"
    )
    undo.append(f"UPDATE establishments SET osm_type = NULL, osm_id = NULL WHERE id IN (SELECT keep_id FROM audit_merge_fills WHERE batch = {b} AND col = 'osm');")
    undo.append(
        f"UPDATE establishments SET osm_type = (SELECT drop_osm_type FROM audit_merge_map m WHERE m.batch = {b} AND m.drop_id = establishments.id),"
        f" osm_id = (SELECT drop_osm_id FROM audit_merge_map m WHERE m.batch = {b} AND m.drop_id = establishments.id)"
        f" WHERE id IN (SELECT m.drop_id FROM audit_merge_map m JOIN audit_merge_fills f ON f.batch = m.batch AND f.keep_id = m.keep_id"
        f" AND f.col = 'osm' WHERE m.batch = {b});"
    )
    for col in FILL_COLUMNS:
        undo.append(
            f"UPDATE establishments SET {col} = (SELECT f.old_value FROM audit_merge_fills f WHERE f.batch = {b} AND f.col = '{col}'"
            f" AND f.keep_id = establishments.id) WHERE id IN (SELECT keep_id FROM audit_merge_fills WHERE batch = {b} AND col = '{col}');"
        )
    for table, id_col, col in CHILD_TABLES + [("specialty_coffee_attributes", "establishment_id", "establishment_id")]:
        undo.append(
            f"UPDATE {table} SET {col} = (SELECT mv.from_id FROM audit_merge_moves mv WHERE mv.batch = {b} AND mv.tbl = '{table}'"
            f" AND mv.col = '{col}' AND mv.to_id = {table}.{col} AND mv.row_key = CAST({table}.{id_col} AS TEXT))"
            f" WHERE CAST({id_col} AS TEXT) IN (SELECT row_key FROM audit_merge_moves WHERE batch = {b} AND tbl = '{table}' AND col = '{col}');"
        )
    undo.append(f"UPDATE sync_codes SET saved_ids = (SELECT old_saved_ids FROM audit_merge_saved a WHERE a.batch = {b}"
                f" AND a.code = sync_codes.code) WHERE code IN (SELECT code FROM audit_merge_saved WHERE batch = {b});")
    for t in ("audit_merge_saved", "audit_merge_moves", "audit_merge_fills", "audit_merge_map"):
        undo.append(f"DELETE FROM {t} WHERE batch = {b};")
    return apply_sql, "\n".join(undo) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--batch", default=f"dup-{datetime.now(UTC):%Y-%m-%d}")
    args = parser.parse_args()

    rows = fetch_live_rows()
    pairs = live_duplicate_pairs(rows)
    counts = child_counts()
    catalogue = json.loads(PLACES_FILE.read_text(encoding="utf-8"))
    public_ids = {p["id"] for p in (catalogue["places"] if isinstance(catalogue, dict) else catalogue)}
    decisions = decide(pairs, counts, public_ids)
    auto = [d for d in decisions if d["auto"]]
    review = [d for d in decisions if not d["auto"]]

    AUDIT_DIR.mkdir(parents=True, exist_ok=True)
    base = AUDIT_DIR / f"merge-plan-{args.batch}"
    apply_sql, undo_sql = build_sql(args.batch, auto)
    base.with_suffix(".sql").write_text(apply_sql, encoding="utf-8")
    Path(f"{base}-undo.sql").write_text(undo_sql, encoding="utf-8")
    base.with_suffix(".json").write_text(json.dumps({"batch": args.batch, "generatedAt": datetime.now(UTC).isoformat(),
                                                     "pairs": decisions}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    from motkarta.d1_remote import query

    drop_ids = {d["drop"] for d in auto}
    saved_refs = 0
    for code in query("SELECT saved_ids FROM sync_codes"):
        try:
            saved_refs += sum(1 for i in json.loads(code["saved_ids"] or "[]") if int(i) in drop_ids)
        except (TypeError, ValueError):
            continue

    moved = Counter()
    for d in auto:
        moved.update(d["moves"])
    reason_counts = Counter(r.split(" (")[0] for d in review for r in d["reasons"])
    keep_newer = sum(1 for d in auto if d["keepCreated"] > d["dropCreated"])
    osm_gain = sum(1 for d in auto if not d["keepHasOsm"] and d["dropOsm"][1])
    md = [
        f"# Duplicate merge plan, batch {args.batch}",
        "",
        f"- Duplicate pairs found: **{len(decisions)}**",
        f"- Merge automatically: **{len(auto)}** (the copy in the public catalogue, else the newer import; {keep_newer} keep the newer row)",
        f"- Left for a human: **{len(review)}**",
        f"- OSM ids moved onto the kept row: {osm_gain}",
        f"- Saved lists (sync codes) that point at a dropped row: {saved_refs}",
        "",
        "## Child rows that move onto the kept row (auto pairs)",
        "",
        "| table.column | rows |",
        "|---|---:|",
        *[f"| {k} | {v} |" for k, v in moved.most_common()],
        "",
        "Tags the kept row already has, and specialty attributes when the kept row has its own, stay on the merged row.",
        "",
        "## Why pairs are left for a human",
        "",
        "| reason | pairs |",
        "|---|---:|",
        *[f"| {k} | {v} |" for k, v in reason_counts.most_common()],
        "",
        "## Pairs left for a human",
        "",
        "| keep | drop | name | reasons |",
        "|---:|---:|---|---|",
        *[f"| {d['keep']} | {d['drop']} | {d['name']} | {'; '.join(d['reasons'])} |" for d in review],
        "",
    ]
    base.with_suffix(".md").write_text("\n".join(md), encoding="utf-8")
    print("\n".join(md[:7]))
    print(f"\nWrote {base.relative_to(ROOT)}.{{json,md,sql}} and -undo.sql")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
