#!/usr/bin/env python3
"""Plan the merge of duplicate candidates inside the admin review queue.

Two or more queued candidates that match the same OpenStreetMap object (same name words, within 80 m,
see scripts/plan_queue_enrichment.py) are one place imported from several sources: the food-control
register, Google and OSM. Each group keeps one row, the one with the most data, and the others are
merged into it with the same reversible SQL as the published-row merge
(scripts/plan_d1_duplicate_merge.py): child rows move, empty fields are filled, saved lists follow,
nothing is deleted. The kept row also gets the OSM id, which the enrichment left out while the
object had two claimants.

A group goes to a person instead when a candidate is a user tip, the group has more than three rows,
or the rows are more than 60 m apart. No admin_review_events are written.

This script only READS production. It writes data/audit/queue-dup-plan-<batch>.{json,md,sql} and -undo.sql.

Usage: CLOUDFLARE_ACCOUNT_ID=... python3 scripts/plan_queue_duplicate_merge.py
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from motkarta.catalog_reconcile import _haversine_meters  # noqa: E402
from scripts.audit_data_quality import AUDIT_DIR, PLACES_FILE  # noqa: E402
from scripts.plan_d1_duplicate_merge import build_sql as merge_sql, sql_text  # noqa: E402
from scripts.plan_queue_enrichment import OSM_FILE, OsmIndex, plan  # noqa: E402
from scripts.plan_review_queue_triage import QUEUE_COLUMNS  # noqa: E402

MAX_APART_METERS = 60
MAX_GROUP = 3
# Sources ranked by how complete their rows usually are (Google has full addresses, the register has the legal name).
SOURCE_RANK = {"google_metadata": 3, "municipal_unmatched": 2, "osm_unmatched": 1}
# The pending-queue filter of functions/api/admin/candidates.ts, as SQL, for the apply-time guard.
QUEUE_LIVE = ("SELECT id FROM establishments WHERE duplicate_resolution IS NULL AND lifecycle_state = 'candidate'"
              " AND COALESCE(validation_label, '') <> 'closed_wrong_category' AND COALESCE(chain_status, '') <> 'chain'")


def keeper_rank(row: dict[str, Any]) -> tuple:
    filled = sum(1 for col in ("address", "website", "opening_hours") if str(row.get(col) or "").strip())
    return (filled, SOURCE_RANK.get(row.get("candidate_source_type") or "", 0), str(row.get("created_at")), row["id"])


def groups(rows: list[dict[str, Any]], osm: OsmIndex, static_places: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_id = {r["id"]: r for r in rows}
    shared: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for d in plan(rows, osm, {}, static_places):
        if d.get("sameOsmAs"):
            shared[d["sameOsmAs"]].append(by_id[d["id"]])
    out = []
    for osm_key, members in sorted(shared.items()):
        keep = max(members, key=keeper_rank)
        reasons = []
        if any(m.get("candidate_source_type") == "user_submission" for m in members):
            reasons.append("a user tip is in the group")
        if len(members) > MAX_GROUP:
            reasons.append(f"{len(members)} copies")
        apart = max(_haversine_meters(a["latitude"], a["longitude"], b["latitude"], b["longitude"])
                    for a in members for b in members)
        if apart > MAX_APART_METERS:
            reasons.append(f"{apart:.0f} m apart")
        out.append({
            "osm": osm_key,
            "keep": keep["id"],
            "name": keep.get("name"),
            "drops": [{"id": m["id"], "name": m.get("name"), "source": m.get("candidate_source_type")}
                      for m in members if m is not keep],
            "keepSource": keep.get("candidate_source_type"),
            "metersApart": round(apart),
            "auto": not reasons,
            "reasons": reasons,
        })
    return out


def merged_names(group: dict[str, Any]) -> str:
    return "; ".join(f"{d['name']} ({d['id']})" for d in group["drops"])


def build_sql(batch: str, decided: list[dict[str, Any]]) -> tuple[str, str]:
    auto = [{"keep": g["keep"], "drop": d["id"]} for g in decided if g["auto"] for d in g["drops"]]
    apply_sql, undo_sql = merge_sql(batch, auto, live=QUEUE_LIVE, merged_set=" candidate_review_status = 'merged_duplicate',")
    b = sql_text(batch)
    in_map = f"(SELECT drop_id FROM audit_merge_map WHERE batch = {b})"
    head = [
        # The admin merge sets the review status too; remember the old one for the undo.
        "CREATE TABLE IF NOT EXISTS audit_merge_status (batch TEXT NOT NULL, id INTEGER NOT NULL, old_status TEXT,"
        " PRIMARY KEY (batch, id));",
    ]
    lines = apply_sql.splitlines()
    # Record statuses right before the rows are marked merged (after the guard has pruned the map).
    mark = next(i for i, line in enumerate(lines) if line.startswith("UPDATE establishments SET duplicate_resolution = 'merged'"))
    lines.insert(mark, f"INSERT OR IGNORE INTO audit_merge_status (batch, id, old_status) SELECT {b}, id, candidate_review_status"
                       f" FROM establishments WHERE id IN {in_map} AND duplicate_resolution IS NULL;")
    tail = []
    for g in decided:
        if not g["auto"]:
            continue
        kind, _, number = g["osm"].partition(":")
        # The kept row takes the OSM object only if it still has none and no other row holds it.
        tail.append(
            f"INSERT INTO audit_merge_fills (batch, keep_id, col, old_value) SELECT {b}, {g['keep']}, 'osm_new', {sql_text(g['osm'])}"
            f" WHERE EXISTS (SELECT 1 FROM audit_merge_map WHERE batch = {b} AND keep_id = {g['keep']})"
            f" AND EXISTS (SELECT 1 FROM establishments WHERE id = {g['keep']} AND osm_id IS NULL)"
            f" AND NOT EXISTS (SELECT 1 FROM establishments WHERE osm_type = {sql_text(kind)} AND osm_id = {sql_text(number)})"
            f" AND NOT EXISTS (SELECT 1 FROM audit_merge_fills WHERE batch = {b} AND keep_id = {g['keep']} AND col = 'osm_new');"
        )
    tail.append(
        f"UPDATE establishments SET osm_type = (SELECT substr(f.old_value, 1, instr(f.old_value, ':') - 1) FROM audit_merge_fills f"
        f" WHERE f.batch = {b} AND f.col = 'osm_new' AND f.keep_id = establishments.id),"
        f" osm_id = (SELECT substr(f.old_value, instr(f.old_value, ':') + 1) FROM audit_merge_fills f"
        f" WHERE f.batch = {b} AND f.col = 'osm_new' AND f.keep_id = establishments.id)"
        f" WHERE osm_id IS NULL AND id IN (SELECT keep_id FROM audit_merge_fills WHERE batch = {b} AND col = 'osm_new');"
    )
    apply_sql = "\n".join(head + lines + tail) + "\n"

    undo_lines = undo_sql.splitlines()
    undo = [
        undo_lines[0],
        f"UPDATE establishments SET osm_type = NULL, osm_id = NULL WHERE id IN"
        f" (SELECT keep_id FROM audit_merge_fills WHERE batch = {b} AND col = 'osm_new');",
        f"UPDATE establishments SET candidate_review_status = (SELECT old_status FROM audit_merge_status s WHERE s.batch = {b}"
        f" AND s.id = establishments.id) WHERE id IN (SELECT id FROM audit_merge_status WHERE batch = {b});",
        *undo_lines[1:],
        f"DELETE FROM audit_merge_status WHERE batch = {b};",
    ]
    return apply_sql, "\n".join(undo) + "\n"


def main() -> int:
    from motkarta.d1_remote import query

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--batch", default=f"queue-dup-{datetime.now(UTC):%Y-%m-%d}")
    args = parser.parse_args()

    rows = query(f"SELECT {QUEUE_COLUMNS}, opening_hours, osm_type, osm_id, created_at FROM establishments")
    osm = OsmIndex(json.loads(OSM_FILE.read_text(encoding="utf-8"))["elements"])
    static = json.loads(PLACES_FILE.read_text(encoding="utf-8"))
    decided = groups(rows, osm, static["places"] if isinstance(static, dict) else static)

    AUDIT_DIR.mkdir(parents=True, exist_ok=True)
    base = AUDIT_DIR / f"queue-dup-plan-{args.batch}"
    apply_sql, undo_sql = build_sql(args.batch, decided)
    base.with_suffix(".sql").write_text(apply_sql, encoding="utf-8")
    Path(f"{base}-undo.sql").write_text(undo_sql, encoding="utf-8")
    base.with_suffix(".json").write_text(json.dumps({"batch": args.batch, "groups": decided}, ensure_ascii=False, indent=2) + "\n",
                                         encoding="utf-8")
    auto = [g for g in decided if g["auto"]]
    md = [
        f"# Queue duplicate merge plan, batch {args.batch}", "",
        f"Groups of queued candidates on one OSM object: **{len(decided)}**. Merge automatically: **{len(auto)}**"
        f" ({sum(len(g['drops']) for g in auto)} rows leave the queue). For a person: **{len(decided) - len(auto)}**.", "",
        "| kept id | kept name | source | merged in | m apart | OSM | note |", "|---:|---|---|---|---:|---|---|",
        *[f"| {g['keep']} | {g['name']} | {g['keepSource']} | {merged_names(g)}"
          f" | {g['metersApart']} | {g['osm']} | {'; '.join(g['reasons']) or 'merge'} |" for g in decided], "",
    ]
    base.with_suffix(".md").write_text("\n".join(md), encoding="utf-8")
    print("\n".join(md[:3]))
    print(f"\nWrote {base.relative_to(ROOT)}.{{json,md,sql}} and -undo.sql")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
