#!/usr/bin/env python3
"""Match a list of restaurant names (from a video, an article, a tip) against Motkarta and plan what is missing.

Input: a text file with one name per line. A hint after "|" goes into the Google query, e.g.
    Leijontornet | Lilla Nygatan 5
Lines starting with # are ignored.

For every name:
  1. Look for the place in production D1 (same normalized name, merged rows left out).
  2. Ask Google Places text search for the place, metadata only: name, address, position, website, status.
     No ratings, reviews or price levels are read (see scripts/google_places_monthly_sync.py).
  3. Read the venue's own website for photos (logos and icons filtered out) and published prices.

The plan fills only what is missing or vague on a place that exists (address without a street number,
no website, no price level, fewer than 3 usable photos), removes photos that are logos or buttons,
and adds places that are not in Motkarta to the review queue as google_metadata candidates for an
admin to approve. Prices come only from the venue's own site or a price already stored as text.

This script only READS production. It writes data/audit/namelist-plan-<batch>.{json,md,sql} and -undo.sql;
every change is recorded in audit_namelist so the undo restores it exactly. No admin_review_events.

Usage: CLOUDFLARE_ACCOUNT_ID=... python3 scripts/plan_name_list.py data/name-lists/<file>.txt
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from motkarta.catalog_reconcile import _haversine_meters  # noqa: E402
from scripts.audit_data_quality import AUDIT_DIR, normalized_name  # noqa: E402
from scripts.fetch_place_hours_and_prices import classify_price_level, determine_venue_price, fetch_website_metadata  # noqa: E402
from scripts.fetch_place_photos import is_disallowed_image_url, scrape_place_website_photos  # noqa: E402
from scripts.plan_d1_duplicate_merge import sql_text  # noqa: E402
from scripts.plan_queue_enrichment import names_match  # noqa: E402

PHOTO_TARGET = 3
SAME_PLACE_METERS = 400
# Site chrome that the photo scraper has stored before: close buttons, arrows, spinners, vector icons.
JUNK_IMAGE = re.compile(r"(?:^|[\W_])(close|arrow|chevron|button|sprite|spinner|loader|burger-menu|menu-icon|badge|award|certificate|logga|logotyp)"
                        r"(?:$|[\W_])|\.(?:svg|mp4|webm|mov|pdf|gif)(?:$|\?)", re.I)
MENU_LINK = re.compile(r"""<a[^>]+href=["']([^"'#]+)["'][^>]*>(.*?)</a>""", re.I | re.S)
MENU_WORD = re.compile(r"\b(meny|menyer|menu|menus|a la carte|à la carte|mat|food|dryck|drinks)\b", re.I)
AMOUNT = re.compile(r"(?<![\d.,])(\d{2,4})\s*(?:kr\b|:-|sek\b)", re.I)
VAGUE_ADDRESS = re.compile(r"^\s*(central\s+)?stockholm\b", re.I)
ROW_COLUMNS = ("id, name, type, lifecycle_state, address, website, latitude, longitude, price_level, price_sek,"
               " candidate_source_type, candidate_source_id, duplicate_resolution, validation_label")
ALLOWED_USE = "Candidate discovery from an admin name list; never scoring."


def read_names(path: Path) -> list[dict[str, str]]:
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        name, _, hint = line.partition("|")
        out.append({"name": name.strip(), "hint": hint.strip()})
    return out


def is_junk_photo(url: str) -> bool:
    return is_disallowed_image_url(url) or bool(JUNK_IMAGE.search(url))


def vague_address(address: Any) -> bool:
    text = str(address or "").strip()
    return not text or not re.search(r"\d", text) or bool(VAGUE_ADDRESS.match(text))


def clean_google_address(address: str) -> str:
    return re.sub(r",\s*(Sverige|Sweden)\s*$", "", address.strip())


def price_from_text(value: Any) -> tuple[int | None, str | None]:
    """A price already stored as text ("$$$$", "135-415 kr") gives the level."""
    raw = str(value or "").strip()
    if not raw:
        return None, None
    level, sek = determine_venue_price({}, raw.replace(" - ", "-"), (None, None))
    if level:
        return level, sek
    match = re.fullmatch(r"(\d{2,4})\s*[-–]\s*(\d{2,4})\s*(?:kr|sek)", raw, re.I)
    if match:
        return classify_price_level((int(match[1]) + int(match[2])) / 2), None
    return None, None


def find_rows(entry: dict[str, str], rows: list[dict[str, Any]], google: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Rows in D1 that are this place: same normalized name, or the Google place id, or a name match next to the Google spot."""
    key = normalized_name(entry["name"])
    hits = [r for r in rows if normalized_name(r.get("name")) == key]
    if google:
        hits += [r for r in rows if r.get("candidate_source_type") == "google_metadata" and r.get("candidate_source_id") == google["id"]]
        if google.get("lat") is not None:
            hits += [r for r in rows if r.get("latitude") is not None and names_match(r.get("name"), entry["name"])
                     and _haversine_meters(r["latitude"], r["longitude"], google["lat"], google["lon"]) <= 100]
    unique = {r["id"]: r for r in hits}
    published = [r for r in unique.values() if r.get("lifecycle_state") in ("baseline", "verified", "featured")]
    return published or list(unique.values())


def google_search(api_key: str, entry: dict[str, str]) -> dict[str, Any] | None:
    """One text search, metadata fields only. Returns the first result whose name matches the list name."""
    import urllib.request

    query = f"{entry['name']} {entry['hint'] or 'restaurang'} Stockholm"
    body = json.dumps({"textQuery": query, "locationBias": {"circle": {"center": {"latitude": 59.3293, "longitude": 18.0686},
                                                                        "radius": 15000.0}}}).encode()
    request = urllib.request.Request(
        "https://places.googleapis.com/v1/places:searchText", data=body,
        headers={"Content-Type": "application/json", "X-Goog-Api-Key": api_key, "User-Agent": "Motkarta/1.0 metadata-only",
                 "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location,places.websiteUri,"
                                     "places.businessStatus"})
    with urllib.request.urlopen(request, timeout=15) as response:
        places = json.loads(response.read().decode()).get("places", [])
    for item in places:
        name = (item.get("displayName") or {}).get("text") or ""
        if names_match(name, entry["name"]) or normalized_name(name) == normalized_name(entry["name"]):
            loc = item.get("location") or {}
            return {"id": item["id"], "name": name, "address": clean_google_address(item.get("formattedAddress") or ""),
                    "lat": loc.get("latitude"), "lon": loc.get("longitude"), "website": item.get("websiteUri") or "",
                    "status": item.get("businessStatus") or ""}
    return None


def menu_price(amounts: list[int]) -> tuple[int | None, str | None]:
    """Price level from the SEK amounts on a menu page: the upper quartile stands for a main course or a set menu."""
    amounts = sorted(a for a in amounts if 60 <= a <= 4000)
    if len(amounts) < 4:
        return None, None
    upper = amounts[(3 * len(amounts)) // 4]
    return classify_price_level(upper), f"{amounts[0]}–{amounts[-1]} kr"


def menu_pages(url: str, html: str) -> list[str]:
    import urllib.parse

    host = urllib.parse.urlparse(url).netloc
    pages = []
    for href, label in MENU_LINK.findall(html):
        target = urllib.parse.urljoin(url, href.strip())
        text = re.sub(r"<[^>]+>", " ", label)
        if urllib.parse.urlparse(target).netloc == host and (MENU_WORD.search(text) or MENU_WORD.search(href)) \
                and not target.lower().endswith(".pdf") and target not in pages:
            pages.append(target)
    return pages[:3]


def website_facts(url: str, name: str) -> dict[str, Any]:
    from scripts.fetch_place_photos import http_get_text

    if not url:
        return {"photos": [], "price": (None, None), "priceSource": None}
    photos = [p for p in scrape_place_website_photos(url, name, limit=10) if not is_junk_photo(p["url"])]
    meta = fetch_website_metadata(url, timeout=8) or {}
    price = determine_venue_price({}, (meta.get("schema") or {}).get("price_range"), meta.get("menu_prices") or (None, None))
    source = url if price[0] else None
    if not price[0]:
        # Prices are usually on a menu page, not the start page.
        for page in menu_pages(url, http_get_text(url, timeout=8) or ""):
            text = re.sub(r"<[^>]+>", " ", http_get_text(page, timeout=8) or "")
            price = menu_price([int(a) for a in AMOUNT.findall(text)])
            if price[0]:
                source = page
                break
    return {"photos": photos, "price": price, "priceSource": source}


def plan_entry(entry, rows, photos_by_place, google, facts_for) -> dict[str, Any]:
    found = find_rows(entry, rows, google)
    item: dict[str, Any] = {"name": entry["name"], "google": google, "changes": [], "notes": []}
    if google and google.get("status") and google["status"] != "OPERATIONAL":
        item["notes"].append(f"Google says {google['status']}")
    if len(found) > 1:
        item["notes"].append("several rows in Motkarta: " + ", ".join(f"{r['name']} ({r['id']}, {r['lifecycle_state']})" for r in found))
    if not found:
        if not google:
            item["status"] = "not found"
            item["notes"].append("not in Motkarta and Google found no match: add it by hand or give a hint")
            return item
        facts = facts_for(google["website"], google["name"])
        level, sek = facts["price"]
        item["status"] = "new"
        item["new"] = {"name": google["name"], "address": google["address"], "lat": google["lat"], "lon": google["lon"],
                       "website": google["website"], "google_id": google["id"], "price_level": level, "price_sek": sek,
                       "photos": facts["photos"][:PHOTO_TARGET]}
        return item

    row = min(found, key=lambda r: _haversine_meters(r["latitude"], r["longitude"], google["lat"], google["lon"])
              if google and r.get("latitude") is not None and google.get("lat") is not None else 1e9)
    item.update({"status": "on the map" if row["lifecycle_state"] in ("baseline", "verified", "featured") else "in the queue",
                 "id": row["id"], "dbName": row["name"]})
    far = None
    if google and google.get("lat") is not None and row.get("latitude") is not None:
        far = _haversine_meters(row["latitude"], row["longitude"], google["lat"], google["lon"])
        if far > SAME_PLACE_METERS:
            item["notes"].append(f"Google's {google['name']} is {far:.0f} m from the Motkarta row: check it is the same place; nothing filled from Google")
    trust_google = bool(google) and (far is None or far <= SAME_PLACE_METERS)

    def change(col, new, source):
        item["changes"].append({"col": col, "old": row.get(col), "new": new, "source": source})

    if trust_google and vague_address(row.get("address")) and google["address"] and re.search(r"\d", google["address"]):
        change("address", google["address"], "Google Places")
    if trust_google and row.get("latitude") is None and google.get("lat") is not None:
        change("latitude", google["lat"], "Google Places")
        change("longitude", google["lon"], "Google Places")
    website = row.get("website") or (google["website"] if trust_google else "")
    if not row.get("website") and website:
        change("website", website, "Google Places")
    photos = photos_by_place.get(row["id"], [])
    junk = [p for p in photos if is_junk_photo(p["url"])]
    good = [p for p in photos if not is_junk_photo(p["url"])]
    facts = facts_for(website, row["name"]) if (row.get("price_level") is None or len(good) < PHOTO_TARGET) else {"photos": [], "price": (None, None)}
    if row.get("price_level") is None:
        level, sek = price_from_text(row.get("price_sek"))
        source = "price text already stored"
        if not level:
            (level, sek), source = facts["price"], f"menu prices on {facts.get('priceSource')}"
        if level:
            change("price_level", level, source)
            if sek and not row.get("price_sek"):
                change("price_sek", sek, source)
        else:
            item["notes"].append("no price on the venue's website: set the price level by hand")
    have = {p["url"] for p in good}
    item["removePhotos"] = [p["id"] for p in junk]
    item["addPhotos"] = [p for p in facts["photos"] if p["url"] not in have][: max(0, PHOTO_TARGET - len(good))]
    if len(good) + len(item["addPhotos"]) == 0:
        item["notes"].append("no usable photo on the venue's website: upload one in the admin")
    return item


def build_sql(batch: str, items: list[dict[str, Any]], now_iso: str) -> tuple[str, str]:
    b = sql_text(batch)
    lines = [f"-- Name-list import, batch {batch}. Generated by scripts/plan_name_list.py. Reversible with the -undo.sql.",
             "CREATE TABLE IF NOT EXISTS audit_namelist (batch TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, col TEXT NOT NULL,"
             " old_value, new_value, applied INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (batch, kind, ref, col));"]
    for it in items:
        pid = it.get("id")
        if it.get("changes"):
            # The place's timestamp before this batch, for the undo.
            lines.append(f"INSERT OR IGNORE INTO audit_namelist (batch, kind, ref, col, old_value) SELECT {b}, 'stamp', '{pid}', 'updated_at',"
                         f" updated_at FROM establishments WHERE id = {pid};")
        for c in it.get("changes", []):
            # Only while the field still holds what the plan saw.
            current = f"(SELECT {c['col']} FROM establishments WHERE id = {pid})"
            lines.append(f"INSERT OR IGNORE INTO audit_namelist (batch, kind, ref, col, old_value, new_value) SELECT {b}, 'field', '{pid}',"
                         f" '{c['col']}', {current}, {sql_text(c['new'])} WHERE {current} IS {sql_text(c['old'])};")
            lines.append(f"UPDATE establishments SET {c['col']} = {sql_text(c['new'])}, updated_at = {sql_text(now_iso)} WHERE id = {pid}"
                         f" AND EXISTS (SELECT 1 FROM audit_namelist WHERE batch = {b} AND kind = 'field' AND ref = '{pid}'"
                         f" AND col = '{c['col']}' AND applied = 0);")
            lines.append(f"UPDATE audit_namelist SET applied = 1 WHERE batch = {b} AND kind = 'field' AND ref = '{pid}' AND col = '{c['col']}';")
        for photo_id in it.get("removePhotos", []):
            row_json = ("(SELECT json_object('id', id, 'place_id', place_id, 'url', url, 'thumbnail_url', thumbnail_url, 'caption', caption,"
                        " 'credit', credit, 'width', width, 'height', height, 'created_at', created_at, 'hero_focus_x', hero_focus_x,"
                        f" 'hero_focus_y', hero_focus_y, 'hero_scale', hero_scale, 'hero_fit', hero_fit) FROM place_photos WHERE id = {sql_text(photo_id)})")
            lines.append(f"INSERT OR IGNORE INTO audit_namelist (batch, kind, ref, col, old_value) SELECT {b}, 'photo_removed', {sql_text(photo_id)},"
                         f" '', {row_json} WHERE EXISTS (SELECT 1 FROM place_photos WHERE id = {sql_text(photo_id)});")
            lines.append(f"DELETE FROM place_photos WHERE id = {sql_text(photo_id)} AND id IN (SELECT ref FROM audit_namelist"
                         f" WHERE batch = {b} AND kind = 'photo_removed');")
        place_ref = str(pid) if pid else None
        if it.get("status") == "new":
            n = it["new"]
            gid = sql_text(n["google_id"])
            description = (f"Candidate from an admin name list ({batch}). Address: {n['address']}. Facts from Google Places metadata"
                           " and the venue website; never scoring.")
            lines.append(
                "INSERT INTO establishments (name, type, district, description, price_level, price_sek, latitude, longitude, chain_status,"
                " created_at, updated_at, lifecycle_state, address, website, candidate_source_type, candidate_source_id,"
                " candidate_review_status, candidate_allowed_use) SELECT "
                + ", ".join(sql_text(v) for v in (n["name"], "Restaurant", "Stockholm", description, n["price_level"], n["price_sek"],
                                                  n["lat"], n["lon"], "unknown", now_iso, now_iso, "candidate", n["address"],
                                                  n["website"] or None, "google_metadata", n["google_id"],
                                                  "needs_open_source_or_human_verification", ALLOWED_USE))
                + f" WHERE NOT EXISTS (SELECT 1 FROM establishments WHERE candidate_source_type = 'google_metadata' AND candidate_source_id = {gid});"
            )
            lines.append(f"INSERT OR IGNORE INTO audit_namelist (batch, kind, ref, col, new_value) SELECT {b}, 'created', {gid}, '', id"
                         f" FROM establishments WHERE candidate_source_type = 'google_metadata' AND candidate_source_id = {gid}"
                         f" AND created_at = {sql_text(now_iso)};")
            place_ref = f"(SELECT id FROM establishments WHERE candidate_source_type = 'google_metadata' AND candidate_source_id = {gid})"
            photos, key = n["photos"], n["google_id"]
        else:
            photos, key = it.get("addPhotos", []), str(pid)
        for k, p in enumerate(photos, 1):
            photo_id = sql_text(f"photo-{key}-{batch}-{k}")
            lines.append(f"INSERT INTO place_photos (id, place_id, url, thumbnail_url, caption, credit, created_at) SELECT {photo_id}, {place_ref},"
                         f" {sql_text(p['url'])}, {sql_text(p['thumbnailUrl'])}, {sql_text(p['caption'])}, {sql_text(p['credit'])},"
                         f" {sql_text(now_iso)} WHERE NOT EXISTS (SELECT 1 FROM place_photos WHERE id = {photo_id});")
            lines.append(f"INSERT OR IGNORE INTO audit_namelist (batch, kind, ref, col) VALUES ({b}, 'photo_added', {photo_id}, '');")
    apply_sql = "\n".join(lines) + "\n"

    undo = [
        f"-- Undo name-list batch {batch}.",
        f"DELETE FROM place_photos WHERE id IN (SELECT ref FROM audit_namelist WHERE batch = {b} AND kind = 'photo_added');",
        "INSERT OR IGNORE INTO place_photos (id, place_id, url, thumbnail_url, caption, credit, width, height, created_at, hero_focus_x,"
        " hero_focus_y, hero_scale, hero_fit) SELECT json_extract(old_value, '$.id'), json_extract(old_value, '$.place_id'),"
        " json_extract(old_value, '$.url'), json_extract(old_value, '$.thumbnail_url'), json_extract(old_value, '$.caption'),"
        " json_extract(old_value, '$.credit'), json_extract(old_value, '$.width'), json_extract(old_value, '$.height'),"
        " json_extract(old_value, '$.created_at'), json_extract(old_value, '$.hero_focus_x'), json_extract(old_value, '$.hero_focus_y'),"
        f" json_extract(old_value, '$.hero_scale'), json_extract(old_value, '$.hero_fit') FROM audit_namelist WHERE batch = {b}"
        " AND kind = 'photo_removed';",
    ]
    cols = sorted({c["col"] for it in items for c in it.get("changes", [])})
    for col in cols:
        undo.append(f"UPDATE establishments SET {col} = (SELECT old_value FROM audit_namelist a WHERE a.batch = {b} AND a.kind = 'field'"
                    f" AND a.col = '{col}' AND a.ref = CAST(establishments.id AS TEXT)) WHERE CAST(id AS TEXT) IN"
                    f" (SELECT ref FROM audit_namelist WHERE batch = {b} AND kind = 'field' AND col = '{col}' AND applied = 1);")
    undo.append(f"UPDATE establishments SET updated_at = (SELECT old_value FROM audit_namelist a WHERE a.batch = {b} AND a.kind = 'stamp'"
                f" AND a.ref = CAST(establishments.id AS TEXT)) WHERE CAST(id AS TEXT) IN (SELECT ref FROM audit_namelist WHERE batch = {b}"
                " AND kind = 'field' AND applied = 1);")
    # A created candidate goes away only while it is still an untouched candidate.
    undo.append(f"DELETE FROM establishments WHERE id IN (SELECT new_value FROM audit_namelist WHERE batch = {b} AND kind = 'created')"
                " AND lifecycle_state = 'candidate' AND duplicate_resolution IS NULL;")
    undo.append(f"DELETE FROM audit_namelist WHERE batch = {b};")
    return apply_sql, "\n".join(undo) + "\n"


def main() -> int:
    from motkarta.d1_remote import query
    from scripts.google_places_monthly_sync import ENV_FILE

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", type=Path)
    parser.add_argument("--batch", default=f"namelist-{datetime.now(UTC):%Y-%m-%d}")
    parser.add_argument("--no-google", action="store_true", help="match against Motkarta only")
    parser.add_argument("--reject-photo", action="append", default=[], metavar="URL",
                        help="leave out a website image after looking at it (logo, map, other venue). Repeatable.")
    args = parser.parse_args()
    # Read only the Google key from .env: its Cloudflare token must not replace the wrangler login used for D1.
    api_key = os.environ.get("GOOGLE_PLACES_API_KEY", "")
    if not api_key and ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            if line.startswith("GOOGLE_PLACES_API_KEY="):
                api_key = line.split("=", 1)[1].strip()
    if args.no_google:
        api_key = ""

    entries = read_names(args.names)
    rows = [r for r in query(f"SELECT {ROW_COLUMNS} FROM establishments") if (r.get("duplicate_resolution") or "") != "merged"]
    photos_by_place: dict[int, list[dict[str, Any]]] = {}
    for p in query("SELECT id, place_id, url FROM place_photos"):
        photos_by_place.setdefault(p["place_id"], []).append(p)
    cache: dict[str, dict[str, Any]] = {}

    rejected = set(args.reject_photo)

    def facts_for(url, name):
        if url not in cache:
            facts = website_facts(url, name)
            cache[url] = {**facts, "photos": [p for p in facts["photos"] if p["url"] not in rejected]}
        return cache[url]

    items = []
    for entry in entries:
        google = None
        if api_key:
            try:
                google = google_search(api_key, entry)
            except Exception as error:  # noqa: BLE001 - one failed lookup must not stop the list
                print(f"Google lookup failed for {entry['name']}: {error}")
        items.append(plan_entry(entry, rows, photos_by_place, google, facts_for))
        print(f"{entry['name']}: {items[-1]['status']}")

    now_iso = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    AUDIT_DIR.mkdir(parents=True, exist_ok=True)
    base = AUDIT_DIR / f"namelist-plan-{args.batch}"
    apply_sql, undo_sql = build_sql(args.batch, items, now_iso)
    base.with_suffix(".sql").write_text(apply_sql, encoding="utf-8")
    Path(f"{base}-undo.sql").write_text(undo_sql, encoding="utf-8")
    base.with_suffix(".json").write_text(json.dumps({"batch": args.batch, "items": items}, ensure_ascii=False, indent=2) + "\n",
                                         encoding="utf-8")
    md = [f"# Name-list plan, batch {args.batch}", "", f"Source list: {args.names}", ""]
    for it in items:
        head = f"## {it['name']}: {it['status']}"
        if it.get("id"):
            head += f" (id {it['id']}, \"{it['dbName']}\")"
        md += [head, ""]
        if it.get("new"):
            n = it["new"]
            md.append(f"- New queue candidate: **{n['name']}**, {n['address']}, {n['website'] or 'no website'},"
                      f" price level {n['price_level'] or 'unknown'}, {len(n['photos'])} photos")
        md += [f"- {c['col']}: {c['old']!r} → {c['new']!r} ({c['source']})" for c in it.get("changes", [])]
        if it.get("removePhotos"):
            md.append(f"- Remove {len(it['removePhotos'])} logo/button images: {', '.join(it['removePhotos'])}")
        md += [f"- Add photo: {p['url']}" for p in it.get("addPhotos", [])]
        md += [f"- Note: {n}" for n in it["notes"]]
        md.append("")
    base.with_suffix(".md").write_text("\n".join(md), encoding="utf-8")
    print(f"\nWrote {base.relative_to(ROOT)}.{{json,md,sql}} and -undo.sql")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
