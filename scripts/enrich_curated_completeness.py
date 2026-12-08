#!/usr/bin/env python3
"""Non-destructive completeness enrichment for all Motkarta curated venues.

Strict fill-missing-only policy:
- NEVER overwrites an already-populated openingHours, priceSEK, website,
  specific street address, or existing photo in public/data/place_photos.json.
- ONLY extracts verifiable neutral facts from official venue websites
  (JSON-LD, og:image, structured hours, real SEK menu prices, explicit Wi-Fi)
  and local SL transit coordinates.
- NEVER imports commercial ratings, review counts, Google popularity, stock
  photos, or category price guesses.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import html
import json
import math
import re
import ssl
import sys
import urllib.parse
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from motkarta.catalog_reconcile import (  # noqa: E402
    has_specific_street_address,
    independent_curated_sources,
    reconcile_place_evidence_and_signals,
)

PLACES_FILE = ROOT / "public" / "data" / "places.json"
PHOTOS_FILE = ROOT / "public" / "data" / "place_photos.json"
SL_STATIONS_FILE = ROOT / "data" / "stockholm-transit-stations.json"

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
)

SKIP_WEBSITE_DOMAINS = (
    "instagram.com",
    "facebook.com",
    "fb.com",
    "tiktok.com",
    "linkedin.com",
    "tripadvisor.",
    "yelp.",
    "thefork.",
    "google.com",
    "goo.gl",
    "maps.app.goo.gl",
    "wolt.com",
    "foodora.",
    "ubereats.com",
)

FORBIDDEN_IMAGE_PATTERNS = (
    "unsplash.com",
    "wikimedia.org",
    "wikipedia.org",
    "shutterstock",
    "gettyimages",
    "istockphoto",
    "pexels.com",
    "pixabay.com",
    "logo",
    "logga",
    "logotyp",
    "favicon",
    "icon",
    "sprite",
    "placeholder",
    "avatar",
    "default-image",
    "blank.",
    "1x1",
    ".svg",
    "data:image",
)

DAY_MAP = {
    "monday": "Mo",
    "tuesday": "Tu",
    "wednesday": "We",
    "thursday": "Th",
    "friday": "Fr",
    "saturday": "Sa",
    "sunday": "Su",
    "mo": "Mo",
    "tu": "Tu",
    "we": "We",
    "th": "Th",
    "fr": "Fr",
    "sa": "Sa",
    "su": "Su",
    "mån": "Mo",
    "måndag": "Mo",
    "tis": "Tu",
    "tisdag": "Tu",
    "ons": "We",
    "onsdag": "We",
    "tor": "Th",
    "tors": "Th",
    "torsdag": "Th",
    "fre": "Fr",
    "fredag": "Fr",
    "lör": "Sa",
    "lördag": "Sa",
    "sön": "Su",
    "söndag": "Su",
}

PRICE_RANGE_TO_SEK = {
    "$": "$",
    "$$": "$$",
    "$$$": "$$$",
    "$$$$": "$$$$",
    "€": "$",
    "€€": "$$",
    "€€€": "$$$",
    "€€€€": "$$$$",
}


def is_curated_place(place: dict[str, Any]) -> bool:
    tags = place.get("tags") or []
    return "Curated" in tags or len(independent_curated_sources(place)) > 0


def is_scrapable_official_url(url: Any) -> bool:
    text = str(url or "").strip()
    if not text.startswith(("http://", "https://")):
        return False
    lower = text.lower()
    if any(dom in lower for dom in SKIP_WEBSITE_DOMAINS):
        return False
    parsed = urllib.parse.urlparse(text)
    host = (parsed.hostname or "").lower()
    if not host or host in {"localhost", "127.0.0.1", "0.0.0.0"} or host.endswith(".local"):  # noqa: S104
        return False
    return True


def is_usable_photo_url(url: str) -> bool:
    if not url or not url.startswith(("http://", "https://")):
        return False
    lower = url.lower()
    if any(bad in lower for bad in FORBIDDEN_IMAGE_PATTERNS):
        return False
    return len(url) <= 600


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    )
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def fill_missing_sl_transit(places: list[dict[str, Any]]) -> int:
    if not SL_STATIONS_FILE.exists():
        return 0
    stations = json.loads(SL_STATIONS_FILE.read_text(encoding="utf-8")).get("stations") or []
    filled = 0
    for p in places:
        if p.get("nearestTransit"):
            continue
        lat, lon = p.get("latitude"), p.get("longitude")
        if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
            continue
        nearby = []
        for st in stations:
            slat, slon = st.get("latitude"), st.get("longitude")
            if not isinstance(slat, (int, float)) or not isinstance(slon, (int, float)):
                continue
            d = haversine_m(float(lat), float(lon), float(slat), float(slon))
            if d <= 1500:
                nearby.append({"name": st["name"], "modes": st.get("modes") or [], "distanceM": int(round(d))})
        nearby.sort(key=lambda x: x["distanceM"])
        if nearby:
            p["nearestTransit"] = nearby[:2]
            filled += 1
    return filled


def _iter_jsonld_objects(raw_html: str) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for match in re.finditer(
        r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
        raw_html,
        re.IGNORECASE | re.DOTALL,
    ):
        block = html.unescape(match.group(1)).strip()
        if not block:
            continue
        try:
            parsed = json.loads(block)
        except Exception:
            continue
        stack = [parsed]
        while stack:
            item = stack.pop()
            if isinstance(item, list):
                stack.extend(item)
            elif isinstance(item, dict):
                results.append(item)
                if "@graph" in item and isinstance(item["@graph"], list):
                    stack.extend(item["@graph"])
    return results


def _format_hours_spec(spec: Any) -> str | None:
    if isinstance(spec, str):
        cleaned = re.sub(r"\s+", " ", spec).strip()
        return cleaned if len(cleaned) >= 5 else None
    if isinstance(spec, list):
        if all(isinstance(x, str) for x in spec):
            cleaned = "; ".join(x.strip() for x in spec if x.strip())
            return cleaned[:160] if cleaned else None
        parts: list[str] = []
        for entry in spec:
            if not isinstance(entry, dict):
                continue
            days_raw = entry.get("dayOfWeek") or []
            if isinstance(days_raw, str):
                days_raw = [days_raw]
            days = []
            for d in days_raw:
                token = str(d).rsplit("/", 1)[-1].strip().lower()
                if token in DAY_MAP:
                    days.append(DAY_MAP[token])
            opens = str(entry.get("opens") or "").strip()[:5]
            closes = str(entry.get("closes") or "").strip()[:5]
            if days and opens and closes:
                day_str = days[0] if len(days) == 1 else f"{days[0]}-{days[-1]}"
                parts.append(f"{day_str} {opens}-{closes}")
        if parts:
            deduped = list(dict.fromkeys(parts))
            return "; ".join(deduped)[:160]
    return None


def _extract_sek_price_from_html(raw_html: str) -> str | None:
    # Strip script/style tags first to avoid false matches in JS bundles
    text = re.sub(r"<(script|style|noscript)[^>]*>.*?</\1>", " ", raw_html, flags=re.IGNORECASE | re.DOTALL)
    text = html.unescape(re.sub(r"<[^>]+>", " ", text))
    # Look for realistic Stockholm dish/meal/fika prices in SEK (45–1950 kr)
    matches = re.findall(r"(?<!\d)(\d{2,4})\s*(?:kr\b|:-|SEK\b)", text, re.IGNORECASE)
    values = [int(m) for m in matches if 45 <= int(m) <= 1950]
    if len(values) < 2:
        return None
    values.sort()
    # Trim extreme outliers (10th to 90th percentile)
    lo = values[max(0, int(len(values) * 0.1))]
    hi = values[min(len(values) - 1, int(len(values) * 0.9))]
    if lo == hi:
        return f"{lo} kr"
    return f"{lo}-{hi} kr"


def _extract_hours_from_text(raw_html: str) -> str | None:
    text = re.sub(r"<(script|style|noscript)[^>]*>.*?</\1>", " ", raw_html, flags=re.IGNORECASE | re.DOTALL)
    text = html.unescape(re.sub(r"<[^>]+>", " ", text))
    text = re.sub(r"\s+", " ", text)
    pattern = re.compile(
        r"\b((?:mån(?:dag)?|tis(?:dag)?|ons(?:dag)?|tors?(?:dag)?|fre(?:dag)?|lör(?:dag)?|sön(?:dag)?|mon|tue|wed|thu|fri|sat|sun)"
        r"(?:\s*[-–—]\s*(?:mån(?:dag)?|tis(?:dag)?|ons(?:dag)?|tors?(?:dag)?|fre(?:dag)?|lör(?:dag)?|sön(?:dag)?|mon|tue|wed|thu|fri|sat|sun))?"
        r"[:\s]+(?:\d{1,2}[:.]\d{2})\s*[-–—]\s*(?:\d{1,2}[:.]\d{2}))",
        re.IGNORECASE,
    )
    found = pattern.findall(text)
    if not found:
        return None
    cleaned = [re.sub(r"\s+", " ", f).strip() for f in found[:4]]
    return "; ".join(dict.fromkeys(cleaned))[:160]


def _extract_hero_img(raw_html: str, base_url: str) -> str | None:
    for match in re.finditer(r'<img[^>]+(?:src|data-src)=["\']([^"\']+)["\']', raw_html, re.IGNORECASE):
        raw_src = html.unescape(match.group(1).strip())
        if not raw_src or raw_src.startswith("data:"):
            continue
        candidate = urllib.parse.urljoin(base_url, raw_src)
        lower = candidate.lower()
        if not is_usable_photo_url(candidate):
            continue
        if any(ext in lower for ext in (".jpg", ".jpeg", ".webp")) or any(
            cdn in lower for cdn in ("squarespace-cdn.com", "wixstatic.com", "wp-content/uploads", "cloudinary.com")
        ):
            return candidate
    return None


def _extract_og_image(raw_html: str, base_url: str) -> str | None:
    for attr_pattern in (
        r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image["\']',
        r'<meta[^>]+name=["\']twitter:image["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+name=["\']twitter:image["\']',
    ):
        match = re.search(attr_pattern, raw_html, re.IGNORECASE)
        if match:
            candidate = urllib.parse.urljoin(base_url, html.unescape(match.group(1).strip()))
            if is_usable_photo_url(candidate):
                return candidate
    return None


def _extract_wifi_from_html(raw_html: str) -> bool:
    text = re.sub(r"<(script|style|noscript)[^>]*>.*?</\1>", " ", raw_html, flags=re.IGNORECASE | re.DOTALL)
    text = html.unescape(re.sub(r"<[^>]+>", " ", text))
    return bool(re.search(r"\b(?:free\s+wi-?fi|gratis\s+wi-?fi|wi-?fi\s+(?:available|finns|ingår|included))\b", text, re.IGNORECASE))


def _fetch_html(url: str, timeout: int = 6) -> tuple[str, str] | None:
    ctx = ssl.create_default_context()
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "sv-SE,sv;q=0.9,en;q=0.8",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            ctype = (resp.headers.get("Content-Type") or "").lower()
            if "text/html" not in ctype and "xhtml" not in ctype:
                return None
            raw = resp.read(350_000)
            final_url = resp.geturl()
            return raw.decode("utf-8", errors="ignore"), final_url
    except Exception:
        return None


def scrape_curated_venue(place: dict[str, Any], needs: set[str], timeout: int = 6) -> dict[str, Any]:
    url = str(place.get("website") or "").strip()
    if not is_scrapable_official_url(url):
        return {}
    fetched = _fetch_html(url, timeout=timeout)
    if not fetched:
        return {}
    raw_html, final_url = fetched
    found: dict[str, Any] = {"sourceUrl": final_url}

    # 1. JSON-LD extraction (highest precision)
    for obj in _iter_jsonld_objects(raw_html):
        if "openingHours" in needs and "openingHours" not in found:
            hrs = _format_hours_spec(obj.get("openingHoursSpecification") or obj.get("openingHours"))
            if hrs:
                found["openingHours"] = hrs
        if "priceSEK" in needs and "priceSEK" not in found:
            pr = str(obj.get("priceRange") or "").strip()
            if pr in PRICE_RANGE_TO_SEK:
                found["priceSEK"] = PRICE_RANGE_TO_SEK[pr]
            elif re.search(r"\d{2,4}\s*(?:kr|:-|SEK)", pr, re.IGNORECASE):
                found["priceSEK"] = pr[:40]
        if "address" in needs and "address" not in found:
            addr = obj.get("address")
            if isinstance(addr, dict):
                street = str(addr.get("streetAddress") or "").strip()
                postal = str(addr.get("postalCode") or "").strip()
                locality = str(addr.get("addressLocality") or "").strip()
                composed = ", ".join(part for part in (street, f"{postal} {locality}".strip()) if part)
                if has_specific_street_address(composed):
                    found["address"] = composed
        if "photo" in needs and "photo" not in found:
            img = obj.get("image")
            img_url = None
            if isinstance(img, str):
                img_url = img
            elif isinstance(img, list) and img:
                first = img[0]
                img_url = first if isinstance(first, str) else (first.get("url") if isinstance(first, dict) else None)
            elif isinstance(img, dict):
                img_url = img.get("url")
            if isinstance(img_url, str):
                resolved = urllib.parse.urljoin(final_url, img_url.strip())
                if is_usable_photo_url(resolved):
                    found["photo"] = resolved

    # 2. HTML fallback for remaining missing fields
    if "photo" in needs and "photo" not in found:
        og = _extract_og_image(raw_html, final_url) or _extract_hero_img(raw_html, final_url)
        if og:
            found["photo"] = og
    if "openingHours" in needs and "openingHours" not in found:
        hrs = _extract_hours_from_text(raw_html)
        if hrs:
            found["openingHours"] = hrs
    if "priceSEK" in needs and "priceSEK" not in found:
        pr = _extract_sek_price_from_html(raw_html)
        if pr:
            found["priceSEK"] = pr
    if "wifi" in needs and _extract_wifi_from_html(raw_html):
        found["wifi"] = True

    return found


def apply_curated_enrichment(
    place: dict[str, Any],
    extracted: dict[str, Any],
    photos_by_place: dict[str, Any],
    captured_at: str,
) -> list[str]:
    """Strictly non-destructive fill-missing-only application of extracted facts."""
    changes: list[str] = []
    source_url = str(extracted.get("sourceUrl") or place.get("website") or "")
    pid = place["id"]
    facts = place.setdefault("sourceFacts", [])

    def add_fact(field: str, value: str) -> None:
        fid = f"{pid}:official_site:{field}"
        if not any(f.get("id") == fid for f in facts):
            facts.append(
                {
                    "placeId": pid,
                    "source": "Official Website",
                    "url": source_url,
                    "verification": "verified",
                    "capturedAt": captured_at,
                    "id": fid,
                    "field": field,
                    "value": value,
                }
            )

    if extracted.get("address") and not has_specific_street_address(place.get("address")):
        place["address"] = extracted["address"]
        add_fact("address", extracted["address"])
        changes.append("address")

    if extracted.get("openingHours") and not str(place.get("openingHours") or "").strip():
        place["openingHours"] = extracted["openingHours"]
        add_fact("openingHours", extracted["openingHours"])
        changes.append("openingHours")

    if extracted.get("priceSEK") and not str(place.get("priceSEK") or "").strip():
        place["priceSEK"] = extracted["priceSEK"]
        add_fact("priceSEK", extracted["priceSEK"])
        changes.append("priceSEK")

    if extracted.get("wifi"):
        tags = place.setdefault("tags", [])
        if not any("wifi" in t.lower() or "wi-fi" in t.lower() for t in tags):
            tags.append("Wi-Fi")
            add_fact("wifi", "true")
            changes.append("wifi")

    pid_str = str(pid)
    if extracted.get("photo") and not photos_by_place.get(pid_str):
        host = urllib.parse.urlparse(source_url).hostname or "official site"
        photos_by_place[pid_str] = [
            {
                "id": f"official-site-photo-{pid_str}",
                "placeId": pid,
                "url": extracted["photo"],
                "thumbnailUrl": extracted["photo"],
                "caption": f"{place.get('name', '')} ({host})",
                "credit": f"Official Website ({host})",
                "width": None,
                "height": None,
            }
        ]
        changes.append("photo")

    if changes:
        reconcile_place_evidence_and_signals(place)
    return changes


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=16)
    parser.add_argument("--timeout", type=int, default=6)
    parser.add_argument("--limit", type=int, default=0, help="0 = all curated venues needing enrichment")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    places_payload = json.loads(PLACES_FILE.read_text(encoding="utf-8"))
    places: list[dict[str, Any]] = places_payload["places"]
    photos_payload = json.loads(PHOTOS_FILE.read_text(encoding="utf-8"))
    photos_by_place: dict[str, Any] = photos_payload.setdefault("photosByPlace", {})

    # Pass 1: Fill missing SL transit offline
    sl_filled = fill_missing_sl_transit(places)

    # Identify curated venues with any missing field & scrapable official site
    tasks: list[tuple[dict[str, Any], set[str]]] = []
    for p in places:
        if not is_curated_place(p):
            continue
        needs: set[str] = set()
        if not has_specific_street_address(p.get("address")):
            needs.add("address")
        if not str(p.get("openingHours") or "").strip():
            needs.add("openingHours")
        if not str(p.get("priceSEK") or "").strip():
            needs.add("priceSEK")
        if not photos_by_place.get(str(p.get("id"))):
            needs.add("photo")
        if not any("wifi" in t.lower() or "wi-fi" in t.lower() for t in (p.get("tags") or [])):
            needs.add("wifi")
        if needs and is_scrapable_official_url(p.get("website")):
            tasks.append((p, needs))

    if args.limit > 0:
        tasks = tasks[: args.limit]

    print(f"SL transit filled offline: {sl_filled}")
    print(f"Scraping {len(tasks)} curated venues with missing fields (workers={args.workers}, timeout={args.timeout}s)...")

    captured_at = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    counts = {"address": 0, "openingHours": 0, "priceSEK": 0, "photo": 0, "wifi": 0, "venues_updated": 0}

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        future_map = {pool.submit(scrape_curated_venue, p, needs, args.timeout): p for p, needs in tasks}
        for future in concurrent.futures.as_completed(future_map):
            place = future_map[future]
            try:
                extracted = future.result()
            except Exception:
                continue
            if not extracted:
                continue
            changes = apply_curated_enrichment(place, extracted, photos_by_place, captured_at)
            if changes:
                counts["venues_updated"] += 1
                for ch in changes:
                    counts[ch] += 1

    print("Enrichment results:", json.dumps(counts))
    if not args.dry_run:
        places_payload["totalPlaces"] = len(places)
        PLACES_FILE.write_text(json.dumps(places_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        photos_payload["updatedAt"] = captured_at
        photos_payload["photoPlaces"] = len(photos_by_place)
        photos_payload["totalPhotos"] = sum(len(v) for v in photos_by_place.values() if isinstance(v, list))
        PHOTOS_FILE.write_text(json.dumps(photos_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print("Saved updated public/data/places.json and public/data/place_photos.json.")


if __name__ == "__main__":
    main()
