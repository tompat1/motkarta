"""Review-queue triage: rules sort rows correctly and the SQL is reversible."""

from __future__ import annotations

from scripts.plan_review_queue_triage import PublishedIndex, build_sql, classify, plan
from tests_python.test_d1_duplicate_merge import add_place, schema_db, snapshot

PUBLISHED = {"id": 100, "name": "Bastard Burgers", "address": "Gustavslundsvägen 26", "latitude": 59.33, "longitude": 17.98,
             "lifecycle_state": "verified"}


def bucket(name, **extra):
    row = {"id": 1, "name": name, "lifecycle_state": "candidate", "latitude": 59.3, "longitude": 18.0, **extra}
    return classify(row, PublishedIndex([PUBLISHED]))[0]


def test_not_public_kitchens_are_archived():
    assert bucket("Förskolan Ängbygården") == "archive"
    assert bucket("Fru Marias gruppboende") == "archive"
    assert bucket("Motalaparkens plaskdamm") == "archive"
    assert bucket("Gamla Enskede catering") == "archive"


def test_catering_word_does_not_archive_a_public_bistro():
    assert bucket("Chez Kny Bistro & Catering", address="Wargentinsgatan 3") == "review"


def test_chains_are_flagged():
    assert bucket("Espresso House Odenplan") == "chain"


def test_same_address_and_distinctive_word_is_on_map():
    assert bucket("Bastard Burgers Alvik", address="Gustavslundsvägen 26") == "on_map"


def test_generic_shared_word_is_not_enough():
    index = PublishedIndex([{**PUBLISHED, "name": "Tasty Sushi", "address": "Mariehällsvägen 31"}])
    row = {"id": 1, "name": "Enbi Sushi", "address": "Mariehällsvägen 31", "latitude": 59.3, "longitude": 18.0}
    assert classify(row, index)[0] == "review"


def test_missing_position_needs_data():
    assert bucket("Tweed", latitude=None, longitude=None) == "needs_data"


def triage_db():
    db = schema_db()
    rows = [
        add_place(db, 100, "Bastard Burgers", "2026-09-22T10:00:00Z", address="Gustavslundsvägen 26", lifecycle_state="verified"),
        add_place(db, 1, "Förskolan Ängen", "2026-10-01T10:00:00Z", lifecycle_state="candidate"),
        add_place(db, 2, "Espresso House Odenplan", "2026-10-01T10:00:00Z", lifecycle_state="candidate"),
        add_place(db, 3, "Bastard Burgers Alvik", "2026-10-01T10:00:00Z", address="Gustavslundsvägen 26", lifecycle_state="candidate"),
        add_place(db, 4, "Bistro Real", "2026-10-01T10:00:00Z", address="Hornsgatan 1", lifecycle_state="candidate"),
    ]
    db.commit()
    for row in rows:
        row.setdefault("chain_status", "unknown")
    return db, rows


def test_triage_applies_and_undoes_exactly():
    db, rows = triage_db()
    before = snapshot(db)
    apply_sql, undo_sql = build_sql("t", plan(rows))
    db.executescript(apply_sql)
    state = {r[0]: r[1:] for r in db.execute(
        "SELECT id, validation_label, chain_status, duplicate_resolution, merged_into_establishment_id FROM establishments")}
    assert state[1][0] == "closed_wrong_category"
    assert state[2][:2] == ("closed_wrong_category", "chain")
    assert state[3][2:] == ("merged", 100)
    assert state[4] == (None, "unknown", None, None)
    assert db.execute("SELECT COUNT(*) FROM admin_review_events").fetchone() == (0,)
    db.executescript(apply_sql)  # a second run changes nothing
    db.executescript(undo_sql)
    assert snapshot(db) == before


def test_rows_handled_by_an_admin_since_the_plan_are_left_alone():
    db, rows = triage_db()
    apply_sql, _ = build_sql("t", plan(rows))
    db.execute("UPDATE establishments SET lifecycle_state = 'verified' WHERE id = 1")
    db.execute("UPDATE establishments SET lifecycle_state = 'candidate' WHERE id = 100")  # merge target unpublished
    db.executescript(apply_sql)
    state = dict(db.execute("SELECT id, COALESCE(validation_label, duplicate_resolution, '') FROM establishments"))
    assert state[1] == "" and state[3] == ""
    assert state[2] == "closed_wrong_category"
