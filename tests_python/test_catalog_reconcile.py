import json
from pathlib import Path

from motkarta.catalog_reconcile import (
    COMPLETE_PROFILE_REASON,
    LOW_VISIBILITY_REASON,
    VERIFIED_OPEN_REASON,
    independent_curated_sources,
    is_generic_osm_note,
    is_same_physical_branch,
    reconcile_place_evidence_and_signals,
)


def test_moes_burger_reconciles_to_high_confidence_without_low_visibility():
    place = {
        "id": 3598919072,
        "name": "Moe's Burger",
        "address": "Köpenhamnsgatan 4, 164 42 Kista",
        "website": "https://www.instagram.com/moes.burger/",
        "latitude": 59.4039877,
        "longitude": 17.9406016,
        "tags": ["Burger", "Burgerdudes", "Sveriges Bästa Burgare", "Visit Stockholm", "Curated"],
        "evidenceLabel": "OpenStreetMap verified open data",
        "evidence": {"confidence": "Medium", "verifiedAttributes": 28.33},
        "discoverySignals": {
            "independent_business": True,
            "low_local_visibility": True,
            "verified_open": False,
            "complete_profile": False,
        },
        "discoveryReasons": ["it appears independent", LOW_VISIBILITY_REASON],
    }

    reconcile_place_evidence_and_signals(place)

    assert [src_id for src_id, _ in independent_curated_sources(place)] == ["burgerdudes", "visit_stockholm"]
    assert place["evidence"]["confidence"] == "High"
    assert "Burgerdudes" in place["evidenceLabel"]
    assert "Visit Stockholm" in place["evidenceLabel"]
    assert place["discoverySignals"]["low_local_visibility"] is False
    assert LOW_VISIBILITY_REASON not in place["discoveryReasons"]


def test_thatsup_alone_does_not_promote_sparse_venue_to_high_confidence():
    place = {
        "id": 999001,
        "name": "Sparse Bar",
        "address": "Södermalm, Stockholm",
        "tags": ["Bar", "Thatsup"],
        "evidence": {"confidence": "Low", "verifiedAttributes": 0},
        "discoverySignals": {"low_local_visibility": True, "verified_open": False, "complete_profile": False},
        "discoveryReasons": ["it appears independent", LOW_VISIBILITY_REASON],
    }

    reconcile_place_evidence_and_signals(place)

    assert independent_curated_sources(place) == []
    assert place["evidence"]["confidence"] == "Low"
    assert place["discoverySignals"]["low_local_visibility"] is True
    assert LOW_VISIBILITY_REASON in place["discoveryReasons"]


def test_complete_profile_and_verified_open_reconcile_from_current_fields():
    place = {
        "id": 999002,
        "name": "Complete Bistro",
        "address": "Odengatan 42, 113 51 Stockholm",
        "openingHours": "Mo-Su 11:00-22:00",
        "website": "https://completebistro.se",
        "latitude": 59.343,
        "longitude": 18.055,
        "tags": ["Restaurant"],
        "evidence": {"confidence": "Low"},
        "discoverySignals": {"low_local_visibility": True, "verified_open": False, "complete_profile": False},
        "discoveryReasons": ["it appears independent", LOW_VISIBILITY_REASON],
    }

    reconcile_place_evidence_and_signals(place)

    assert place["evidence"]["confidence"] == "High"
    assert place["discoverySignals"]["low_local_visibility"] is False
    assert place["discoverySignals"]["verified_open"] is True
    assert place["discoverySignals"]["complete_profile"] is True
    assert VERIFIED_OPEN_REASON in place["discoveryReasons"]
    assert COMPLETE_PROFILE_REASON in place["discoveryReasons"]
    assert LOW_VISIBILITY_REASON not in place["discoveryReasons"]


def test_is_generic_osm_note_detects_boilerplate_only():
    assert is_generic_osm_note("") is True
    assert is_generic_osm_note("Restaurant from OpenStreetMap. Cuisine tag: burger.") is True
    assert is_generic_osm_note("Bakery imported from OpenStreetMap. Needs source enrichment.") is True
    assert is_generic_osm_note("Moe's Burger in the suburb of Kista serves high-quality burgers.") is False


def test_is_same_physical_branch_preserves_distinct_street_addresses():
    molly_odenplan = {
        "name": "Molly Malone's",
        "area": "Vasastan",
        "address": "Odengatan 83, 113 22 Stockholm",
        "latitude": 59.3419,
        "longitude": 18.0478,
    }
    molly_soder = {
        "name": "Molly Malone's",
        "area": "Södermalm",
        "address": "Hornsgatan 81, Södermalm",
        "latitude": 59.3171,
        "longitude": 18.05,
    }
    fabrique_a = {
        "name": "Fabrique",
        "area": "Södermalm",
        "address": "Götgatan 24, Södermalm",
        "latitude": 59.3181,
        "longitude": 18.0715,
    }
    fabrique_b = {
        "name": "Fabrique",
        "area": "Södermalm",
        "address": "Rosenlundsgatan 28, Södermalm",
        "latitude": 59.3136,
        "longitude": 18.0566,
    }
    fabrique_a_dup = {
        "name": "Fabrique",
        "area": "Södermalm",
        "address": "Götgatan 24, 118 26 Stockholm",
        "latitude": 59.3181,
        "longitude": 18.0715,
    }
    assert is_same_physical_branch(molly_odenplan, molly_soder) is False
    assert is_same_physical_branch(fabrique_a, fabrique_b) is False
    assert is_same_physical_branch(fabrique_a, fabrique_a_dup) is True


def test_published_places_json_has_zero_stale_visibility_or_hours_signals():
    places = json.loads(Path("public/data/places.json").read_text(encoding="utf-8"))["places"]
    for place in places:
        reasons = place.get("discoveryReasons") or []
        has_website = bool(str(place.get("website") or "").strip())
        has_hours = bool(str(place.get("openingHours") or "").strip())
        curated_count = len(independent_curated_sources(place))
        if has_website or curated_count > 0:
            assert LOW_VISIBILITY_REASON not in reasons, f"Stale low visibility on {place.get('name')} ({place.get('id')})"
        if has_hours and isinstance(place.get("discoverySignals"), dict):
            assert place["discoverySignals"].get("verified_open") is True, (
                f"Stale verified_open on {place.get('name')} ({place.get('id')})"
            )
