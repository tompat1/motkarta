"""`publishedAt` (guide article/award/first-listing date) on curated source facts."""

import importlib
import json
import sys
import types

import pytest

from motkarta.source_dates import (
    apply_published_at,
    extract_published_at_from_html,
    normalize_published_at,
)
from scripts import enrich_curated_sources as enrich
from scripts import sync_curated_sources as sync


# --- normalize_published_at -------------------------------------------------


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("2026", "2026"),
        (2026, "2026"),
        ("2026-03", "2026-03"),
        ("2026-03-12", "2026-03-12"),
        ("2026-03-12T23:30:00+01:00", "2026-03-12"),
        ("2026-03-11T23:30:00-02:00", "2026-03-12"),
        ("2026-03-12T08:00:00Z", "2026-03-12"),
        ("  2025-11-04 ", "2025-11-04"),
    ],
)
def test_normalize_published_at_keeps_precision(value, expected):
    assert normalize_published_at(value) == expected


@pytest.mark.parametrize("value", [None, "", True, "soon", "26", "2026-13", "2026-02-31", "1850", "12/03/2026"])
def test_normalize_published_at_rejects_unusable_values(value):
    assert normalize_published_at(value) is None


def test_published_at_cannot_be_after_capture():
    assert normalize_published_at("2026-12-01", "2026-11-18T12:00:00Z") is None
    assert normalize_published_at("2026-11", "2026-11-18T12:00:00Z") == "2026-11"
    assert normalize_published_at("2027", "2026-11-18T12:00:00Z") is None
    assert normalize_published_at("2026-11-18", "2026-11-18T12:00:00Z") == "2026-11-18"


def test_apply_published_at_never_overwrites_with_invalid_value():
    fact = {"capturedAt": "2026-11-18T12:00:00Z", "publishedAt": "2025"}
    assert apply_published_at(fact, "garbage") is False
    assert apply_published_at(fact, "2027") is False
    assert fact["publishedAt"] == "2025"
    assert apply_published_at(fact, "2026-04") is True
    assert fact["publishedAt"] == "2026-04"


# --- HTML extraction (Spotted by Locals and other article pages) ------------


def test_extracts_json_ld_date_published():
    html = """<html><head><script type="application/ld+json">
    {"@context":"https://schema.org","@graph":[{"@type":"WebPage"},
    {"@type":"Article","datePublished":"2024-05-14T09:12:00+00:00","dateModified":"2026-11-01T10:00:00+00:00"}]}
    </script></head></html>"""
    assert extract_published_at_from_html(html) == "2024-05-14"


def test_extracts_meta_and_time_published():
    meta = '<meta property="article:published_time" content="2023-02-01T08:00:00Z" />'
    assert extract_published_at_from_html(meta) == "2023-02-01"
    time_tag = '<time datetime="2022-09-30" itemprop="datePublished">30 Sep</time>'
    assert extract_published_at_from_html(time_tag) == "2022-09-30"


def test_ignores_modified_times_and_missing_dates():
    html = (
        '<meta property="article:modified_time" content="2026-11-01T10:00:00Z" />'
        '<script type="application/ld+json">{"dateModified":"2026-11-01"}</script>'
        '<time datetime="2026-11-01">updated</time>'
    )
    assert extract_published_at_from_html(html) is None
    assert extract_published_at_from_html("") is None
    assert extract_published_at_from_html('<script type="application/ld+json">{broken</script>') is None


def test_extraction_respects_capture_bound():
    html = '<meta property="article:published_time" content="2026-12-30T08:00:00Z" />'
    assert extract_published_at_from_html(html, "2026-12-21T00:00:00Z") is None


# --- enrich_curated_sources --------------------------------------------------


def test_record_published_at_adds_and_refreshes_fact_dates():
    facts = [{"id": "1:guidemichelin:review", "capturedAt": "2026-11-18T12:00:00Z"}]
    enrich.record_published_at(facts, "1:guidemichelin:review", None)
    assert "publishedAt" not in facts[0]
    enrich.record_published_at(facts, "1:guidemichelin:review", "2026")
    assert facts[0]["publishedAt"] == "2026"
    enrich.record_published_at(facts, "1:guidemichelin:review", "2026-12-01")
    assert facts[0]["publishedAt"] == "2026", "a date after capture is rejected"


def test_city_break_enrichment_copies_ground_truth_published_at(tmp_path, monkeypatch):
    gt_file = tmp_path / "city_break.json"
    gt_file.write_text(
        json.dumps(
            [
                {"name": "Dated Bistro", "url": "https://example.test/a", "publishedAt": "2026-10-02"},
                {"name": "Undated Bistro", "url": "https://example.test/b"},
            ]
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(enrich, "STOCKHOLM_CITY_BREAK_GT_FILE", gt_file)
    places = [
        {"id": 1, "name": "Dated Bistro", "tags": []},
        {"id": 2, "name": "Undated Bistro", "tags": []},
    ]
    enrich.enrich_stockholm_city_break_places(places)
    dated = places[0]["sourceFacts"][0]
    undated = places[1]["sourceFacts"][0]
    assert dated["publishedAt"] == "2026-10-02"
    assert dated["capturedAt"] == "2026-11-26T22:30:00Z", "capture time is kept alongside"
    assert "publishedAt" not in undated, "no date is invented when the source exposes none"


# --- sync_curated_sources -----------------------------------------------------


def _curated_record(**overrides):
    record = {
        "sourceId": "white-guide:dated",
        "name": "Dated Krog",
        "kind": "Restaurant",
        "area": "Södermalm",
        "address": "Götgatan 1",
        "sourceName": "White Guide Nordic",
        "sourceUrl": "https://whiteguide.com/",
        "lastUpdated": "2026-08-22",
        "latitude": 59.315,
        "longitude": 18.072,
    }
    record.update(overrides)
    return record


def test_curated_sync_emits_published_fact_only_when_valid():
    dated = sync.neutral_place(_curated_record(publishedAt="2026-05"))
    fact = dated["sourceFacts"][0]
    assert fact["publishedAt"] == "2026-05"
    assert fact["capturedAt"] == "2026-08-22"
    assert fact["source"] == "White Guide Nordic"
    assert fact["placeId"] == dated["id"]
    assert fact["verification"] == "listed"

    assert "sourceFacts" not in sync.neutral_place(_curated_record())
    assert "sourceFacts" not in sync.neutral_place(_curated_record(publishedAt="2026-09-01")), "after lastUpdated"


def test_curated_sync_merges_published_fact_onto_existing_place(tmp_path):
    places_path = tmp_path / "places.json"
    curated_path = tmp_path / "curated.json"
    places_path.write_text(
        json.dumps(
            {
                "places": [
                    {
                        "id": 77,
                        "name": "Dated Krog",
                        "address": "Götgatan 1",
                        "area": "Södermalm",
                        "sourceName": "OpenStreetMap",
                        "latitude": 59.315,
                        "longitude": 18.072,
                        "sourceFacts": [{"id": "77:osm:hours", "source": "OpenStreetMap"}],
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    curated_path.write_text(json.dumps({"places": [_curated_record(publishedAt="2026")]}), encoding="utf-8")
    sync.sync_curated_sources(places_path, curated_path, quiet=True)
    sync.sync_curated_sources(places_path, curated_path, quiet=True)  # idempotent
    merged = json.loads(places_path.read_text(encoding="utf-8"))["places"][0]
    facts = {fact["id"]: fact for fact in merged["sourceFacts"]}
    assert set(facts) == {"77:osm:hours", "77:curated:whiteguidenordic"}
    assert facts["77:curated:whiteguidenordic"]["placeId"] == 77
    assert facts["77:curated:whiteguidenordic"]["publishedAt"] == "2026"


def test_repository_curated_data_has_no_unbacked_published_dates():
    """Every committed publishedAt must parse and precede its capture date."""
    payload = json.loads((sync.DEFAULT_CURATED_FILE).read_text(encoding="utf-8"))
    for record in payload["places"]:
        if "publishedAt" in record:
            assert normalize_published_at(record["publishedAt"], record.get("lastUpdated") or None), record["name"]


# --- Spotted by Locals scraper -----------------------------------------------


@pytest.fixture
def spotted_module(monkeypatch):
    # The scraper's network dependencies are not needed to test enrichment.
    for name in ("cloudscraper", "bs4"):
        if name not in sys.modules:
            stub = types.ModuleType(name)
            stub.CloudScraper = object
            monkeypatch.setitem(sys.modules, name, stub)
    monkeypatch.delitem(sys.modules, "execution.scrape_spotted_by_locals", raising=False)
    return importlib.import_module("execution.scrape_spotted_by_locals")


def test_spotted_by_locals_enrichment_carries_published_at(spotted_module):
    places = {"places": [{"id": 5, "name": "Kaffe Spot"}, {"id": 6, "name": "Other Spot"}]}
    matched = [
        {"matchedPlaceId": 5, "url": "https://x.test/5", "summary": "Great coffee", "publishedAt": "2021-04-09"},
        {"matchedPlaceId": 6, "url": "https://x.test/6", "summary": "Bar", "publishedAt": None},
    ]
    spotted_module.enrich_catalog_places(matched, places)
    first, second = (place["sourceFacts"][0] for place in places["places"])
    assert first["publishedAt"] == "2021-04-09"
    assert "publishedAt" not in second
