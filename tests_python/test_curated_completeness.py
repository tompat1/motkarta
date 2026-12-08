from scripts.enrich_curated_completeness import (
    apply_curated_enrichment,
    is_scrapable_official_url,
    is_usable_photo_url,
)
from scripts.google_places_monthly_sync import build_curated_priority_queries


def test_apply_curated_enrichment_never_overwrites_populated_fields():
    place = {
        "id": 123456,
        "name": "Existing Curated Bistro",
        "area": "Södermalm",
        "address": "Götgatan 42, 118 26 Stockholm",
        "openingHours": "Mo-Fr 11:00-22:00",
        "priceSEK": "165-245 kr",
        "website": "https://existingbistro.se",
        "tags": ["Restaurant", "Curated"],
        "evidence": {"confidence": "High"},
    }
    photos_by_place = {
        "123456": [{"id": "admin-photo-1", "url": "https://cdn.example.se/real.jpg"}],
    }
    extracted = {
        "sourceUrl": "https://existingbistro.se",
        "address": "Other Street 99, Stockholm",
        "openingHours": "Tu-Su 17:00-23:00",
        "priceSEK": "$$$",
        "photo": "https://existingbistro.se/other.jpg",
        "wifi": True,
    }

    changes = apply_curated_enrichment(place, extracted, photos_by_place, "2026-12-08T00:00:00Z")

    # Only the genuinely missing wifi tag should be added; existing fields stay untouched
    assert changes == ["wifi"]
    assert place["address"] == "Götgatan 42, 118 26 Stockholm"
    assert place["openingHours"] == "Mo-Fr 11:00-22:00"
    assert place["priceSEK"] == "165-245 kr"
    assert photos_by_place["123456"][0]["id"] == "admin-photo-1"
    assert "Wi-Fi" in place["tags"]


def test_apply_curated_enrichment_fills_missing_fields_with_provenance():
    place = {
        "id": 654321,
        "name": "Sparse Curated Place",
        "area": "Vasastan",
        "address": "Vasastan, Stockholm",
        "website": "https://sparseplace.se",
        "tags": ["Restaurant", "Curated", "White Guide"],
        "evidence": {"confidence": "Medium"},
    }
    photos_by_place: dict = {}
    extracted = {
        "sourceUrl": "https://sparseplace.se",
        "address": "Odengatan 12, 114 24 Stockholm",
        "openingHours": "Mo-Sa 12:00-22:00",
        "priceSEK": "145-220 kr",
        "photo": "https://sparseplace.se/dining-room.jpg",
    }

    changes = apply_curated_enrichment(place, extracted, photos_by_place, "2026-12-08T00:00:00Z")

    assert set(changes) == {"address", "openingHours", "priceSEK", "photo"}
    assert place["address"] == "Odengatan 12, 114 24 Stockholm"
    assert place["openingHours"] == "Mo-Sa 12:00-22:00"
    assert place["priceSEK"] == "145-220 kr"
    assert photos_by_place["654321"][0]["url"] == "https://sparseplace.se/dining-room.jpg"
    assert place["evidence"]["confidence"] == "High"


def test_url_and_photo_filters_reject_social_aggregators_and_logos():
    assert is_scrapable_official_url("https://example-bistro.se") is True
    assert is_scrapable_official_url("https://www.instagram.com/moes.burger/") is False
    assert is_scrapable_official_url("https://tripadvisor.se/restaurant") is False
    assert is_scrapable_official_url("http://localhost:8080/test") is False

    assert is_usable_photo_url("https://example-bistro.se/interior.jpg") is True
    assert is_usable_photo_url("https://example-bistro.se/logo-dark.png") is False
    assert is_usable_photo_url("https://images.unsplash.com/photo-123") is False


def test_google_monthly_sync_prioritizes_curated_places_with_gaps():
    places = [
        {"id": 1, "name": "Complete Curated", "area": "Södermalm", "address": "Götgatan 1", "website": "https://a.se", "tags": ["Curated"]},
        {"id": 2, "name": "Uncurated Sparse", "area": "Vasastan", "address": "", "website": "", "tags": ["OpenStreetMap"]},
        {"id": 3, "name": "Sparse Curated", "area": "Östermalm", "address": "Östermalm, Stockholm", "website": "", "tags": ["Curated", "White Guide"]},
    ]
    photos = {"1": [{"id": "p1", "url": "https://a.se/p.jpg"}]}

    queries = build_curated_priority_queries(places, photos, limit=10)
    assert queries == ["Sparse Curated Östermalm Stockholm"]
