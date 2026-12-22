"""Review-queue enrichment: strict matching, empty fields only, reversible."""

from __future__ import annotations

from scripts.plan_queue_enrichment import OsmIndex, build_sql, names_match, plan
from tests_python.test_d1_duplicate_merge import add_place, schema_db, snapshot

OSM = [
    {"type": "node", "id": 11, "lat": 59.3000, "lon": 18.0000,
     "tags": {"name": "Tudor Arms", "addr:street": "Grevgatan", "addr:housenumber": "31", "website": "https://tudor.example",
              "opening_hours": "Mo-Su 12:00-01:00"}},
    {"type": "node", "id": 12, "lat": 59.3100, "lon": 18.0100, "tags": {"name": "Her name is Kim"}},
    {"type": "node", "id": 13, "lat": 59.3200, "lon": 18.0200, "tags": {"name": "Far Away", "opening_hours": "Mo 10:00-11:00"}},
]


def rows_and_db():
    db = schema_db()
    rows = [
        add_place(db, 1, "Tudor Arms Pub", "2026-10-01T10:00:00Z", lifecycle_state="candidate", latitude=59.30005, longitude=18.0,
                  website="https://own.example"),
        add_place(db, 2, "Her name is Kim", "2026-10-01T10:00:00Z", lifecycle_state="candidate", latitude=59.3100, longitude=18.0100),
        add_place(db, 3, "Brillo Pizza", "2026-09-22T10:00:00Z", lifecycle_state="verified", latitude=59.3100, longitude=18.0100,
                  osm_type="node", osm_id="12"),
        add_place(db, 4, "Far Away", "2026-10-01T10:00:00Z", lifecycle_state="candidate", latitude=59.3300, longitude=18.0200),
    ]
    db.commit()
    for row in rows:
        row.setdefault("chain_status", "unknown")
        row.setdefault("osm_id", None)
    return db, rows


def test_names_match_needs_all_distinctive_words():
    assert names_match("Tudor Arms Pub", "Tudor Arms")
    assert not names_match("66:ans Corner", "Bandhagen Sushi")


def test_plan_fills_only_empty_fields_and_never_merges_a_renamed_venue():
    _, rows = rows_and_db()
    decisions = {d["id"]: d for d in plan(rows, OsmIndex(OSM), {})}
    assert set(decisions[1]["fills"]) == {"address", "opening_hours", "osm"}  # the website was already set
    assert decisions[1]["fills"]["address"]["value"] == "Grevgatan 31"
    assert decisions[2]["mergeInto"] is None
    assert decisions[2]["renamedPublished"]["kind"] == "renamed or closed"
    assert 4 not in decisions  # the OSM object is 1 km away


def test_reverse_geocoded_address_is_used_when_osm_has_none():
    _, rows = rows_and_db()
    decisions = {d["id"]: d for d in plan(rows, OsmIndex(OSM), {"4": "Testgatan 5"})}
    assert decisions[4]["fills"]["address"]["value"] == "Testgatan 5"


def test_enrichment_applies_keeps_later_edits_and_undoes_exactly():
    db, rows = rows_and_db()
    before = snapshot(db)
    apply_sql, undo_sql = build_sql("t", plan(rows, OsmIndex(OSM), {"4": "Testgatan 5"}))
    db.execute("UPDATE establishments SET address = 'Edited by admin 1' WHERE id = 4")
    edited = snapshot(db)
    db.executescript(apply_sql)
    state = {r[0]: r[1:] for r in db.execute("SELECT id, address, opening_hours, website, osm_type, osm_id FROM establishments")}
    assert state[1] == ("Grevgatan 31", "Mo-Su 12:00-01:00", "https://own.example", "node", "11")
    assert state[4][0] == "Edited by admin 1"
    assert db.execute("SELECT COUNT(*) FROM admin_review_events").fetchone() == (0,)
    db.executescript(apply_sql)
    db.executescript(undo_sql)
    assert snapshot(db) == edited
    db.execute("UPDATE establishments SET address = NULL WHERE id = 4")
    assert snapshot(db) == before


def test_two_queued_rows_on_one_osm_object_get_no_osm_id():
    db, rows = rows_and_db()
    rows.append(add_place(db, 5, "Tudor Arms", "2026-10-01T10:00:00Z", lifecycle_state="candidate", latitude=59.30002, longitude=18.0))
    rows[-1].setdefault("chain_status", "unknown")
    decisions = {d["id"]: d for d in plan(rows, OsmIndex(OSM), {})}
    assert "osm" not in decisions[1]["fills"] and decisions[5]["sameOsmAs"] == "node:11"
    apply_sql, _ = build_sql("t", list(decisions.values()))
    db.executescript(apply_sql)
    assert db.execute("SELECT COUNT(*) FROM establishments WHERE osm_id = '11'").fetchone() == (0,)


def test_osm_id_of_a_static_catalogue_place_is_never_assigned():
    _, rows = rows_and_db()
    static = [{"id": 900, "name": "Tudor Arms Östermalm", "osmIdentity": "node:11"}]
    decisions = {d["id"]: d for d in plan(rows, OsmIndex(OSM), {}, static)}
    assert "fills" not in decisions.get(1, {}) or "osm" not in decisions[1]["fills"]
    assert decisions[1]["renamedPublished"]["id"] == 900
