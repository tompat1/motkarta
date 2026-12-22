"""Queue duplicate merge: one row per OSM object stays, the merge is guarded and reversible."""

from __future__ import annotations

from scripts.plan_queue_duplicate_merge import build_sql, groups
from scripts.plan_queue_enrichment import OsmIndex
from tests_python.test_d1_duplicate_merge import add_place, schema_db, snapshot

OSM = [
    {"type": "node", "id": 21, "lat": 59.3000, "lon": 18.0000,
     "tags": {"name": "Queen's Head", "website": "https://queens.example", "opening_hours": "Mo-Su 12:00-01:00"}},
    {"type": "node", "id": 22, "lat": 59.3100, "lon": 18.0100, "tags": {"name": "Paulas"}},
]


def rows_and_db():
    db = schema_db()
    common = {"lifecycle_state": "candidate", "chain_status": "unknown"}
    rows = [
        add_place(db, 1, "The Queen's Head", "2026-10-01T10:00:00Z", latitude=59.30002, longitude=18.0,
                  address="Drottninggatan 108, 113 60 Stockholm", website="https://queens.example",
                  candidate_source_type="google_metadata", candidate_source_id="g1", **common),
        add_place(db, 2, "Queen's Head", "2026-10-01T10:00:00Z", latitude=59.30001, longitude=18.0, opening_hours="Mo-Su 12:00-01:00",
                  candidate_source_type="osm_unmatched", candidate_source_id="o1",
                  candidate_review_status="needs_open_source_or_human_verification", **common),
        add_place(db, 3, "Paulas", "2026-10-01T10:00:00Z", latitude=59.3100, longitude=18.0100,
                  candidate_source_type="user_submission", candidate_source_id="u1", **common),
        add_place(db, 4, "Paulas", "2026-10-01T10:00:00Z", latitude=59.31001, longitude=18.0100,
                  candidate_source_type="osm_unmatched", candidate_source_id="o2", **common),
    ]
    db.execute("INSERT INTO establishment_tags (establishment_id, tag) VALUES (2, 'pub')")
    db.execute("CREATE TABLE sync_codes (code TEXT PRIMARY KEY, saved_ids TEXT NOT NULL, updated_at TEXT NOT NULL)")
    db.execute("INSERT INTO sync_codes VALUES ('abc', '[2, 9]', 'x')")
    db.commit()
    for row in rows:
        row.setdefault("osm_id", None)
    return db, rows


def test_richest_row_is_kept_and_user_tips_go_to_a_person():
    _, rows = rows_and_db()
    decided = {g["osm"]: g for g in groups(rows, OsmIndex(OSM), [])}
    queen = decided["node:21"]
    assert queen["auto"] and queen["keep"] == 1 and [d["id"] for d in queen["drops"]] == [2]
    assert not decided["node:22"]["auto"]
    assert decided["node:22"]["reasons"] == ["a user tip is in the group"]


def test_merge_moves_children_fills_and_gives_the_keeper_the_osm_id_then_undoes_exactly():
    db, rows = rows_and_db()
    before = snapshot(db)
    apply_sql, undo_sql = build_sql("t", groups(rows, OsmIndex(OSM), []))
    db.executescript(apply_sql)
    keep = db.execute("SELECT osm_type, osm_id, opening_hours FROM establishments WHERE id = 1").fetchone()
    assert keep == ("node", "21", "Mo-Su 12:00-01:00")
    drop = db.execute("SELECT duplicate_resolution, merged_into_establishment_id, candidate_review_status FROM establishments"
                      " WHERE id = 2").fetchone()
    assert drop == ("merged", 1, "merged_duplicate")
    assert db.execute("SELECT establishment_id FROM establishment_tags WHERE tag = 'pub'").fetchone() == (1,)
    assert db.execute("SELECT saved_ids FROM sync_codes").fetchone() == ("[1,9]",)
    assert db.execute("SELECT COUNT(*) FROM establishments WHERE duplicate_resolution = 'merged'").fetchone() == (1,)  # Paulas waits
    after = snapshot(db)
    db.executescript(apply_sql)
    assert snapshot(db) == after  # a second run changes nothing
    db.executescript(undo_sql)
    assert snapshot(db) == before


def test_rows_that_left_the_queue_before_the_run_are_not_merged():
    db, rows = rows_and_db()
    apply_sql, _ = build_sql("t", groups(rows, OsmIndex(OSM), []))
    db.execute("UPDATE establishments SET validation_label = 'closed_wrong_category' WHERE id = 2")
    db.executescript(apply_sql)
    assert db.execute("SELECT COUNT(*) FROM establishments WHERE duplicate_resolution = 'merged'").fetchone() == (0,)
    assert db.execute("SELECT osm_id FROM establishments WHERE id = 1").fetchone() == (None,)
