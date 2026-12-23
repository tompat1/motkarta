#!/usr/bin/env python3
"""Remove logos, icons, buttons, flags and videos that the website photo scraper stored as place photos.

The scraper (scripts/fetch_place_photos.py) took every <img> and og:image from venue sites; about one in six
stored "photos" is a logo, an app-store badge, a close button or an .svg icon. This plan removes them from:

  - production D1 place_photos (rows saved in audit_photo_cleanup, so the undo restores them exactly), and
  - public/data/place_photos.json (the static set the map merges with D1; written with --write-static).

Rules are by URL only (see is_logo_or_chrome) and match lib/lazy-media.ts, which hides the same images in the
app. A .gif is removed only when its name says it is blank, a spacer, a pixel or a copyright line: some venues
use animated gifs of their food. Photos uploaded by people (place_photo_uploads) are never touched.

This script only READS production. It writes data/audit/photo-cleanup-plan-<batch>.{md,sql} and -undo.sql.

Usage: CLOUDFLARE_ACCOUNT_ID=... python3 scripts/plan_photo_cleanup.py [--write-static]
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from scripts.audit_data_quality import AUDIT_DIR  # noqa: E402
from scripts.fetch_place_photos import is_disallowed_image_url  # noqa: E402
from scripts.plan_d1_duplicate_merge import sql_text  # noqa: E402

STATIC_PHOTOS = ROOT / "public" / "data" / "place_photos.json"
CHROME_WORDS = re.compile(
    r"(?:^|[\W_])(logos?|logga|loggo|logotyp|logotype|favicon|icons?|close|arrow|chevron|button|sprite|spinner|loader|"
    r"badge|award|certificate|google-play|app-store|appstore|blank|invisible|spacer|pixel|copyright|placeholder|tracking)(?:$|[\W_])",
    re.I,
)
NOT_A_PHOTO = re.compile(r"\.(?:svg|mp4|webm|mov|pdf)(?:$|[?#])", re.I)
# Language and country flags are small graphics; a large .jpg/.webp named "flag" can be a photo of a flag on the building.
FLAG_GRAPHIC = re.compile(r"(?:^|[\W_])(?:[a-z]{2}[-_])?flags?(?:[-_][a-z]{2,3})?\.(?:png|svg|gif)(?:$|[?#])", re.I)
NO_IMAGE_GRAPHIC = re.compile(r"(?:^|[\W_])(?:no|missing|default|dummy)[-_ ]?(?:image|img|photo|picture|bild|thumb)s?(?:$|[\W_])"
                              r"|image[-_]?not[-_]?(?:found|available)", re.I)
LANGUAGE_FLAG = re.compile(r"(?:^|/)(?:sv|en|se|gb|uk|us|fi|no|da|dk|de|fr|es|it|ar|zh|ja)\.(?:png|svg|gif|jpe?g|webp)(?:$|[?#])"
                           r"|/flags?/", re.I)
SIZE_IN_NAME = re.compile(r"[-_](\d{1,4})x(\d{1,4})(?=\.[a-z0-9]+(?:$|[?#])|$|[?#])", re.I)


def tiny_by_size(path: str) -> bool:
    match = SIZE_IN_NAME.search(path)
    return bool(match and int(match[1]) <= 100 and int(match[2]) <= 100)
PHOTO_COLUMNS = ("id", "place_id", "url", "thumbnail_url", "caption", "credit", "width", "height", "created_at",
                 "hero_focus_x", "hero_focus_y", "hero_scale", "hero_fit")


def is_logo_or_chrome(url: str) -> bool:
    from urllib.parse import unquote, urlparse

    parsed = urlparse(url or "")
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return True
    path = unquote(parsed.path + "?" + parsed.query)
    return bool(NOT_A_PHOTO.search(path) or CHROME_WORDS.search(path) or FLAG_GRAPHIC.search(path)
                or NO_IMAGE_GRAPHIC.search(path) or LANGUAGE_FLAG.search(path) or tiny_by_size(path)) or is_disallowed_image_url(url)


def build_sql(batch: str, rows: list[dict[str, Any]]) -> tuple[str, str]:
    b = sql_text(batch)
    cols = ", ".join(PHOTO_COLUMNS)
    obj = ", ".join(f"'{c}', {c}" for c in PHOTO_COLUMNS)
    lines = [f"-- Remove {len(rows)} logo/icon/button images from place_photos (batch {batch}). Undo with the -undo.sql.",
             "CREATE TABLE IF NOT EXISTS audit_photo_cleanup (batch TEXT NOT NULL, photo_id TEXT NOT NULL, row_json TEXT NOT NULL,"
             " PRIMARY KEY (batch, photo_id));"]
    for i in range(0, len(rows), 100):
        ids = ", ".join(sql_text(r["id"]) for r in rows[i : i + 100])
        lines.append(f"INSERT OR IGNORE INTO audit_photo_cleanup (batch, photo_id, row_json) SELECT {b}, id, json_object({obj})"
                     f" FROM place_photos WHERE id IN ({ids});")
    lines.append(f"DELETE FROM place_photos WHERE id IN (SELECT photo_id FROM audit_photo_cleanup WHERE batch = {b});")
    extract = ", ".join(f"json_extract(row_json, '$.{c}')" for c in PHOTO_COLUMNS)
    undo = [f"-- Undo photo cleanup batch {batch}.",
            f"INSERT OR IGNORE INTO place_photos ({cols}) SELECT {extract} FROM audit_photo_cleanup WHERE batch = {b};",
            f"DELETE FROM audit_photo_cleanup WHERE batch = {b};"]
    return "\n".join(lines) + "\n", "\n".join(undo) + "\n"


def clean_static(data: dict[str, Any]) -> tuple[dict[str, Any], int]:
    removed = 0
    out = {}
    for place, photos in data["photosByPlace"].items():
        kept = [p for p in photos if not is_logo_or_chrome(p.get("url", ""))]
        removed += len(photos) - len(kept)
        if kept:
            out[place] = kept
    return {**data, "photosByPlace": out}, removed


def main() -> int:
    from motkarta.d1_remote import query

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--batch", default=f"photos-{datetime.now(UTC):%Y-%m-%d}")
    parser.add_argument("--write-static", action="store_true", help="also rewrite public/data/place_photos.json")
    args = parser.parse_args()

    rows = query("SELECT id, place_id, url FROM place_photos")
    junk = [r for r in rows if is_logo_or_chrome(r["url"] or "")]
    per_place = Counter(r["place_id"] for r in rows)
    junk_per_place = Counter(r["place_id"] for r in junk)
    emptied = sum(1 for p, n in junk_per_place.items() if n == per_place[p])

    static = json.loads(STATIC_PHOTOS.read_text(encoding="utf-8"))
    cleaned, static_removed = clean_static(static)
    if args.write_static:
        STATIC_PHOTOS.write_text(json.dumps(cleaned, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    AUDIT_DIR.mkdir(parents=True, exist_ok=True)
    base = AUDIT_DIR / f"photo-cleanup-plan-{args.batch}"
    apply_sql, undo_sql = build_sql(args.batch, junk)
    base.with_suffix(".sql").write_text(apply_sql, encoding="utf-8")
    Path(f"{base}-undo.sql").write_text(undo_sql, encoding="utf-8")
    kinds = Counter()
    for r in junk:
        m = NOT_A_PHOTO.search(r["url"]) or CHROME_WORDS.search(r["url"])
        kinds[(m.group(1) if m and m.lastindex else (m.group(0) if m else "blocked host")).lower().strip(".")] += 1
    md = [f"# Photo cleanup plan, batch {args.batch}", "",
          f"- D1 place_photos: **{len(junk)}** of {len(rows)} are logos/icons/buttons, on {len(junk_per_place)} places;"
          f" {emptied} places are left without a website photo",
          f"- public/data/place_photos.json: **{static_removed}** images removed{' (written)' if args.write_static else ' (not written)'}",
          "", "| kind | D1 rows |", "|---|---:|", *[f"| {k} | {v} |" for k, v in kinds.most_common()], "",
          "## Every D1 row removed", "", "| photo id | place | url |", "|---|---:|---|",
          *[f"| {r['id']} | {r['place_id']} | {r['url']} |" for r in junk], ""]
    base.with_suffix(".md").write_text("\n".join(md), encoding="utf-8")
    print("\n".join(md[:5]))
    print(f"\nWrote {base.relative_to(ROOT)}.{{md,sql}} and -undo.sql")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
