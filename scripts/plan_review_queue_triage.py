#!/usr/bin/env python3
"""Plan the cleanup of the admin review queue (roadmap phase 2).

The queue holds every unpublished candidate. Most of them come from the city's
food-control register, which lists every kitchen: schools, care homes, staff
canteens and shops as well as restaurants. This script sorts each queued row
into one bucket and proposes an action:

  archive        not a public venue (school, care home, canteen, shop): archived
  chain          a chain the catalogue already excludes: flagged commercial
  on_map         the same place is already published: merged into it
  needs_data     no position, or neither address nor website: left in the queue
  review_strong  address and website: left in the queue, worth a look first
  review         everything else: left in the queue

Only archive, chain and on_map change data. The change is what the admin
buttons do (Mark closed / Flag commercial / Merge duplicate) but it writes no
admin_review_events: rule-based triage is not a human label and must not enter
the ML label export. Every changed field is recorded in audit_triage so the
batch can be undone.

This script only READS production. It writes data/audit/triage-plan-<batch>.{json,md,sql}
and -undo.sql for review.

Usage: CLOUDFLARE_ACCOUNT_ID=... python3 scripts/plan_review_queue_triage.py
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from motkarta.catalog_exclusions import is_excluded_catalog_name, is_excluded_catalog_website  # noqa: E402
from motkarta.catalog_reconcile import _haversine_meters  # noqa: E402
from scripts.audit_data_quality import AUDIT_DIR, NOT_PUBLIC_KITCHEN, is_published_row, normalized_name  # noqa: E402

QUEUE_COLUMNS = (
    "id, name, type, address, website, latitude, longitude, chain_status, validation_label, validation_notes,"
    " lifecycle_state, candidate_source_type, candidate_review_status, duplicate_resolution, merged_into_establishment_id"
)
ON_MAP_METERS = 150
ACTIONS = {"archive", "chain", "on_map"}
# Words too common to show two names are the same place.
GENERIC_WORDS = {
    "sushi", "sushibar", "thai", "pizza", "pizzeria", "kebab", "asia", "asian", "grill", "kolgrill", "bistro", "burger",
    "burgers", "kitchen", "kok", "wok", "food", "street", "bageri", "konditori", "indisk", "indian", "kaffe", "coffee",
    "house", "deli", "the", "och", "and", "take", "away", "kvarterskrog", "krog", "matsal", "garden",
}
# A canteen or event word only archives a name that does not also say it serves the public.
PUBLIC_VENUE = re.compile(r"\b(?:caf[eé]|kaf[eé]|bistro|restaurang|restaurant|krog|bar|food\s*truck)\b", re.I)
CHAIN_EXCLUSION_NOT_BRAND = re.compile(r"plaskdamm|badplats|bad\b|kiosk|vandrarhem|minigolf|bangolf|gruppboende", re.I)


def in_queue(row: dict[str, Any]) -> bool:
    """Mirror of the admin pending-queue filter in functions/api/admin/candidates.ts."""
    return (
        (row.get("validation_label") or "") != "closed_wrong_category"
        and (row.get("chain_status") or "") != "chain"
        and (row.get("duplicate_resolution") or "") != "merged"
        and (row.get("lifecycle_state") == "candidate" or row.get("latitude") is None or row.get("longitude") is None)
    )


def street_key(address: Any) -> str:
    """'Roslagsgatan 15, 113 55 Stockholm, Sweden' -> 'roslagsgatan 15'."""
    first = str(address or "").split(",")[0].lower().strip()
    match = re.match(r"^(\D+?)\s*(\d+)", first)
    return f"{match.group(1).strip()} {match.group(2)}" if match else ""


def name_tokens(name: Any) -> set[str]:
    return {t for t in normalized_name(name).split() if len(t) > 2 and t not in GENERIC_WORDS}


class PublishedIndex:
    def __init__(self, published: list[dict[str, Any]]):
        self.by_name: dict[str, list[dict[str, Any]]] = defaultdict(list)
        self.by_street: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for row in published:
            self.by_name[normalized_name(row.get("name"))].append(row)
            if key := street_key(row.get("address")):
                self.by_street[key].append(row)

    def match(self, row: dict[str, Any]) -> tuple[dict[str, Any], str] | None:
        lat, lon = row.get("latitude"), row.get("longitude")
        name = normalized_name(row.get("name"))
        if name and lat is not None and lon is not None:
            near = [
                (_haversine_meters(lat, lon, p["latitude"], p["longitude"]), p)
                for p in self.by_name.get(name, [])
                if p.get("latitude") is not None and p.get("longitude") is not None
            ]
            near = sorted(((d, p) for d, p in near if d <= ON_MAP_METERS), key=lambda item: item[0])
            if near:
                return near[0][1], f"same name, {near[0][0]:.0f} m away"
        tokens = name_tokens(row.get("name"))
        if (key := street_key(row.get("address"))) and tokens:
            for p in self.by_street.get(key, []):
                if tokens & name_tokens(p.get("name")):
                    return p, f"same address ({key}) and a shared name word"
        return None


def classify(row: dict[str, Any], index: PublishedIndex) -> tuple[str, str, int | None]:
    name = row.get("name") or ""
    for label, pattern in NOT_PUBLIC_KITCHEN:
        if found := pattern.search(name):
            if label == "staff_canteen_or_event" and PUBLIC_VENUE.search(name):
                continue
            return "archive", f"{label.replace('_', ' ')} ('{found.group(0)}' in the name)", None
    if re.search(r"gruppboende", name, re.I):
        return "archive", "care home or hospital ('gruppboende' in the name)", None
    if is_excluded_catalog_name(name) or is_excluded_catalog_website(row.get("website")):
        if CHAIN_EXCLUSION_NOT_BRAND.search(name):
            return "archive", "not a restaurant (excluded by the catalogue rules)", None
        return "chain", "a chain or canteen operator the catalogue excludes", None
    if hit := index.match(row):
        published, why = hit
        return "on_map", f"already on the map as {published.get('name')} (id {published['id']}): {why}", published["id"]
    if row.get("latitude") is None or row.get("longitude") is None:
        return "needs_data", "no map position", None
    if not row.get("address") and not row.get("website"):
        return "needs_data", "neither address nor website", None
    if row.get("address") and row.get("website"):
        return "review_strong", "address and website", None
    return "review", "missing address or website", None


def sql_text(value: Any) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def build_sql(batch: str, decisions: list[dict[str, Any]]) -> tuple[str, str]:
    b = sql_text(batch)
    now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
    acted = [d for d in decisions if d["bucket"] in ACTIONS]
    lines = [
        f"-- Review-queue triage, batch {batch}: {len(acted)} rows. Generated by scripts/plan_review_queue_triage.py.",
        "-- Reversible: see the matching -undo.sql. Nothing is deleted and no admin_review_events are written.",
        "CREATE TABLE IF NOT EXISTS audit_triage (batch TEXT NOT NULL, id INTEGER NOT NULL, bucket TEXT NOT NULL,"
        " target_id INTEGER, reason TEXT, old_validation_label TEXT, old_validation_notes TEXT, old_chain_status TEXT,"
        " old_duplicate_resolution TEXT, old_merged_into INTEGER, old_review_status TEXT, old_updated_at TEXT,"
        " applied INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (batch, id));",
    ]
    for i in range(0, len(acted), 200):
        values = ",".join(
            f"({b},{d['id']},{sql_text(d['bucket'])},{sql_text(d.get('target'))},{sql_text(d['reason'])})" for d in acted[i : i + 200]
        )
        lines.append(f"INSERT OR IGNORE INTO audit_triage (batch, id, bucket, target_id, reason) VALUES {values};")
    pending = f"batch = {b} AND applied = 0"
    # Only rows still waiting in the queue are touched; a row an admin handled since the plan stays as it is.
    lines.append(
        f"DELETE FROM audit_triage WHERE {pending} AND id NOT IN (SELECT id FROM establishments"
        " WHERE lifecycle_state = 'candidate' AND COALESCE(validation_label, '') != 'closed_wrong_category'"
        " AND COALESCE(chain_status, '') != 'chain' AND duplicate_resolution IS NULL);"
    )
    lines.append(
        f"DELETE FROM audit_triage WHERE {pending} AND bucket = 'on_map' AND target_id NOT IN (SELECT id FROM establishments"
        " WHERE lifecycle_state IN ('baseline', 'verified', 'featured') AND duplicate_resolution IS NULL);"
    )
    old = {
        "old_validation_label": "validation_label",
        "old_validation_notes": "validation_notes",
        "old_chain_status": "chain_status",
        "old_duplicate_resolution": "duplicate_resolution",
        "old_merged_into": "merged_into_establishment_id",
        "old_review_status": "candidate_review_status",
        "old_updated_at": "updated_at",
    }
    sets = ", ".join(f"{k} = (SELECT e.{v} FROM establishments e WHERE e.id = audit_triage.id)" for k, v in old.items())
    lines.append(f"UPDATE audit_triage SET {sets} WHERE {pending};")
    of = lambda bucket: f"(SELECT id FROM audit_triage WHERE {pending} AND bucket = '{bucket}')"  # noqa: E731
    note = f"'Auto-triage {batch}: ' || (SELECT reason FROM audit_triage t WHERE t.batch = {b} AND t.id = establishments.id)"
    lines.append(
        f"UPDATE establishments SET validation_label = 'closed_wrong_category', validation_notes = {note},"
        f" updated_at = {now} WHERE id IN {of('archive')};"
    )
    lines.append(
        f"UPDATE establishments SET chain_status = 'chain', validation_label = 'closed_wrong_category', validation_notes = {note},"
        f" updated_at = {now} WHERE id IN {of('chain')};"
    )
    lines.append(
        "UPDATE establishments SET duplicate_resolution = 'merged', candidate_review_status = 'merged_duplicate',"
        f" merged_into_establishment_id = (SELECT target_id FROM audit_triage t WHERE t.batch = {b} AND t.id = establishments.id),"
        f" updated_at = {now} WHERE id IN {of('on_map')};"
    )
    lines.append(f"UPDATE audit_triage SET applied = 1 WHERE {pending};")
    apply_sql = "\n".join(lines) + "\n"

    restore = ", ".join(f"{v} = (SELECT t.{k} FROM audit_triage t WHERE t.batch = {b} AND t.id = establishments.id)" for k, v in old.items())
    undo = [
        f"-- Undo review-queue triage batch {batch}.",
        f"UPDATE establishments SET {restore} WHERE id IN (SELECT id FROM audit_triage WHERE batch = {b} AND applied = 1);",
        f"DELETE FROM audit_triage WHERE batch = {b};",
    ]
    return apply_sql, "\n".join(undo) + "\n"


def plan(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    index = PublishedIndex([r for r in rows if is_published_row(r)])
    decisions = []
    for row in rows:
        if not in_queue(row):
            continue
        bucket, reason, target = classify(row, index)
        decisions.append({
            "id": row["id"], "name": row.get("name"), "address": row.get("address"), "source": row.get("candidate_source_type"),
            "bucket": bucket, "reason": reason, "target": target,
        })
    return decisions


def main() -> int:
    from motkarta.d1_remote import query

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--batch", default=f"triage-{datetime.now(UTC):%Y-%m-%d}")
    args = parser.parse_args()

    rows = query(f"SELECT {QUEUE_COLUMNS} FROM establishments")
    decisions = plan(rows)
    AUDIT_DIR.mkdir(parents=True, exist_ok=True)
    base = AUDIT_DIR / f"triage-plan-{args.batch}"
    apply_sql, undo_sql = build_sql(args.batch, decisions)
    base.with_suffix(".sql").write_text(apply_sql, encoding="utf-8")
    Path(f"{base}-undo.sql").write_text(undo_sql, encoding="utf-8")
    base.with_suffix(".json").write_text(
        json.dumps({"batch": args.batch, "generatedAt": datetime.now(UTC).isoformat(), "rows": decisions}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    counts = Counter(d["bucket"] for d in decisions)
    order = ["archive", "chain", "on_map", "needs_data", "review_strong", "review"]
    md = [
        f"# Review-queue triage plan, batch {args.batch}",
        "",
        f"Queue today: **{len(decisions)}**. Changed by this batch: **{sum(counts[b] for b in ACTIONS)}**."
        f" Left for review: **{sum(counts[b] for b in order if b not in ACTIONS)}**.",
        "",
        "| bucket | rows | action |",
        "|---|---:|---|",
    ]
    action = {"archive": "archived (Mark closed)", "chain": "flagged commercial", "on_map": "merged into the published place",
              "needs_data": "stays", "review_strong": "stays", "review": "stays"}
    md += [f"| {b} | {counts[b]} | {action[b]} |" for b in order]
    for b in order:
        rows_b = [d for d in decisions if d["bucket"] == b]
        md += ["", f"## {b} ({len(rows_b)})", "", "| id | name | address | source | why |", "|---:|---|---|---|---|"]
        md += [f"| {d['id']} | {d['name']} | {d['address'] or ''} | {d['source']} | {d['reason']} |" for d in rows_b]
    base.with_suffix(".md").write_text("\n".join(md) + "\n", encoding="utf-8")
    print("\n".join(md[: 6 + len(order)]))
    print(f"\nWrote {base.relative_to(ROOT)}.{{json,md,sql}} and -undo.sql")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
