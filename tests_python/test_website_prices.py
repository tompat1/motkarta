"""The website price planner: polite fetching, reading menu prices, decisions and guarded SQL."""

from __future__ import annotations

import io
import json
import sqlite3
from pathlib import Path

import pytest

from scripts.plan_website_prices import (
    USER_AGENT,
    PoliteFetcher,
    amounts,
    analyse,
    band,
    build_sql,
    decide,
    mark_shared_sites,
    name_on_site,
)

ROOT = Path(__file__).resolve().parents[1]
CAPTURED = "2026-12-24T10:00:00Z"


class FakeRaw:
    def __init__(self, body: bytes):
        self.buffer = io.BytesIO(body)

    def read(self, n: int = -1, decode_content: bool = True) -> bytes:
        return self.buffer.read(n)


class FakeResponse:
    def __init__(self, status: int = 200, body: bytes = b"", ctype: str = "text/html"):
        self.status_code = status
        self.text = body.decode("utf-8", errors="ignore")
        self.headers = {"content-type": ctype}
        self.raw = FakeRaw(body)


class FakeWeb:
    """Serves fixed pages and records every request with its headers."""

    def __init__(self, pages: dict[str, tuple[int, bytes] | tuple[int, bytes, str]]):
        self.pages = pages
        self.requests: list[tuple[str, dict[str, str]]] = []

    def __call__(self, url: str, headers: dict[str, str], timeout: int, stream: bool = False) -> FakeResponse:
        self.requests.append((url, headers))
        page = self.pages.get(url)
        if page is None:
            return FakeResponse(404)
        return FakeResponse(*page)


def menu_html(prices: list[int], extra: str = "") -> bytes:
    rows = "".join(f"<li>Rätt nummer {i} {p} kr</li>" for i, p in enumerate(prices))
    return f"<html><head><title>Mamadou</title></head><body><ul>{rows}</ul>{extra}</body></html>".encode()


def test_amounts_reads_kr_marks_and_menu_lines_but_not_years_hours_or_postcodes():
    text = "Kycklingyassa 195 kr\nThieboudienne 215:-\nSEK 245\nÖppet 11:00-22:00\nGrevgatan 31, 114 53 Stockholm\nSedan 2019\nSoppa med bröd 145"
    got = amounts(text)
    assert got["currency"] == [195, 215, 245]
    assert got["line_end"] == [145]


def test_band_uses_main_courses_for_restaurants_and_the_middle_half_for_cafes():
    menu = [35, 45, 60, 120, 185, 195, 210, 225, 245, 265]
    restaurant = band(menu, "Restaurant")
    cafe = band(menu, "Café")
    assert restaurant is not None and cafe is not None
    assert (restaurant["value"], restaurant["tier"]) == ("195–245 kr", 2)  # 6th to 9th of ten prices
    assert (cafe["value"], cafe["tier"]) == ("60–225 kr", 1)  # mean 142.5 kr: under 150
    assert band([95, 120, 135], "Restaurant") is None  # fewer than four prices


def test_fetcher_obeys_robots_sends_the_bot_name_and_caches(tmp_path):
    web = FakeWeb({
        "https://venue.example/robots.txt": (200, b"User-agent: *\nDisallow: /private\n"),
        "https://venue.example/meny": (200, b"<p>menu</p>"),
    })
    fetcher = PoliteFetcher(tmp_path, get=web, delay=0)
    assert fetcher.fetch("https://venue.example/private/x")[0] == "robots"
    assert fetcher.fetch("https://venue.example/meny")[0] == "ok"
    assert fetcher.fetch("https://venue.example/meny")[1] == b"<p>menu</p>"  # from the cache
    assert [u for u, _ in web.requests] == ["https://venue.example/robots.txt", "https://venue.example/meny"]
    assert all(h["User-Agent"] == USER_AGENT for _, h in web.requests)


def test_a_403_robots_file_blocks_the_whole_site(tmp_path):
    web = FakeWeb({"https://shy.example/robots.txt": (403, b"")})
    assert PoliteFetcher(tmp_path, get=web, delay=0).fetch("https://shy.example/")[0] == "robots"


def test_analyse_follows_menu_links_and_skips_the_wine_list(tmp_path):
    home = menu_html([], '<a href="/meny">Meny</a> <a href="/vinlista-meny">Vin</a> <a href="https://other.example/meny">Partner</a>')
    web = FakeWeb({
        "https://mamadou.example/": (200, home),
        "https://mamadou.example/meny": (200, menu_html([85, 95, 120, 185, 195, 205, 215, 225, 235])),
        "https://mamadou.example/vinlista-meny": (200, menu_html([495, 595, 695, 795, 895, 995, 1195, 1495])),
    })
    result = analyse({"id": 1, "name": "Mamadou", "type": "Restaurant", "website": "https://mamadou.example/"},
                     PoliteFetcher(tmp_path, get=web, delay=0))
    assert result["menu"]["source"] == "https://mamadou.example/meny"
    assert result["menu"]["value"] == "195–225 kr"
    assert "https://other.example/meny" not in [u for u, _ in web.requests]  # other sites' pages are not followed


def test_name_on_site_catches_a_website_stored_on_the_wrong_place():
    assert name_on_site("Tjabba Thai", "https://www.tjabbathai.se", "<title>Tjabba Thai</title>")
    assert not name_on_site("Mamadou", "https://pizzeriaroma.example/meny", "<title>Pizzeria Roma</title>")
    # Only a site sharing no name word is caught: "coco" is inside "cococarmen", so this slips through.
    assert name_on_site("CoCo Fresh Tea & Juice", "https://cococarmen.se/lunch/", "<title>Coco Carmen</title>")


@pytest.mark.parametrize(("extra", "decision", "reason"), [
    ({}, "auto", "menu prices"),
    ({"home_status": "robots"}, "none", "site robots"),
    ({"menu": None, "few_amounts": 2}, "none", "few prices on site"),
    ({"menu": None, "schema_symbol": "$$"}, "auto", "site's own price range"),
    ({"name_on_site": False}, "review", "venue name not on the site"),
    ({"menu": {"basis": "line_end"}}, "review", "prices without kr/SEK marks"),
    ({"menu": {"n": 5}}, "review", "only 5 prices"),
    ({"shared_site": "Tokyo Ramen"}, "review", "website shared with Tokyo Ramen"),
    ({"menu": {"lo": 145, "hi": 725, "value": "145–725 kr"}}, "review", "wide price range"),
    ({"menu": {"tier": 3, "lo": 390, "hi": 480}}, "review", "$$$: check"),
    ({"type": "Café", "menu": {"hi": 290, "lo": 120}}, "review", "café or bakery with high prices"),
    ({"schema_symbol": "$$$$"}, "review", "site says $$$$"),
])
def test_decisions_send_unclear_prices_to_review(extra, decision, reason):
    menu_extra = extra.pop("menu", {})
    r = {"id": 1, "name": "X", "type": "Restaurant", "url": "https://x.example", "home_status": "ok", "name_on_site": True,
         "schema_symbol": None, **extra}
    r["menu"] = None if menu_extra is None else {"tier": 2, "value": "195–225 kr", "n": 12, "lo": 195, "hi": 225, "basis": "currency", **menu_extra}
    got = decide(r)
    assert got[0] == decision and got[1].startswith(reason), got


def test_shared_websites_are_marked_only_when_the_names_differ():
    rows = [{"name": "Tokyo Diner", "url": "https://www.tokyoramen.se/a"}, {"name": "Tokyo Ramen", "url": "https://tokyoramen.se/b"},
            {"name": "Vete-Katten", "url": "https://vetekatten.se"}, {"name": "Vete-Katten", "url": "https://vetekatten.se/x"}]
    mark_shared_sites(rows)
    assert rows[0]["shared_site"] == "Tokyo Ramen" and rows[1]["shared_site"] == "Tokyo Diner"
    assert "shared_site" not in rows[2] and "shared_site" not in rows[3]


def test_shared_websites_are_found_outside_the_planned_places():
    """A run over a few ids still sees the other live places that use the same website."""
    rows = [{"name": "Vete-Katten", "url": "https://vetekatten.se/menyer"}]
    mark_shared_sites(rows, [{"name": "Vete-Katten", "website": "vetekatten.se"},
                             {"name": "Vete-Katten Bakfickan", "website": "https://www.vetekatten.se"}])
    assert rows[0]["shared_site"] == "Vete-Katten Bakfickan"


def schema_db() -> sqlite3.Connection:
    db = sqlite3.connect(":memory:")
    for path in sorted((ROOT / "drizzle").glob("0*.sql")):
        for statement in path.read_text(encoding="utf-8").split("--> statement-breakpoint"):
            if statement.strip():
                db.executescript(statement)
    return db


def add_place(db, pid, **extra):
    row = {"id": pid, "name": f"P{pid}", "type": "Restaurant", "district": "Södermalm", "description": "", "latitude": 59.3,
           "longitude": 18.07, "created_at": CAPTURED, "updated_at": "2026-12-01T00:00:00Z", "lifecycle_state": "baseline", **extra}
    db.execute(f"INSERT INTO establishments ({','.join(row)}) VALUES ({','.join('?' * len(row))})", list(row.values()))


def snapshot(db):
    return {t: sorted(db.execute(f"SELECT * FROM {t}").fetchall(), key=repr) for t in ("establishments", "place_source_facts")}


def planned(pid, decision, value="195–225 kr"):
    return {"id": pid, "decision": decision, "reason": "only 6 prices" if decision == "review" else "menu prices",
            "value": value, "source": f"https://p{pid}.example/meny", "menu": {"n": 12}}


def test_sql_fills_only_unpriced_live_places_and_undo_restores_them():
    db = schema_db()
    add_place(db, 1)
    add_place(db, 2, price_sek="$$")                 # priced by an admin since the plan: untouched
    add_place(db, 3, price_level=3)                  # admin level: untouched
    add_place(db, 4, lifecycle_state="candidate")    # not live: untouched
    add_place(db, 5)
    add_place(db, 6, chain_status="chain")           # chains are hidden: untouched
    db.commit()
    before = snapshot(db)
    sql = build_sql("prices-test", [planned(1, "auto"), planned(2, "auto"), planned(3, "auto"), planned(4, "auto"),
                                    planned(5, "review", "390–480 kr"), planned(6, "auto")], CAPTURED)
    db.executescript(sql["apply.sql"])
    prices = dict(db.execute("SELECT id, price_sek FROM establishments"))
    assert prices == {1: "195–225 kr", 2: "$$", 3: None, 4: None, 5: None, 6: None}
    fact = json.loads(db.execute("SELECT fact_json FROM place_source_facts").fetchone()[0])
    assert (fact["id"], fact["field"], fact["verification"], fact["url"]) == ("1:website:priceSEK", "priceSEK", "listed", "https://p1.example/meny")
    db.executescript(sql["apply.sql"])  # a second run changes nothing
    assert db.execute("SELECT COUNT(*) FROM place_source_facts").fetchone() == (1,)
    db.executescript(sql["undo.sql"])
    assert snapshot(db) == before

    db.executescript(sql["suggestions.sql"])
    assert db.execute("SELECT place_id, value, reason, status FROM price_suggestions").fetchall() == [(5, "390–480 kr", "only 6 prices", "pending")]
    db.executescript(sql["suggestions_undo.sql"])
    assert db.execute("SELECT COUNT(*) FROM price_suggestions").fetchone() == (0,)


def test_undo_leaves_a_price_changed_after_the_batch():
    db = schema_db()
    add_place(db, 1)
    db.commit()
    sql = build_sql("prices-test", [planned(1, "auto")], CAPTURED)
    db.executescript(sql["apply.sql"])
    db.execute("UPDATE establishments SET price_sek = '250 kr' WHERE id = 1")
    db.executescript(sql["undo.sql"])
    assert db.execute("SELECT price_sek FROM establishments WHERE id = 1").fetchone() == ("250 kr",)
    assert db.execute("SELECT COUNT(*) FROM place_source_facts").fetchone() == (1,)
