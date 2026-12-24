"""Plan website prices for live places that have none: read-only, writes reviewable files only.

Reads each venue's own website (start page, menu pages and PDF menus) and turns the menu's
kr amounts into a price range. Clear cases become guarded SQL; unclear ones become
"Pris saknas" suggestions for an admin to decide in /admin.

    python -m scripts.plan_website_prices --batch prices-2027-01-15
    python -m scripts.plan_website_prices --ids 2010,7155 --out .tmp/price-plan/try

Writes to the output folder (default .tmp/price-plan/<batch>/):
    plan.json         every place with its evidence and decision
    apply.sql         guarded writes for the automatic prices (price_sek + a source fact + audit)
    undo.sql          undoes apply.sql on rows nobody has changed since
    suggestions.sql   loads the review places into price_suggestions ("Pris saknas")
    suggestions_undo.sql, review.csv

Scraping rules (docs/ml/data-contracts.md): obey robots.txt, User-Agent MotkartaBot/1.0, at least
0.5 s between requests to one host, cache responses. Prices are display facts: the script never
writes price_level, scores or labels. Nothing is written to D1; apply the SQL with wrangler after review.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import re
import threading
import time
import unicodedata
import urllib.parse
import urllib.robotparser
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
USER_AGENT = "MotkartaBot/1.0 (+https://motkarta.se/bot)"
HEADERS = {"User-Agent": USER_AGENT, "Accept-Language": "sv,en;q=0.8"}
HOST_DELAY = 0.5
MAX_BYTES = 6_000_000
METHOD = "menu-amounts-v1"
SNACK_TYPES = {"Café", "Bakery", "Specialty coffee"}
# Live and shown on the map: chains are hidden, so they are not priced either.
LIVE = ("duplicate_resolution IS NULL AND merged_into_establishment_id IS NULL"
        " AND lifecycle_state IN ('baseline','verified','featured') AND COALESCE(chain_status, '') <> 'chain'")
UNPRICED = "(price_sek IS NULL OR price_sek = '') AND price_level IS NULL"

MENU_HINT = re.compile(r"\b(meny|menyn|menyer|menu|menus|a[\s-]?la[\s-]?carte|à la carte|lunch|dagens|mat|food|"
                       r"prislista|priser|kaf[eé]meny|bakverk|sortiment|brunch|middag|dinner)\b", re.I)
DRINK_HINT = re.compile(r"\b(vin|wine|dryck|drinks?|cocktails?|öl|beer|bar)\b", re.I)
# Pages whose prices are not the food menu: drink and wine lists, Christmas buffets, group and event offers.
NOT_FOOD_PAGE = re.compile(r"(vin|wine|dryck|drink|cocktail|bar-?meny|julbord|jul-|sallskap|sällskap|grupp|event|konferens|"
                           r"mote|möte|catering|brollop|bröllop|fest|presentkort|gift)", re.I)
# Explicit currency: "195 kr", "195:-", "195,-", "195 SEK", "SEK 195".
CURRENCY = re.compile(r"(?<![\d.,:])(\d{2,4})\s*(?:kr\b|kronor\b|:-|,-|sek\b)|\bsek\s*(\d{2,4})\b", re.I)
# Menu style: a dish name, then a bare price at the end of the line ("Råbiff, kapris 245").
LINE_END = re.compile(r"[A-Za-zÅÄÖåäöéè\)][^\d\n]{3,}?\s(\d{2,4})\s*$")
YEAR = re.compile(r"^(19|20)\d\d$")
GENERIC_NAME_WORDS = {"restaurang", "restaurant", "cafe", "café", "kafe", "bar", "the", "och", "and", "stockholm", "sushi",
                      "pizzeria", "bageri", "kök", "kitchen", "deli", "&", "de", "la", "le", "il", "di", "pizza", "thai", "grill"}


# --- fetching -------------------------------------------------------------------------------

Getter = Callable[..., Any]


class PoliteFetcher:
    """robots.txt, the MotkartaBot User-Agent, a per-host delay and a disk cache, safe across threads."""

    def __init__(self, cache_dir: Path, get: Getter | None = None, delay: float = HOST_DELAY):
        import requests

        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.get = get or requests.get
        self.delay = delay
        self._robots: dict[str, urllib.robotparser.RobotFileParser] = {}
        self._host_next: dict[str, float] = {}
        self._lock = threading.Lock()

    def _wait_for(self, host: str) -> None:
        # Reserve the host's next slot before sleeping, so parallel workers stay apart.
        with self._lock:
            slot = max(time.monotonic(), self._host_next.get(host, 0.0))
            self._host_next[host] = slot + self.delay
        pause = slot - time.monotonic()
        if pause > 0:
            time.sleep(pause)

    def robots_allows(self, url: str) -> bool:
        parts = urllib.parse.urlsplit(url)
        base = f"{parts.scheme}://{parts.netloc}"
        with self._lock:
            parser = self._robots.get(base)
        if parser is None:
            parser = urllib.robotparser.RobotFileParser()
            try:
                self._wait_for(parts.netloc)
                res = self.get(base + "/robots.txt", headers=HEADERS, timeout=8)
                if res.status_code in (401, 403):
                    parser.disallow_all = True
                elif res.status_code >= 400:
                    parser.allow_all = True
                else:
                    parser.parse(res.text.splitlines())
            except Exception:
                parser.allow_all = True  # robots.txt unreachable: the page request itself decides
            with self._lock:
                self._robots[base] = parser
        return parser.can_fetch(USER_AGENT, url)

    def fetch(self, url: str) -> tuple[str, bytes | None, str]:
        """(status, body, content type). Status: ok | robots | http_<code> | error."""
        key = hashlib.sha256(url.encode()).hexdigest()
        body_path, meta_path = self.cache_dir / key, self.cache_dir / f"{key}.json"
        if meta_path.exists():
            meta = json.loads(meta_path.read_text())
            return meta["status"], body_path.read_bytes() if meta["status"] == "ok" else None, meta["type"]
        body: bytes | None = None
        ctype = ""
        if not self.robots_allows(url):
            status = "robots"
        else:
            try:
                self._wait_for(urllib.parse.urlsplit(url).netloc)
                res = self.get(url, headers=HEADERS, timeout=12, stream=True)
                ctype = res.headers.get("content-type", "")
                if res.status_code != 200:
                    status = f"http_{res.status_code}"
                else:
                    body = res.raw.read(MAX_BYTES, decode_content=True)
                    status = "ok"
            except Exception:
                status = "error"
        meta_path.write_text(json.dumps({"url": url, "status": status, "type": ctype}))
        body_path.write_bytes(body or b"")
        return status, body, ctype


# --- reading prices ------------------------------------------------------------------------


def page_text(body: bytes) -> tuple[str, Any]:
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(body, "html.parser")
    for tag in soup(["script", "style", "noscript", "svg"]):
        tag.decompose()
    return soup.get_text("\n"), soup


def pdf_text(body: bytes) -> str:
    try:
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(body))
        return "\n".join((page.extract_text() or "") for page in reader.pages[:12])
    except Exception:
        return ""


def amounts(text: str) -> dict[str, list[int]]:
    """SEK amounts on a page: `currency` ones carry kr/SEK/:-, `line_end` ones end a menu line."""
    currency, line_end = [], []
    for m in CURRENCY.finditer(text):
        n = int(m.group(1) or m.group(2))
        if 20 <= n <= 4000 and not YEAR.match(str(n)):
            currency.append(n)
    for line in text.splitlines():
        line = line.strip()
        # Long lines are prose; skip opening hours ("11:00-22:00") and postcodes ("114 53").
        if len(line) > 120 or re.search(r"\d{1,2}[:.]\d{2}\s*[-–]", line) or re.search(r"\d{3}\s?\d{2}\b", line[:-4]):
            continue
        m = LINE_END.search(line)
        if m:
            n = int(m.group(1))
            if 20 <= n <= 4000 and not YEAR.match(str(n)):
                line_end.append(n)
    return {"currency": currency, "line_end": line_end}


def menu_links(base: str, soup: Any) -> list[tuple[str, str]]:
    """Up to five menu pages on the venue's own site, or PDF menus anywhere; PDFs first."""
    host = urllib.parse.urlsplit(base).netloc.removeprefix("www.")
    found: list[tuple[str, str]] = []
    for a in soup.find_all("a", href=True):
        href = urllib.parse.urljoin(base, a["href"].strip()).split("#")[0]
        label = " ".join(a.get_text(" ").split())[:60]
        if not href.startswith("http"):
            continue
        is_pdf = href.lower().split("?")[0].endswith(".pdf")
        if not (MENU_HINT.search(label) or MENU_HINT.search(urllib.parse.unquote(href))):
            continue
        if DRINK_HINT.search(label) and not MENU_HINT.search(label.replace("bar", "")):
            continue
        if urllib.parse.urlsplit(href).netloc.removeprefix("www.") != host and not is_pdf:
            continue
        if href.rstrip("/") == base.rstrip("/") or href in [f for f, _ in found]:
            continue
        found.append((href, "pdf" if is_pdf else "html"))
    found.sort(key=lambda item: item[1] != "pdf")
    return found[:5]


def tier(mean: float) -> int:
    """The display tiers in lib/price-display.ts: below 150 / through 350 / through 750 / above."""
    return 1 if mean < 150 else 2 if mean <= 350 else 3 if mean <= 750 else 4


def band(values: list[int], kind: str) -> dict[str, Any] | None:
    """Restaurants: the main-course band (50th–85th percentile). Others: the middle half."""
    v = sorted(values)
    if len(v) < 4:
        return None

    def pct(q: float) -> int:
        return v[min(len(v) - 1, int(q * len(v)))]

    lo, hi = (pct(0.5), pct(0.85)) if kind not in SNACK_TYPES else (pct(0.25), pct(0.75))
    lo, hi = 5 * round(lo / 5), 5 * round(hi / 5)
    return {"tier": tier((lo + hi) / 2), "value": f"{lo}–{hi} kr" if lo != hi else f"{lo} kr", "n": len(v), "lo": lo, "hi": hi}


def best_menu(pages: list[dict[str, Any]], kind: str) -> dict[str, Any] | None:
    """kr-marked amounts beat bare menu-line prices; then the page with the most amounts."""
    candidates = []
    for p in pages:
        if p["kind"] != "home" and NOT_FOOD_PAGE.search(urllib.parse.unquote(p["url"]).lower()):
            continue
        for rank, basis in ((0, "currency"), (1, "line_end")):
            if basis == "line_end" and p["kind"] == "home":
                continue
            b = band(p.get(basis, []), kind)
            if b:
                candidates.append((rank, -b["n"], {**b, "basis": basis, "source": p["url"], "page_kind": p["kind"]}))
    return min(candidates, key=lambda c: c[:2])[2] if candidates else None


def fold(text: str) -> str:
    return unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()


def name_on_site(name: str, url: str, html: str) -> bool:
    """Does a distinctive word of the venue's name appear in the site's address, title or opening text?

    Catches a website stored on the wrong place only when the two share no such word: a partial
    match ("coco" in "cococarmen") passes. mark_shared_sites() catches some of the rest.
    """
    tokens = [t for t in re.findall(r"[a-z0-9]+", fold(name)) if t not in GENERIC_NAME_WORDS and len(t) > 2]
    if not tokens:
        return True
    title = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
    haystack = fold(url) + " " + fold(title.group(1) if title else "") + " " + fold(html[:20000])
    return any(t in haystack for t in tokens)


def analyse(place: dict[str, Any], fetcher: PoliteFetcher) -> dict[str, Any]:
    from scripts.fetch_place_hours_and_prices import parse_schema_json_ld

    url = str(place["website"]).strip()
    url = url if url.startswith("http") else "https://" + url
    out: dict[str, Any] = {"id": place["id"], "name": place["name"], "type": place["type"], "url": url}
    status, body, _ = fetcher.fetch(url)
    out["home_status"] = status
    if status != "ok" or not body:
        return out
    html = body.decode("utf-8", errors="ignore")
    out["name_on_site"] = name_on_site(place["name"], url, html)
    symbol = str(parse_schema_json_ld(html).get("price_range") or "").strip()
    out["schema_symbol"] = symbol if re.fullmatch(r"\${1,4}", symbol) else None
    text, soup = page_text(body)
    pages = [{"url": url, "kind": "home", **amounts(text)}]
    for link, kind in menu_links(url, soup):
        st, b, ct = fetcher.fetch(link)
        if st != "ok" or not b:
            continue
        is_pdf = kind == "pdf" or "pdf" in ct
        pages.append({"url": link, "kind": "pdf" if is_pdf else "html", **amounts(pdf_text(b) if is_pdf else page_text(b)[0])})
    out["menu"] = best_menu(pages, place["type"])
    out["few_amounts"] = max((len(p.get("currency", [])) for p in pages), default=0)
    return out


def site_host(url: str) -> str:
    url = url.strip()
    return urllib.parse.urlsplit(url if url.startswith("http") else "https://" + url).netloc.removeprefix("www.").lower()


def mark_shared_sites(results: list[dict[str, Any]], site_owners: list[dict[str, Any]] | None = None) -> None:
    """A website stored on places with different names is likely wrong on one of them.

    `site_owners` ({name, website}) is every live place with a website, so a run over a few ids
    still sees the other places that share a site; it defaults to the results themselves.
    """
    owners = site_owners if site_owners is not None else [{"name": r["name"], "website": r["url"]} for r in results]
    names: dict[str, dict[str, str]] = {}
    for o in owners:
        names.setdefault(site_host(str(o["website"])), {})[" ".join(re.findall(r"[a-z0-9]+", fold(o["name"])))] = o["name"]
    for r in results:
        here = names.get(site_host(r["url"]), {})
        if len(here) > 1:
            own = " ".join(re.findall(r"[a-z0-9]+", fold(r["name"])))
            r["shared_site"] = ", ".join(sorted(name for key, name in here.items() if key != own)[:3])


def decide(r: dict[str, Any]) -> tuple[str, str]:
    """auto | review | none, and why."""
    if r["home_status"] != "ok":
        return "none", f"site {r['home_status']}"
    m, sym = r.get("menu"), r.get("schema_symbol")
    if not m and not sym:
        return "none", "few prices on site" if r.get("few_amounts") else "no menu prices found"
    if not r.get("name_on_site"):
        return "review", "venue name not on the site: the stored website may be wrong"
    if not m:
        return "auto", "site's own price range"
    if m["basis"] != "currency":
        return "review", "prices without kr/SEK marks"
    if m["n"] < 8:
        return "review", f"only {m['n']} prices"
    if r.get("shared_site"):
        return "review", f"website shared with {r['shared_site']}"
    if m["hi"] > 3 * m["lo"]:
        return "review", f"wide price range {m['value']}: food and drinks may be mixed"
    if m["tier"] >= 3:
        return "review", f"{'$' * m['tier']}: check it is the food menu"
    if r["type"] in SNACK_TYPES and m["hi"] > 250:
        return "review", "café or bakery with high prices"
    if sym and abs(len(sym) - m["tier"]) >= 2:
        return "review", f"site says {sym}, menu reads {'$' * m['tier']}"
    return "auto", "menu prices"


# --- SQL ------------------------------------------------------------------------------------


def lit(value: Any) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, int):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def build_sql(batch: str, results: list[dict[str, Any]], captured: str) -> dict[str, str]:
    """apply/undo for automatic prices, and suggestions/undo for the review places."""
    b = lit(batch)
    apply_sql = [
        f"-- Website prices, batch {batch}. Generated by scripts/plan_website_prices.py. Undo: undo.sql.",
        "CREATE TABLE IF NOT EXISTS audit_price_plan (batch TEXT, place_id INTEGER, old_price_sek TEXT, old_updated_at TEXT,"
        " new_price_sek TEXT, fact_id TEXT);",
    ]
    suggestions = [f"-- Review places for the admin tab \"Pris saknas\", batch {batch}. Needs migration 0014."]
    for r in results:
        pid = int(r["id"])
        m = r.get("menu") or {}
        value, source = r.get("value"), r.get("source")
        guard = f"id={pid} AND {UNPRICED} AND {LIVE}"
        if r.get("decision") == "auto":
            fact_id = f"{pid}:website:priceSEK"
            fact = {"id": fact_id, "placeId": pid, "field": "priceSEK", "value": value, "source": "Venue website",
                    "url": source, "capturedAt": captured, "verification": "listed", "method": METHOD,
                    "amountCount": m.get("n")}
            apply_sql += [
                f"INSERT INTO audit_price_plan SELECT {b}, id, price_sek, updated_at, {lit(value)}, {lit(fact_id)}"
                f" FROM establishments WHERE {guard};",
                f"INSERT INTO place_source_facts (id, place_id, fact_json, captured_at) SELECT {lit(fact_id)}, id,"
                f" {lit(json.dumps(fact, ensure_ascii=False))}, {lit(captured)} FROM establishments WHERE {guard}"
                " ON CONFLICT(id) DO NOTHING;",
                f"UPDATE establishments SET price_sek = {lit(value)}, updated_at = {lit(captured)} WHERE {guard};",
            ]
        elif r.get("decision") == "review":
            suggestions.append(
                "INSERT INTO price_suggestions (place_id, value, reason, source_url, amount_count, batch, status, created_at)"
                f" SELECT id, {lit(value)}, {lit(r['reason'])}, {lit(source)}, {lit(m.get('n'))}, {b}, 'pending', {lit(captured)}"
                f" FROM establishments WHERE {guard} ON CONFLICT(place_id) DO NOTHING;"
            )
    audit = f"audit_price_plan a WHERE a.batch = {b} AND a.place_id = establishments.id"
    undo_sql = [
        f"-- Undo website prices, batch {batch}: only rows still holding the batch's price.",
        f"DELETE FROM place_source_facts WHERE id IN (SELECT a.fact_id FROM audit_price_plan a JOIN establishments e"
        f" ON e.id = a.place_id WHERE a.batch = {b} AND e.price_sek = a.new_price_sek);",
        f"UPDATE establishments SET price_sek = (SELECT a.old_price_sek FROM {audit}),"
        f" updated_at = (SELECT a.old_updated_at FROM {audit})"
        f" WHERE id IN (SELECT place_id FROM audit_price_plan WHERE batch = {b})"
        f" AND price_sek = (SELECT a.new_price_sek FROM {audit});",
        f"DELETE FROM audit_price_plan WHERE batch = {b};",
    ]
    return {
        "apply.sql": "\n".join(apply_sql) + "\n",
        "undo.sql": "\n".join(undo_sql) + "\n",
        "suggestions.sql": "\n".join(suggestions) + "\n",
        "suggestions_undo.sql": f"DELETE FROM price_suggestions WHERE batch = {b} AND status = 'pending';\n",
    }


def plan(places: list[dict[str, Any]], fetcher: PoliteFetcher, workers: int = 16,
         site_owners: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(lambda p: analyse(p, fetcher), places))
    mark_shared_sites(results, site_owners)
    for r in results:
        r["decision"], r["reason"] = decide(r)
        m = r.get("menu")
        r["value"] = m["value"] if m else r.get("schema_symbol")
        r["source"] = m["source"] if m else r["url"]
    return results


def eligible_places(query: Callable[[str], list[dict[str, Any]]], ids: list[int] | None = None) -> list[dict[str, Any]]:
    """Live places with a website and no price, minus names the static catalogue already prices."""
    only = f" AND id IN ({','.join(str(i) for i in ids)})" if ids else ""
    rows = query(f"SELECT id, name, type, website FROM establishments WHERE {LIVE} AND {UNPRICED}"
                 f" AND website IS NOT NULL AND website <> ''{only}")
    catalogue = json.loads((ROOT / "public" / "data" / "places.json").read_text(encoding="utf-8"))
    priced = {str(p.get("name", "")).lower() for p in catalogue.get("places", catalogue) if p.get("priceSEK")}
    return [r for r in rows if str(r["name"]).lower() not in priced]


def write_outputs(out: Path, batch: str, results: list[dict[str, Any]], captured: str) -> None:
    out.mkdir(parents=True, exist_ok=True)
    (out / "plan.json").write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
    for name, text in build_sql(batch, results, captured).items():
        (out / name).write_text(text, encoding="utf-8")
    with (out / "review.csv").open("w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(["id", "name", "type", "price", "level", "reason", "source"])
        for r in results:
            if r["decision"] == "review":
                m = r.get("menu")
                writer.writerow([r["id"], r["name"], r["type"], r["value"], "$" * m["tier"] if m else r["value"], r["reason"], r["source"]])


def main() -> int:
    from motkarta.d1_remote import query

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--batch", default=f"prices-{datetime.now(UTC):%Y-%m-%d}")
    parser.add_argument("--out", type=Path, help="output folder (default .tmp/price-plan/<batch>)")
    parser.add_argument("--ids", help="comma-separated place ids, to try a few places")
    parser.add_argument("--limit", type=int, default=0, help="plan only the first N eligible places")
    parser.add_argument("--workers", type=int, default=16)
    args = parser.parse_args()

    ids = [int(i) for i in args.ids.split(",")] if args.ids else None
    places = eligible_places(query, ids)
    if args.limit:
        places = places[: args.limit]
    fetcher = PoliteFetcher(ROOT / ".tmp" / "price-plan" / "cache")
    captured = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    site_owners = query(f"SELECT name, website FROM establishments WHERE {LIVE} AND website IS NOT NULL AND website <> ''")
    results = plan(places, fetcher, args.workers, site_owners)
    out = args.out or ROOT / ".tmp" / "price-plan" / args.batch
    write_outputs(out, args.batch, results, captured)
    counts = Counter(r["decision"] for r in results)
    print(f"{len(results)} places: {counts['auto']} automatic, {counts['review']} for review, {counts['none']} without a price.")
    print(f"Files in {out}. Take a Time Travel bookmark before applying apply.sql or suggestions.sql.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
