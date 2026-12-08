"""Deterministic evidence-confidence and discovery-signal reconciliation.

Mirrored in TypeScript by ``lib/place-reconcile.ts``.

Why this exists:
OSM baseline records are initially scored from raw OSM field completeness
(address, opening_hours, website). Later pipeline stages merge curated guides
(White Guide, Michelin, Burgerdudes, Visit Stockholm, DN, SvD, etc.), web
enrichment (website, openingHours, address), and D1 edits. Without running this
reconciler after enrichment:
- ``evidence.confidence`` stayed frozen at the original OSM completeness tier
  even when corroborated by 2+ independent editorial/guide sources;
- ``discoverySignals.low_local_visibility`` and the ``"it has lower local
  visibility"`` reason stayed frozen from ``missing_website`` even after a
  website or curated guide listings were attached;
- ``verified_open`` and ``complete_profile`` drifted out of sync with enriched
  ``openingHours``, ``website``, and ``address`` fields.

Data-boundary invariants (see ``docs/ml/data-contracts.md``):
- Uses strictly open/independent signals (no commercial ratings, review counts,
  Google popularity, or paid placements).
- Discovery leads (``Thatsup``, ``Tasstipset``, ``Stockholm City Break``) and
  the OSM baseline never count as independent quality corroboration.
- Paired tags from the same editorial source (e.g. ``Burgerdudes`` +
  ``Sveriges Bästa Burgare``) are deduplicated to one independent source.
"""

from __future__ import annotations

import math
import re
from typing import Any

LOW_VISIBILITY_REASON = "it has lower local visibility"
VERIFIED_OPEN_REASON = "opening hours are listed"
COMPLETE_PROFILE_REASON = "address, opening hours, website and coordinates are present"

_GENERIC_ADDRESS_TOKENS = {
    "",
    "stockholm",
    "central stockholm",
    "central stockholm, stockholm",
    "north stockholm",
    "north stockholm, stockholm",
    "south stockholm",
    "south stockholm, stockholm",
    "södermalm, stockholm",
    "norrmalm, stockholm",
    "östermalm, stockholm",
    "vasastan, stockholm",
    "kungsholmen, stockholm",
    "gamla stan, stockholm",
    "djurgården, stockholm",
    "söderort, stockholm",
    "västerort, stockholm",
    "norrort, stockholm",
    "bromma, stockholm",
    "hägersten, stockholm",
    "farsta, stockholm",
    "enskede, stockholm",
    "johanneshov, stockholm",
    "kista, stockholm",
    "skärholmen, stockholm",
    "vällingby, stockholm",
    "spånga, stockholm",
}

_CONFIDENCE_RANK = {"Low": 1, "Medium": 2, "High": 3}

# Map normalized source/tag strings -> (canonical_source_id, display_name).
# Excludes discovery leads (Thatsup, Tasstipset, Stockholm City Break) and OSM.
_INDEPENDENT_CURATED_SOURCE_RULES: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("white_guide", "White Guide", ("white guide", "white guide nordic")),
    ("michelin", "Michelin", ("michelin", "guide michelin", "bib gourmand", "michelin selected")),
    ("burgerdudes", "Burgerdudes", ("burgerdudes", "sveriges bästa burgare", "sveriges basta burgare")),
    ("visit_stockholm", "Visit Stockholm", ("visit stockholm",)),
    ("dn", "DN", ("dn", "dagens nyheter", "dn krogkommissionen", "dn på stan")),
    ("svd", "SvD", ("svd", "svenska dagbladet", "svd krogguiden")),
    ("allt_om_mat", "Allt om Mat", ("allt om mat",)),
    ("vagabond", "Vagabond", ("vagabond",)),
    ("spotted_by_locals", "Spotted by Locals", ("spotted by locals",)),
    ("anders_husa", "Anders Husa", ("anders husa", "anders husa & kaitlin orr")),
    ("specialty_coffee_sweden", "Specialty Coffee Sweden", ("specialty coffee sweden", "european coffee trip")),
    ("svenska_gastronomipriset", "Svenska Gastronomipriset", ("stora restaurangpriset", "svenska gastronomipriset")),
    ("sveriges_basta", "Sveriges Bästa", ("sveriges bästa", "sveriges basta", "sveriges bästa bord", "sveriges bästa barer")),
    ("50_top_pizza", "50 Top Pizza", ("50 top pizza",)),
    ("star_wine_list", "Star Wine List", ("star wine list",)),
    ("krogguiden", "Krogguiden", ("krogguiden",)),
)


def _clean_text(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def has_specific_street_address(address: Any) -> bool:
    text = _clean_text(address)
    if not text:
        return False
    lower = text.lower()
    if lower in _GENERIC_ADDRESS_TOKENS:
        return False
    # A real street address either has a street number or is not merely "<area>, stockholm".
    if re.search(r"\d", text):
        return True
    if lower.endswith(", stockholm") and len(text.split(",")[0].strip().split()) <= 2:
        return False
    return len(text) >= 5


def normalized_street_address(address: Any) -> str:
    """Return normalized street + house number, or '' for generic/missing addresses."""
    if not has_specific_street_address(address):
        return ""
    first_part = _clean_text(address).split(",")[0].strip().lower()
    first_part = re.sub(r"\b\d{3}\s*\d{2}\b", "", first_part)
    return re.sub(r"\s+", " ", first_part).strip()


def _haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6371000.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    )
    return radius * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def is_same_physical_branch(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Return True if two same-name venues are the same physical branch, False if distinct streets or >= 120m apart."""
    street_a = normalized_street_address(a.get("address"))
    street_b = normalized_street_address(b.get("address"))
    if street_a and street_b:
        return street_a == street_b
    lat_a, lon_a = a.get("latitude"), a.get("longitude")
    lat_b, lon_b = b.get("latitude"), b.get("longitude")
    if (
        isinstance(lat_a, (int, float))
        and isinstance(lon_a, (int, float))
        and isinstance(lat_b, (int, float))
        and isinstance(lon_b, (int, float))
        and lat_a != 0
        and lon_a != 0
        and lat_b != 0
        and lon_b != 0
    ):
        return _haversine_meters(float(lat_a), float(lon_a), float(lat_b), float(lon_b)) < 120.0
    area_a = _clean_text(a.get("area")).lower()
    area_b = _clean_text(b.get("area")).lower()
    return bool(area_a and area_b and area_a == area_b)


def is_generic_osm_note(note: Any) -> bool:
    text = _clean_text(note)
    if not text:
        return True
    lower = text.lower()
    return (
        "from openstreetmap" in lower
        or "imported from openstreetmap" in lower
        or "needs source enrichment" in lower
    )


def independent_curated_sources(place: dict[str, Any]) -> list[tuple[str, str]]:
    """Return deduplicated (source_id, display_name) pairs for independent curated sources."""
    candidates: list[str] = []
    for tag in place.get("tags") or []:
        if isinstance(tag, str) and tag.strip():
            candidates.append(tag.strip().lower())
    for fact in place.get("sourceFacts") or []:
        if isinstance(fact, dict):
            src = _clean_text(fact.get("source")).lower()
            if src:
                candidates.append(src)
    source_name = _clean_text(place.get("sourceName")).lower()
    if source_name:
        candidates.append(source_name)

    found: dict[str, str] = {}
    for label in candidates:
        # Handle Burgerdudes / Sveriges Bästa Burgare first so it never also triggers sveriges_basta.
        if "sveriges bästa burgare" in label or "sveriges basta burgare" in label or "burgerdudes" in label:
            found.setdefault("burgerdudes", "Burgerdudes")
            continue
        # SvD Krogguiden maps to svd, not generic krogguiden.
        if "svd krogguiden" in label or label == "svd" or "svenska dagbladet" in label:
            found.setdefault("svd", "SvD")
            continue
        for source_id, display_name, patterns in _INDEPENDENT_CURATED_SOURCE_RULES:
            if source_id in found:
                continue
            for pat in patterns:
                if label == pat or (len(pat) >= 4 and pat in label):
                    found[source_id] = display_name
                    break

    return list(found.items())


def reconcile_place_evidence_and_signals(place: dict[str, Any]) -> dict[str, Any]:
    """Reconcile evidence.confidence, evidenceLabel, discoverySignals, and discoveryReasons in-place."""
    sources = independent_curated_sources(place)
    curated_count = len(sources)
    has_address = has_specific_street_address(place.get("address"))
    has_hours = bool(_clean_text(place.get("openingHours")))
    has_website = bool(_clean_text(place.get("website")))
    has_coords = place.get("latitude") is not None and place.get("longitude") is not None

    completeness = (int(has_address) + int(has_hours) + int(has_website)) / 3.0

    # 1. Reconcile evidence.confidence & verifiedAttributes
    ev = place.get("evidence")
    if not isinstance(ev, dict):
        ev = {}
        place["evidence"] = ev

    existing_conf = ev.get("confidence") if ev.get("confidence") in _CONFIDENCE_RANK else "Low"
    if (
        curated_count >= 2
        or (curated_count >= 1 and has_address and (has_website or has_hours))
        or completeness >= 0.6
    ):
        derived_conf = "High"
    elif curated_count >= 1 or completeness >= 0.3:
        derived_conf = "Medium"
    else:
        derived_conf = "Low"

    if _CONFIDENCE_RANK[derived_conf] > _CONFIDENCE_RANK[existing_conf] or "confidence" not in ev:
        ev["confidence"] = derived_conf

    derived_attrs = round(completeness * 85, 2)
    existing_attrs = ev.get("verifiedAttributes")
    if not isinstance(existing_attrs, (int, float)) or derived_attrs > existing_attrs:
        ev["verifiedAttributes"] = derived_attrs

    # Upgrade generic OSM-only evidenceLabel when corroborated by independent curated sources
    ev_label = _clean_text(place.get("evidenceLabel"))
    if curated_count >= 1 and (not ev_label or ev_label.lower() == "openstreetmap verified open data"):
        names = ", ".join(display for _, display in sources[:3])
        place["evidenceLabel"] = f"Curated ({names}) & OpenStreetMap verified"

    # 2. Reconcile discoverySignals
    low_local_visibility = (not has_website) and (curated_count == 0)
    verified_open = has_hours
    complete_profile = has_address and has_hours and has_website and has_coords

    signals = place.get("discoverySignals")
    if isinstance(signals, dict):
        signals["low_local_visibility"] = low_local_visibility
        signals["verified_open"] = verified_open
        signals["complete_profile"] = complete_profile

    # 3. Reconcile discoveryReasons so stale OSM signals never contradict current facts
    raw_reasons = place.get("discoveryReasons")
    if isinstance(raw_reasons, list):
        reasons = [r for r in raw_reasons if isinstance(r, str) and r.strip()]
        if not low_local_visibility:
            reasons = [r for r in reasons if r != LOW_VISIBILITY_REASON]
        if verified_open:
            if VERIFIED_OPEN_REASON not in reasons:
                reasons.append(VERIFIED_OPEN_REASON)
        else:
            reasons = [r for r in reasons if r != VERIFIED_OPEN_REASON]
        if complete_profile:
            if COMPLETE_PROFILE_REASON not in reasons:
                reasons.append(COMPLETE_PROFILE_REASON)
        else:
            reasons = [r for r in reasons if r != COMPLETE_PROFILE_REASON]
        place["discoveryReasons"] = reasons

    return place
