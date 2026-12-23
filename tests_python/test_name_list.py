"""Name-list matcher: finds existing rows, fills only gaps, adds unknown places to the queue, and undoes exactly."""

from __future__ import annotations

from scripts.plan_name_list import build_sql, is_junk_photo, menu_price, plan_entry, price_from_text, vague_address
from tests_python.test_d1_duplicate_merge import add_place, schema_db, snapshot

NOW = "2026-12-23T10:00:00.000Z"


def facts(photos=(), price=(None, None)):
    return lambda url, name: {"photos": [{"url": u, "thumbnailUrl": u, "caption": name, "credit": "Official Website"} for u in photos],
                              "price": price, "priceSource": url}


def setup():
    db = schema_db()
    rows = [
        add_place(db, 1, "Sperling & Co", "2026-09-22T10:00:00Z", address="Central Stockholm, Stockholm", website="https://sperling.example",
                  latitude=59.3360, longitude=18.0740),
        add_place(db, 2, "Animo", "2026-09-22T10:00:00Z", address="Kungstensgatan 9", website="https://animo.example", price_sek="135-415 kr"),
    ]
    db.execute("INSERT INTO place_photos (id, place_id, url, thumbnail_url, caption, credit) VALUES"
               " ('photo-1-1', 1, 'https://sperling.example/logo.png', 'https://sperling.example/logo.png', 'x', 'y'),"
               " ('photo-1-2', 1, 'https://sperling.example/room.jpg', 'https://sperling.example/room.jpg', 'x', 'y')")
    db.commit()
    for r in rows:
        r.setdefault("price_level", None)
        r.setdefault("price_sek", None)
        r.setdefault("candidate_source_type", None)
    photos = {1: [{"id": "photo-1-1", "url": "https://sperling.example/logo.png"}, {"id": "photo-1-2", "url": "https://sperling.example/room.jpg"}]}
    return db, rows, photos


GOOGLE_SPERLING = {"id": "g-sp", "name": "Sperling & Co", "address": "Sturegatan 6, 114 35 Stockholm", "lat": 59.3361, "lon": 18.0741,
                   "website": "https://sperling.example", "status": "OPERATIONAL"}
GOOGLE_NEW = {"id": "g-ba", "name": "Bâtard", "address": "Nybrogatan 5, 114 34 Stockholm", "lat": 59.334, "lon": 18.077,
              "website": "https://batard.example", "status": "OPERATIONAL"}


def test_helpers():
    assert vague_address("Central Stockholm, Stockholm") and vague_address(None) and not vague_address("Hallgränd 45, Söderort")
    assert is_junk_photo("https://x.se/Bar-Nimes-logga.png") and is_junk_photo("https://x.se/hero.mp4") and not is_junk_photo("https://x.se/dish.jpg")
    assert price_from_text("$$$$")[0] == 4 and price_from_text("135-415 kr")[0] == 2
    assert menu_price([125, 145, 195, 245, 395, 595])[0] == 3
    assert menu_price([95, 120])[0] is None  # too few prices to say anything


def test_existing_place_gets_only_its_gaps_and_a_new_place_goes_to_the_queue():
    db, rows, photos = setup()
    sperling = plan_entry({"name": "Sperling & Co", "hint": ""}, rows, photos, GOOGLE_SPERLING,
                          facts(["https://sperling.example/room.jpg", "https://sperling.example/plate.jpg"], (3, "300–900 kr")))
    assert sperling["status"] == "on the map" and sperling["id"] == 1
    assert {c["col"]: c["new"] for c in sperling["changes"]} == {"address": "Sturegatan 6, 114 35 Stockholm", "price_level": 3,
                                                                  "price_sek": "300–900 kr"}
    assert sperling["removePhotos"] == ["photo-1-1"]
    assert [p["url"] for p in sperling["addPhotos"]] == ["https://sperling.example/plate.jpg"]  # the room photo is already there
    animo = plan_entry({"name": "Animo", "hint": ""}, rows, photos, None, facts())
    assert [(c["col"], c["new"]) for c in animo["changes"]] == [("price_level", 2)]  # from the stored price text
    batard = plan_entry({"name": "Bâtard", "hint": ""}, rows, photos, GOOGLE_NEW, facts(["https://batard.example/dish.jpg"]))
    assert batard["status"] == "new" and batard["new"]["address"] == "Nybrogatan 5, 114 34 Stockholm"

    before = snapshot(db)
    apply_sql, undo_sql = build_sql("t", [sperling, animo, batard], NOW)
    db.execute("UPDATE establishments SET price_level = 1 WHERE id = 2")  # an admin set it after the plan
    edited = snapshot(db)
    db.executescript(apply_sql)
    assert db.execute("SELECT address, price_level FROM establishments WHERE id = 1").fetchone() == ("Sturegatan 6, 114 35 Stockholm", 3)
    assert db.execute("SELECT price_level FROM establishments WHERE id = 2").fetchone() == (1,)  # the admin's value stays
    assert db.execute("SELECT url FROM place_photos WHERE place_id = 1 ORDER BY url").fetchall() == [
        ("https://sperling.example/plate.jpg",), ("https://sperling.example/room.jpg",)]
    new = db.execute("SELECT id, lifecycle_state, candidate_source_type FROM establishments WHERE name = 'Bâtard'").fetchone()
    assert new[1:] == ("candidate", "google_metadata")
    assert db.execute("SELECT COUNT(*) FROM place_photos WHERE place_id = ?", (new[0],)).fetchone() == (1,)
    after = snapshot(db)
    db.executescript(apply_sql)
    assert snapshot(db) == after  # a second run changes nothing
    db.executescript(undo_sql)
    assert snapshot(db) == edited
    assert before != edited
