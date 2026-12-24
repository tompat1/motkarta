"""The duplicate-merge SQL must merge exactly the planned pairs and undo cleanly."""

from __future__ import annotations

import sqlite3
from collections import Counter
from pathlib import Path

import pytest

from motkarta import d1_remote
from scripts.audit_data_quality import live_duplicate_pairs
from scripts.plan_d1_duplicate_merge import build_sql, decide

ROOT = Path(__file__).resolve().parents[1]
NOW = "2026-12-01T00:00:00.000Z"


def schema_db() -> sqlite3.Connection:
    db = sqlite3.connect(":memory:")
    for path in sorted((ROOT / "drizzle").glob("0*.sql")):
        for statement in path.read_text(encoding="utf-8").split("--> statement-breakpoint"):
            if statement.strip():
                db.executescript(statement)
    return db


def add_place(db, pid, name, created, **extra):
    row = {"id": pid, "name": name, "type": "restaurant", "district": "", "description": "", "latitude": 59.3,
           "longitude": 18.07, "created_at": created, "updated_at": NOW, "lifecycle_state": "baseline", **extra}
    db.execute(f"INSERT INTO establishments ({','.join(row)}) VALUES ({','.join('?' * len(row))})", list(row.values()))
    return row


def snapshot(db) -> dict[str, list[tuple]]:
    tables = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'audit_%'"
                                       " AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%migrations%'")]
    return {t: sorted(db.execute(f"SELECT * FROM {t}").fetchall(), key=repr) for t in tables}


@pytest.fixture
def db():
    db = schema_db()
    # Pair 1: old import with OSM id and address, new import with website and the public id.
    a = add_place(db, 1, "Marino", "2026-08-26T10:00:00Z", osm_type="node", osm_id="6958798", address="Götgatan 1",
                  description="Old text")
    b = add_place(db, 274060119, "Marino", "2026-09-22T10:00:00Z", website="https://marino.example", latitude=59.3001)
    # Pair 2: different OSM objects, two real places: must not merge.
    c = add_place(db, 2, "Twin", "2026-08-26T10:00:00Z", osm_type="node", osm_id="1", latitude=59.4)
    d = add_place(db, 3, "Twin", "2026-09-22T10:00:00Z", osm_type="node", osm_id="2", latitude=59.4)
    db.executemany("INSERT INTO establishment_tags (establishment_id, tag) VALUES (?, ?)",
                   [(1, "pizza"), (1, "outdoor seating"), (274060119, "Pizza")])
    db.execute("INSERT INTO recommendation_events (establishment_id, session_id, event_type, recommendation_mode,"
               " model_version, occurred_at) VALUES (1, 's', 'click', 'default', 'v1', ?)", (NOW,))
    db.execute("CREATE TABLE sync_codes (code TEXT PRIMARY KEY, saved_ids TEXT NOT NULL, updated_at TEXT NOT NULL)")
    db.executemany("INSERT INTO sync_codes VALUES (?, ?, ?)",
                   [("AAA", "[3,1,274060119,2]", NOW), ("BBB", "[1]", NOW), ("CCC", "[2]", NOW)])
    db.commit()
    return db, [a, b, c, d]


def run_plan(rows):
    pairs = live_duplicate_pairs(rows)
    decisions = decide(pairs, {}, public_ids={274060119})
    auto = [x for x in decisions if x["auto"]]
    return decisions, auto, build_sql("test-batch", auto)


def test_plan_keeps_public_copy_and_holds_back_osm_conflicts(db):
    db, rows = db
    decisions, auto, _ = run_plan(rows)
    assert [(x["keep"], x["drop"]) for x in auto] == [(274060119, 1)]
    held = [x for x in decisions if not x["auto"]]
    assert len(held) == 1 and "different OSM objects" in held[0]["reasons"][0]


def test_merge_moves_children_fills_fields_and_marks_dropped_row(db):
    db, rows = db
    _, _, (apply_sql, _) = run_plan(rows)
    db.executescript(apply_sql)
    keep = db.execute("SELECT osm_type, osm_id, address, website, description, duplicate_resolution FROM establishments"
                      " WHERE id = 274060119").fetchone()
    assert keep == ("node", "6958798", "Götgatan 1", "https://marino.example", "Old text", None)
    drop = db.execute("SELECT osm_id, duplicate_resolution, merged_into_establishment_id FROM establishments WHERE id = 1").fetchone()
    assert drop == (None, "merged", 274060119)
    tags = Counter(r[0] for r in db.execute("SELECT establishment_id FROM establishment_tags"))
    assert tags == {274060119: 2, 1: 1}  # "pizza" already on the kept row stays behind
    assert db.execute("SELECT establishment_id FROM recommendation_events").fetchone() == (274060119,)
    saved = dict(db.execute("SELECT code, saved_ids FROM sync_codes"))
    assert saved == {"AAA": "[3,274060119,2]", "BBB": "[274060119]", "CCC": "[2]"}
    twins = db.execute("SELECT COUNT(*) FROM establishments WHERE id IN (2, 3) AND duplicate_resolution IS NULL").fetchone()
    assert twins == (2,)


def test_undo_restores_the_database_exactly(db):
    db, rows = db
    before = snapshot(db)
    _, _, (apply_sql, undo_sql) = run_plan(rows)
    db.executescript(apply_sql)
    assert snapshot(db) != before
    db.executescript(undo_sql)
    assert snapshot(db) == before
    assert db.execute("SELECT COUNT(*) FROM audit_merge_map").fetchone() == (0,)


def test_merge_is_safe_to_run_twice(db):
    db, rows = db
    _, _, (apply_sql, _) = run_plan(rows)
    db.executescript(apply_sql)
    once = snapshot(db)
    db.executescript(apply_sql)
    assert snapshot(db) == once


@pytest.mark.parametrize("sql", ["DELETE FROM establishments", "UPDATE establishments SET name = 'x'",
                                 "SELECT 1; DROP TABLE establishments", "WITH x AS (SELECT 1) INSERT INTO t SELECT * FROM x"])
def test_remote_helper_refuses_writes(sql, monkeypatch):
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", "test")
    with pytest.raises(d1_remote.RemoteQueryError):
        d1_remote.query(sql)


def test_admin_keep_separate_is_never_merged(db):
    db, rows = db
    db.execute("UPDATE establishments SET duplicate_resolution = 'keep_separate' WHERE id = 1")
    rows[0]["duplicate_resolution"] = "keep_separate"
    decisions, auto, _ = run_plan(rows)
    assert auto == [] and "admin already decided" in decisions[0]["reasons"][0]
    # Even a stale plan made before the admin decision leaves the pair alone.
    rows[0]["duplicate_resolution"] = None
    _, _, (apply_sql, _) = run_plan(rows)
    before = snapshot(db)
    db.executescript(apply_sql)
    assert snapshot(db) == before


def test_two_duplicates_fill_the_keeper_from_the_one_that_has_the_value():
    """A keeper with two duplicates must take each value from a duplicate that has it, not an empty one."""
    db = schema_db()
    db.execute("CREATE TABLE sync_codes (code TEXT PRIMARY KEY, saved_ids TEXT NOT NULL, updated_at TEXT NOT NULL)")
    add_place(db, 10, "Tjabba Thai", "2026-10-01T10:00:00Z", website="https://tjabba.example")
    add_place(db, 11, "Tjabba Thai", "2026-08-26T10:00:00Z")  # empty: listed first, so a naive pick takes it
    add_place(db, 12, "Tjabba Thai", "2026-09-22T10:00:00Z", opening_hours="Mo-Fr 11:00-22:00", address="Wallingatan 7",
              osm_type="node", osm_id="867361506")
    db.commit()
    before = snapshot(db)
    apply_sql, undo_sql = build_sql("three-row", [{"keep": 10, "drop": 11}, {"keep": 10, "drop": 12}])
    db.executescript(apply_sql)
    keep = db.execute("SELECT opening_hours, address, website, osm_type, osm_id FROM establishments WHERE id = 10").fetchone()
    assert keep == ("Mo-Fr 11:00-22:00", "Wallingatan 7", "https://tjabba.example", "node", "867361506")
    drops = db.execute("SELECT id, osm_id, merged_into_establishment_id FROM establishments WHERE id IN (11, 12) ORDER BY id").fetchall()
    assert drops == [(11, None, 10), (12, None, 10)]
    db.executescript(undo_sql)
    assert snapshot(db) == before
