"""Photo cleanup: the same URL rule as lib/lazy-media.ts, a static-file clean, and an exact undo."""

from __future__ import annotations

import re
from pathlib import Path

from scripts.plan_photo_cleanup import build_sql, clean_static, is_logo_or_chrome
from tests_python.test_d1_duplicate_merge import add_place, schema_db, snapshot

ROOT = Path(__file__).resolve().parents[1]


def js_list(name: str) -> list[str]:
    text = (ROOT / "tests" / "photo-chrome-filter.test.mjs").read_text(encoding="utf-8")
    block = re.search(rf"const {name} = \[(.*?)\];", text, re.S).group(1)
    return re.findall(r"'([^']+)'", block)


def test_rule_matches_the_app_filter_test_cases():
    for url in js_list("chrome"):
        assert is_logo_or_chrome(url), url
    for url in js_list("photos"):
        if url.startswith("http"):
            assert not is_logo_or_chrome(url), url


def test_static_clean_drops_chrome_and_empty_places():
    data = {"photosByPlace": {"1": [{"url": "https://x.se/logo.png"}, {"url": "https://x.se/room.jpg"}],
                              "2": [{"url": "https://y.se/icon.svg"}]}}
    cleaned, removed = clean_static(data)
    assert removed == 2 and cleaned["photosByPlace"] == {"1": [{"url": "https://x.se/room.jpg"}]}


def test_cleanup_deletes_only_chrome_rows_and_undoes_exactly():
    db = schema_db()
    add_place(db, 1, "Ekstedt", "2026-09-22T10:00:00Z")
    db.execute("INSERT INTO place_photos (id, place_id, url, thumbnail_url, caption, credit, hero_scale) VALUES"
               " ('a', 1, 'https://x.se/close.png', 'https://x.se/close.png', 'c', 'Official Website', 1.5),"
               " ('b', 1, 'https://x.se/dish.jpg', 'https://x.se/dish.jpg', 'c', 'Official Website', 1)")
    db.commit()
    before = snapshot(db)
    rows = [r for r in [{"id": "a", "url": "https://x.se/close.png"}, {"id": "b", "url": "https://x.se/dish.jpg"}]
            if is_logo_or_chrome(r["url"])]
    apply_sql, undo_sql = build_sql("t", rows)
    db.executescript(apply_sql)
    assert db.execute("SELECT id FROM place_photos").fetchall() == [("b",)]
    db.executescript(apply_sql)  # a second run changes nothing
    assert db.execute("SELECT COUNT(*) FROM place_photos").fetchone() == (1,)
    db.executescript(undo_sql)
    assert snapshot(db) == before
