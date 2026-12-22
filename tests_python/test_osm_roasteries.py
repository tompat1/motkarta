import json
import math
from pathlib import Path

from scripts.enrich_osm_roasteries import apply, match_roaster, same_brand
from scripts.normalize_specialty_coffee import GOLD_STANDARD_SPECIALTY

ROASTERS = [
    {"osm": "node/1", "name": "Standout Coffee", "address": "Frihamnsgatan 28", "lat": 59.34095, "lon": 18.11659},
    {"osm": "node/2", "name": "Johan & Nyström", "address": "Lyftkransvägen 11", "lat": 59.2696, "lon": 18.0402},
    {"osm": "node/3", "name": "Stockholm Roast", "address": None, "lat": 59.3150, "lon": 18.0300},
]


def place(name, lat, lon, kind="Specialty coffee", note="Café from OpenStreetMap."):
    return {"name": name, "kind": kind, "latitude": lat, "longitude": lon, "tags": ["Coffee"], "note": note,
            "specialty": {"ownRoastery": False}}


def test_on_site_and_brand_roasteries_are_marked_without_renaming():
    places = [place("Standout Coffee", 59.3410, 18.1166), place("Johan & Nyström", 59.3163, 18.0640)]
    apply(places, ROASTERS)
    standout, johan = places
    assert standout["name"] == "Standout Coffee" and johan["name"] == "Johan & Nyström"
    # Placeholder notes are replaced: the app hides any note naming OpenStreetMap.
    assert standout["note"] == "Roasts its own coffee on site."
    assert johan["note"] == "Roasts its own coffee at its own roastery on Lyftkransvägen 11."
    for p in places:
        assert p["specialty"]["ownRoastery"] is True
        assert p["tags"] == ["Coffee", "Own roastery"]


def test_lookalike_names_far_away_and_non_coffee_places_are_left_alone():
    far_partial = place("Roast Stockholm Bistro", 59.40, 18.20)
    restaurant = place("Standout Coffee", 59.3410, 18.1166, kind="Restaurant")
    assert match_roaster(far_partial, ROASTERS) is None
    assert not same_brand("Drop Coffee", "Stockholm Roast")
    assert apply([restaurant], ROASTERS) == []


def test_rerun_is_idempotent_and_existing_roast_notes_are_not_repeated():
    p = place("Standout Coffee", 59.3410, 18.1166, note="Their coffee is roasted at their own roastery.")
    apply([p], ROASTERS)
    apply([p], ROASTERS)
    assert p["note"] == "Their coffee is roasted at their own roastery."
    assert p["tags"].count("Own roastery") == 1


def test_snapshot_carries_odbl_attribution():
    snapshot = json.loads(Path("data/raw/osm_coffee_roasters.json").read_text())
    assert "ODbL" in snapshot["license"] and snapshot["osmBase"]
    assert any(r["name"] == "Standout Coffee" for r in snapshot["roasters"])


def _meters(a, b):
    rad = math.pi / 180
    return 6_371_000 * math.hypot((a[0] - b[0]) * rad, (a[1] - b[1]) * rad * math.cos(a[0] * rad))


def test_gold_standard_coordinates_sit_on_land_at_the_osm_venue():
    # Hand-typed coordinates once put Standout Coffee in the water off Gärdet.
    venue = next(v for v in GOLD_STANDARD_SPECIALTY if v["name"] == "Standout Coffee")
    assert _meters((venue["lat"], venue["lon"]), (59.34095, 18.11659)) < 50
    places = json.loads(Path("public/data/places.json").read_text())["places"]
    standout = next(p for p in places if p["name"] == "Standout Coffee")
    assert _meters((standout["latitude"], standout["longitude"]), (59.34095, 18.11659)) < 50
    assert standout["specialty"]["ownRoastery"] is True


def test_real_notes_are_extended_and_no_note_names_the_data_source():
    p = place("Standout Coffee", 59.3410, 18.1166, note="A showroom and coffee bar in Frihamnen.")
    apply([p], ROASTERS)
    assert p["note"] == "A showroom and coffee bar in Frihamnen. Roasts its own coffee on site."
    places = json.loads(Path("public/data/places.json").read_text())["places"]
    marked = [x for x in places if "Own roastery" in (x.get("tags") or []) and "Roasts its own coffee" in (x.get("note") or "")]
    assert len(marked) >= 10
    assert all("openstreetmap" not in x["note"].lower() for x in marked)
