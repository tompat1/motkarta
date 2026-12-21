"""Source publication dates for curated facts (`publishedAt`).

`capturedAt` on a source fact is when Motkarta fetched the source. `publishedAt`
is when the *source* dated the mention: the article date, the award date, or the
first guide edition that listed the place. It is optional and must only be set
when the source itself exposes the date. Never derive it from `capturedAt`,
`lastUpdated`, sitemap `lastmod` or a page's modified time, and never guess it.

Accepted precisions (kept as given so consumers can word the date honestly):

- ``YYYY``          guide edition or award year
- ``YYYY-MM``       month
- ``YYYY-MM-DD``    day (timestamps are truncated to their UTC date)

A publication date later than the capture date is impossible (we cannot have
seen a mention before it was published) and is rejected.
"""

from __future__ import annotations

import json
import re
from datetime import UTC, date, datetime
from typing import Any

_DATE_RE = re.compile(r"^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$")
_MIN_YEAR = 1900


def _period_start(value: str) -> date | None:
    match = _DATE_RE.match(value)
    if not match:
        return None
    year, month, day = match.group(1), match.group(2), match.group(3)
    try:
        return date(int(year), int(month or 1), int(day or 1))
    except ValueError:
        return None


def _captured_date(captured_at: Any) -> date | None:
    text = str(captured_at or "").strip()
    if not text:
        return None
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return _period_start(text[:10])
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone(UTC)
    return parsed.date()


def normalize_published_at(value: Any, captured_at: Any = None) -> str | None:
    """Return a normalized `publishedAt` string, or None when it is unusable.

    `captured_at` (when given) bounds the value: a mention cannot be published
    after we captured it.
    """
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int):
        text = str(value)
    else:
        text = str(value).strip()
    if not text:
        return None
    if "T" in text or " " in text:
        try:
            parsed = datetime.fromisoformat(text.replace("Z", "+00:00").replace(" ", "T", 1))
        except ValueError:
            return None
        if parsed.tzinfo is not None:
            parsed = parsed.astimezone(UTC)
        text = parsed.date().isoformat()
    start = _period_start(text)
    if start is None or start.year < _MIN_YEAR:
        return None
    captured = _captured_date(captured_at)
    if captured is not None and start > captured:
        return None
    return text


def apply_published_at(fact: dict[str, Any], published_at: Any) -> bool:
    """Set or refresh `fact["publishedAt"]` from a source value. Returns True when changed.

    Invalid values never overwrite a stored date; a valid one replaces it so a
    corrected source date propagates on re-runs.
    """
    normalized = normalize_published_at(published_at, fact.get("capturedAt"))
    if normalized is None or fact.get("publishedAt") == normalized:
        return False
    fact["publishedAt"] = normalized
    return True


_META_PUBLISHED_RE = re.compile(
    r"<meta\b[^>]*(?:property|name|itemprop)\s*=\s*[\"'](?:article:published_time|datePublished|date|dc\.date\.issued)[\"'][^>]*>",
    re.IGNORECASE,
)
_CONTENT_RE = re.compile(r"\bcontent\s*=\s*[\"']([^\"']+)[\"']", re.IGNORECASE)
_TIME_PUBLISHED_RE = re.compile(
    r"<time\b[^>]*itemprop\s*=\s*[\"']datePublished[\"'][^>]*>|<time\b[^>]*datetime\s*=\s*[\"'][^\"']+[\"'][^>]*itemprop\s*=\s*[\"']datePublished[\"'][^>]*>",
    re.IGNORECASE,
)
_DATETIME_ATTR_RE = re.compile(r"\bdatetime\s*=\s*[\"']([^\"']+)[\"']", re.IGNORECASE)
_JSON_LD_RE = re.compile(
    r"<script\b[^>]*type\s*=\s*[\"']application/ld\+json[\"'][^>]*>(.*?)</script>",
    re.IGNORECASE | re.DOTALL,
)


def _json_ld_published(node: Any) -> str | None:
    if isinstance(node, list):
        for item in node:
            found = _json_ld_published(item)
            if found:
                return found
        return None
    if not isinstance(node, dict):
        return None
    value = node.get("datePublished")
    if isinstance(value, str) and value.strip():
        return value.strip()
    return _json_ld_published(node.get("@graph"))


def extract_published_at_from_html(html: str, captured_at: Any = None) -> str | None:
    """Read a page's own publication date (JSON-LD, meta or <time>), if it exposes one.

    Deliberately ignores modified/updated times: an edit date says nothing about
    when the source first featured the place.
    """
    if not html:
        return None
    candidates: list[str] = []
    for block in _JSON_LD_RE.findall(html):
        try:
            found = _json_ld_published(json.loads(block.strip()))
        except (ValueError, TypeError):
            continue
        if found:
            candidates.append(found)
    for tag in _META_PUBLISHED_RE.findall(html):
        content = _CONTENT_RE.search(tag)
        if content:
            candidates.append(content.group(1))
    for tag in _TIME_PUBLISHED_RE.findall(html):
        attr = _DATETIME_ATTR_RE.search(tag)
        if attr:
            candidates.append(attr.group(1))
    for candidate in candidates:
        normalized = normalize_published_at(candidate, captured_at)
        if normalized:
            return normalized
    return None
