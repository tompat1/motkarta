import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  FRESH_PICK_TTL_DAYS,
  curatedSourceTier,
  freshPickKey,
  rankFreshPicks,
  sanitizeFreshPicks,
  toggleFreshPick,
  compareFreshNewest,
  curatedSourceLabel,
  curatedFreshness,
  freshReasonLabel,
  parsePublishedAt,
  FRESH_CURATED_WINDOW_DAYS,
  FRESH_PUBLISHED_WINDOW_DAYS,
  restoreFreshPick,
} from "../lib/fresh-picks.ts";
import { sortModeLabel, sortModesForKind } from "../src/app/shared.ts";
import { onRequestGet as getCms, onRequestPost as postCms } from "../functions/api/cms.ts";

const NOW = Date.parse("2026-12-21T12:00:00Z");
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();

function place(id, overrides = {}) {
  return { id, name: `Place ${id}`, scores: { recommendation: 50 }, ...overrides };
}

test("source tiers separate specialist guides from broad listings", () => {
  assert.equal(curatedSourceTier("Guide Michelin"), "premium");
  assert.equal(curatedSourceTier("White Guide Nordic"), "premium");
  assert.equal(curatedSourceTier("Editorial Guide (Anders Husa & Kaitlin Orr)"), "premium");
  assert.equal(curatedSourceTier("Visit Stockholm"), "broad");
  assert.equal(curatedSourceTier("Thatsup Stockholm"), "broad");
  assert.equal(curatedSourceTier("OpenStreetMap"), null);
  assert.equal(curatedSourceTier("Official Website"), null);
});

test("a sync timestamp alone does not make a place fresh", () => {
  const ranking = rankFreshPicks(
    [
      place(1, { sourceName: "OpenStreetMap", lastUpdated: iso(1) }),
      place(2, { sourceFacts: [{ source: "Official Website", capturedAt: iso(1) }] }),
    ],
    [],
    NOW,
  );
  assert.equal(ranking.size, 0);
});

test("one broad listing cannot qualify a place; a premium guide or two sources can", () => {
  const ranking = rankFreshPicks(
    [
      place(1, { sourceFacts: [{ source: "Visit Stockholm", capturedAt: iso(2) }] }),
      place(2, { sourceFacts: [{ source: "Guide Michelin", capturedAt: iso(2) }] }),
      place(3, {
        sourceFacts: [
          { source: "Visit Stockholm", capturedAt: iso(2) },
          { source: "Thatsup Stockholm", capturedAt: iso(3) },
        ],
      }),
    ],
    [],
    NOW,
  );
  assert.equal(ranking.has("public:1"), false);
  assert.equal(ranking.get("public:2")?.reason, "curated");
  assert.equal(ranking.get("public:2")?.source, "Guide Michelin");
  assert.equal(ranking.has("public:3"), true);
});

test("curated places rank by newest mention, then premium consensus, within the window", () => {
  const ranking = rankFreshPicks(
    [
      place(1, { sourceFacts: [{ source: "White Guide", capturedAt: iso(30) }] }),
      place(2, { sourceFacts: [{ source: "Burgerdudes", capturedAt: iso(5) }] }),
      place(3, {
        sourceFacts: [
          { source: "Burgerdudes", capturedAt: iso(5) },
          { source: "Guide Michelin", capturedAt: iso(40) },
        ],
      }),
      place(4, { evidenceSources: [{ name: "Dagens Nyheter", capturedAt: iso(200) }] }),
    ],
    [],
    NOW,
  );
  assert.deepEqual([...ranking.keys()], ["public:3", "public:2", "public:1"]);
  assert.equal(ranking.has("public:4"), false, "mentions older than the window are not fresh");
});

test("admin fast-tracks rank first, newest pin first, and expire after the TTL", () => {
  const places = [
    place(1, { sourceFacts: [{ source: "Guide Michelin", capturedAt: iso(1) }] }),
    place(2),
    place(3, { idNamespace: "d1" }),
    place(4),
  ];
  const picks = [
    { key: "public:2", id: 2, name: "Place 2", pinnedAt: iso(3) },
    { key: "d1:3", id: 3, idNamespace: "d1", name: "Place 3", pinnedAt: iso(1) },
    { key: "public:4", id: 4, name: "Place 4", pinnedAt: iso(FRESH_PICK_TTL_DAYS + 1) },
    { key: "public:99", id: 99, name: "Gone", pinnedAt: iso(1) },
  ];
  const ranking = rankFreshPicks(places, picks, NOW);
  assert.deepEqual([...ranking.keys()], ["d1:3", "public:2", "public:1"]);
  assert.equal(ranking.get("d1:3")?.reason, "admin");
  assert.equal(ranking.has("public:4"), false, "expired pin is dropped");
  assert.equal(ranking.has("public:99"), false, "pins for unpublished places are ignored");
});

test("the curated limit caps automatic entries but never admin pins", () => {
  const places = Array.from({ length: 10 }, (_, index) =>
    place(index + 1, { sourceFacts: [{ source: "White Guide", capturedAt: iso(index + 1) }] }),
  );
  const picks = [{ key: "public:10", id: 10, name: "Place 10", pinnedAt: iso(1) }];
  const ranking = rankFreshPicks(places, picks, NOW, { limit: 3 });
  assert.deepEqual([...ranking.keys()], ["public:10", "public:1", "public:2", "public:3"]);
});

test("toggleFreshPick adds to the front and removes when already pinned", () => {
  const added = toggleFreshPick([], { id: 7, idNamespace: "d1", name: "Drop Coffee" }, NOW);
  assert.equal(added.length, 1);
  assert.equal(added[0].key, freshPickKey({ id: 7, idNamespace: "d1" }));
  assert.equal(added[0].pinnedAt, new Date(NOW).toISOString());
  const second = toggleFreshPick(added, { id: 8, name: "Pascal" }, NOW + 1000);
  assert.deepEqual(second.map((pick) => pick.key), ["public:8", "d1:7"]);
  assert.deepEqual(toggleFreshPick(second, { id: 7, idNamespace: "d1", name: "Drop Coffee" }, NOW).map((pick) => pick.key), ["public:8"]);
});

test("sanitizeFreshPicks drops malformed, duplicate and unsafe entries", () => {
  const clean = sanitizeFreshPicks([
    { id: 1, name: " Lykke ", pinnedAt: iso(1) },
    { id: 1, name: "Duplicate", pinnedAt: iso(1) },
    { id: "2", name: "String id", pinnedAt: iso(1) },
    { id: 3, name: "", pinnedAt: iso(1) },
    { id: 4, name: "Bad date", pinnedAt: "not a date" },
    { id: 5, idNamespace: "<script>", name: "Bad namespace", pinnedAt: iso(1) },
    null,
  ]);
  assert.deepEqual(clean.map((pick) => [pick.key, pick.name]), [["public:1", "Lykke"], ["public:5", "Bad namespace"]]);
  assert.equal(clean[1].idNamespace, undefined);
  assert.deepEqual(sanitizeFreshPicks("nope"), []);
});

function createTestDb(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const DB = {
    prepare(query) {
      const statement = sqlite.prepare(query);
      let values = [];
      return {
        bind(...args) {
          values = args;
          return this;
        },
        async all() {
          return { results: statement.all(...values) };
        },
        async run() {
          statement.run(...values);
          return { success: true };
        },
      };
    },
  };
  return { DB, MOTKARTA_ADMIN_TOKEN: "fresh-test-secret" };
}

function post(body, token) {
  return new Request("https://motkarta.test/api/cms", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { "x-motkarta-admin-token": token } : {}) },
    body: JSON.stringify(body),
  });
}

test("CMS API stores fast-tracks for admins only and serves them publicly", async (t) => {
  const env = createTestDb(t);
  const picks = [{ id: 42, idNamespace: "d1", name: "Solkant", pinnedAt: iso(0) }];

  const unauth = await postCms({ request: post({ freshPicks: picks }), env });
  assert.equal(unauth.status, 401);

  const bad = await postCms({ request: post({ freshPicks: "nope" }, env.MOTKARTA_ADMIN_TOKEN), env });
  assert.equal(bad.status, 400);

  const saved = await postCms({ request: post({ freshPicks: picks }, env.MOTKARTA_ADMIN_TOKEN), env });
  assert.equal(saved.status, 200);

  const publicRes = await getCms({ request: new Request("https://motkarta.test/api/cms"), env });
  const body = await publicRes.json();
  assert.deepEqual(body.freshPicks.map((pick) => [pick.key, pick.name]), [["d1:42", "Solkant"]]);

  await postCms({ request: post({ freshPicks: null }, env.MOTKARTA_ADMIN_TOKEN), env });
  const cleared = await (await getCms({ request: new Request("https://motkarta.test/api/cms"), env })).json();
  assert.deepEqual(cleared.freshPicks, []);
});

test("bulk broad-listing crawls do not outrank specialist-guide picks", () => {
  const ranking = rankFreshPicks(
    [
      place(1, {
        sourceFacts: [
          { source: "Visit Stockholm", capturedAt: iso(1) },
          { source: "Thatsup Stockholm", capturedAt: iso(1) },
        ],
      }),
      place(2, {
        sourceFacts: [
          { source: "Visit Stockholm", capturedAt: iso(1) },
          { source: "White Guide", capturedAt: iso(20) },
        ],
      }),
    ],
    [],
    NOW,
  );
  assert.deepEqual([...ranking.keys()], ["public:2", "public:1"]);
  assert.equal(ranking.get("public:2")?.source, "White Guide", "freshness is dated by the specialist mention");
});

test("Newest first orders by pin time or specialist mention date, not editorial rank", () => {
  const places = [
    place(1, { sourceFacts: [{ source: "Guide Michelin", capturedAt: iso(10) }] }),
    place(2, { sourceFacts: [{ source: "White Guide", capturedAt: iso(2) }] }),
    place(3, {
      sourceFacts: [
        { source: "Visit Stockholm", capturedAt: iso(1) },
        { source: "Thatsup Stockholm", capturedAt: iso(1) },
      ],
    }),
    place(4),
  ];
  const picks = [{ key: "public:4", id: 4, name: "Place 4", pinnedAt: iso(5) }];
  const ranking = rankFreshPicks(places, picks, NOW);
  // Editorial order: pin, then specialist-backed by date, then broad-only.
  assert.deepEqual([...ranking.keys()], ["public:4", "public:2", "public:1", "public:3"]);
  const newest = [...ranking.keys()].sort((a, b) => compareFreshNewest(ranking.get(a), ranking.get(b)));
  // Pins carry a genuine date, so they sort before crawl-dated places.
  assert.deepEqual(newest, ["public:4", "public:3", "public:2", "public:1"]);
  assert.ok(compareFreshNewest(ranking.get("public:1"), undefined) < 0, "unranked places sort last");
});

test("Newest first is only offered for the Fresh picks list", () => {
  assert.ok(sortModesForKind("Fresh").includes("Newest"));
  assert.equal(sortModesForKind("All places").includes("Newest"), false);
  assert.equal(sortModesForKind("Restaurant").includes("Newest"), false);
  assert.ok(sortModesForKind("Restaurant").includes("Motkarta score"));
  assert.equal(sortModeLabel("Newest", "sv"), "Nyast först");
  assert.equal(sortModeLabel("Newest", "en"), "Newest first");
});

test("fast-track lives in the admin-only + menu, not in the public list", async () => {
  const { readFile } = await import("node:fs/promises");
  const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
  const panel = await readFile(new URL("../src/components/FreshPicks.tsx", import.meta.url), "utf8");
  const modal = await readFile(new URL("../src/components/ConciergeSuperpowerModal.tsx", import.meta.url), "utf8");

  const menuEntries = app.match(/\{isCmsAdmin \? \(\s*<button[\s\S]{0,300}?setSuperpowerMode\("fresh_pick"\)/g) ?? [];
  assert.equal(menuEntries.length, 3, "+ menu and both desktop contribute rows offer Fresh pick behind isCmsAdmin");
  assert.equal(/setSuperpowerMode\("fresh_pick"\)/.test(app.replace(/\{isCmsAdmin \? \([\s\S]*?\) : null\}/g, "")), false,
    "no ungated fresh_pick entry");
  assert.match(modal, /mode === "fresh_pick" && <FreshPickManager/);
  assert.equal(/<FreshPickToggle/.test(app), false, "map card no longer carries the toggle");

  const panelStart = panel.indexOf("export function FreshPicksPanel");
  const panelSource = panel.slice(panelStart, panel.indexOf("\n}\n", panelStart));
  assert.equal(/isCmsAdmin|toggleFreshPick|<input/.test(panelSource), false, "public panel has no admin controls");
});

test("source labels match the source chips", () => {
  assert.equal(curatedSourceLabel("Guide Michelin"), "Michelin");
  assert.equal(curatedSourceLabel("Editorial Guide (Anders Husa & Kaitlin Orr)"), "Husa Guide");
  assert.equal(curatedSourceLabel("Anders Husa & Kaitlin Orr Guide"), "Husa Guide");
  assert.equal(curatedSourceLabel("Dagens Nyheter"), "DN");
  assert.equal(curatedSourceLabel("OpenStreetMap"), null);
});

test("reason line labels editorial pins and words source dates as checked, not new", () => {
  const at = Date.parse("2026-11-20T12:00:00Z");
  const curated = { rank: 1, reason: "curated", freshAt: at, source: "Guide Michelin" };
  const pin = { rank: 0, reason: "admin", freshAt: Date.parse("2026-12-03T09:00:00Z") };
  assert.equal(freshReasonLabel(curated, "sv"), "Michelin · kontrollerad 20 nov. 2026");
  assert.equal(freshReasonLabel(curated, "en"), "Michelin · checked 20 Nov 2026");
  assert.equal(freshReasonLabel(pin, "sv"), "Motkarta-redaktionen · tipsat 3 dec. 2026");
  assert.equal(freshReasonLabel(pin, "en"), "Motkarta editors · picked 3 Dec 2026");
  assert.equal(freshReasonLabel(undefined, "sv"), null);
  for (const text of [freshReasonLabel(curated, "sv"), freshReasonLabel(curated, "en")]) {
    assert.equal(/\b(ny|nytt|new|opened|öppnat)\b/i.test(text), false, "never implies a new opening");
  }
});

test("visitor explainer avoids admin jargon, stays short and has no extra link", async () => {
  const { readFile } = await import("node:fs/promises");
  const panel = await readFile(new URL("../src/components/FreshPicks.tsx", import.meta.url), "utf8");
  const start = panel.indexOf("export function FreshPicksPanel");
  const intro = panel.slice(start, panel.indexOf("\n}\n", start));
  assert.equal(/snabbsp|fast-track/i.test(intro), false);
  // The reason line on each place carries the date wording (listad / kontrollerad); the intro stays one sentence.
  const sentences = intro.match(/"(Nyligen uppmärksammat[^"]*|Recently recognised[^"]*)"/g) ?? [];
  assert.equal(sentences.length, 2, "one sentence per language");
  // "Fresh" means newly recognised, not newly opened: the intro says the list mixes old and new.
  assert.match(sentences[0], /hundraåriga klassiker till nyöppnat/);
  assert.match(sentences[1], /century-old classics to new openings/);
  for (const sentence of sentences) {
    assert.ok(sentence.length < 130, `intro too long: ${sentence}`);
  }
  // The category pills already lead back to all places; the panel is text only.
  assert.doesNotMatch(intro, /Visa alla ställen|Show all places|<button/);
});

test("default sort is named for what Fresh picks does with it", async () => {
  const { sortModeLabel } = await import("../src/app/shared.ts");
  assert.equal(sortModeLabel("Motkarta score", "sv", "Fresh"), "Utvalt först");
  assert.equal(sortModeLabel("Motkarta score", "en", "Fresh"), "Top picks first");
  assert.equal(sortModeLabel("Motkarta score", "sv", "All places"), "Motkarta-poäng");
});

// --- Guide publication dates (publishedAt) versus crawl dates (capturedAt) ---

test("parsePublishedAt keeps precision, rejects malformed and post-capture dates", () => {
  assert.deepEqual(parsePublishedAt("2026"), { at: Date.UTC(2026, 0, 1), precision: "year" });
  assert.deepEqual(parsePublishedAt("2026-03"), { at: Date.UTC(2026, 2, 1), precision: "month" });
  assert.deepEqual(parsePublishedAt("2026-03-12"), { at: Date.UTC(2026, 2, 12), precision: "day" });
  assert.equal(parsePublishedAt("2026-03-12T08:30:00Z")?.precision, "day");
  for (const bad of ["", "soon", "26", "2026-13", "2026-02-31", "1850", 2026, null, undefined]) {
    assert.equal(parsePublishedAt(bad), null, `rejects ${String(bad)}`);
  }
  const captured = Date.parse("2026-11-18T12:00:00Z");
  assert.equal(parsePublishedAt("2026-12-01", captured), null, "cannot be published after we captured it");
  assert.equal(parsePublishedAt("2026-11-18", captured)?.precision, "day");
});

test("a guide publication date is preferred over the crawl date of the same mention", () => {
  const fresh = curatedFreshness(
    place(1, { sourceFacts: [{ source: "Guide Michelin", capturedAt: iso(30), publishedAt: "2026-06-02" }] }),
  );
  assert.equal(fresh.dateKind, "published");
  assert.equal(fresh.datePrecision, "day");
  assert.equal(fresh.freshAt, Date.UTC(2026, 5, 2));

  const crawlOnly = curatedFreshness(place(2, { sourceFacts: [{ source: "Guide Michelin", capturedAt: iso(30) }] }));
  assert.equal(crawlOnly.dateKind, "captured");
  assert.equal(crawlOnly.freshAt, NOW - 30 * DAY);
  assert.equal(crawlOnly.datePrecision, undefined);
});

test("an old guide date keeps a long-listed venue out even when it was crawled recently", () => {
  const ranking = rankFreshPicks(
    [
      place(1, {
        sourceFacts: [
          { source: "Guide Michelin", capturedAt: iso(31), publishedAt: "2019" },
          { source: "White Guide", capturedAt: iso(31) },
        ],
      }),
    ],
    [],
    NOW,
  );
  assert.equal(ranking.size, 0, "a 2019 listing is not fresh, whatever the crawl date");
});

test("top of the list orders by genuine guide dates before one crawl batch", () => {
  // Reproduces the 2026-12-21 hand-check: one crawl batch (18-20 Nov) of
  // long-established venues, plus a few places whose guides expose real dates.
  const batch = (day) => new Date(Date.UTC(2026, 10, day, 12)).toISOString();
  const places = [
    place(1, { name: "Crawl A", sourceFacts: [{ source: "Guide Michelin", capturedAt: batch(20) }] }),
    place(2, { name: "Crawl B", sourceFacts: [{ source: "White Guide", capturedAt: batch(19) }] }),
    place(3, { name: "Crawl C", sourceFacts: [{ source: "Burgerdudes", capturedAt: batch(18) }] }),
    place(4, {
      name: "Award March",
      sourceFacts: [{ source: "Stora Restaurangpriset", capturedAt: batch(18), publishedAt: "2026-03-09" }],
    }),
    place(5, {
      name: "Article Oct",
      evidenceSources: [{ name: "Dagens Nyheter", capturedAt: batch(19), publishedAt: "2026-10-04T06:00:00Z" }],
    }),
    place(6, { name: "Edition 2026", sourceFacts: [{ source: "Guide Michelin", capturedAt: batch(20), publishedAt: "2026" }] }),
    place(7, { name: "Broad dated", sourceFacts: [
      { source: "Visit Stockholm", capturedAt: batch(20), publishedAt: "2026-11-01" },
      { source: "Thatsup Stockholm", capturedAt: batch(20) },
    ] }),
  ];
  const ranking = rankFreshPicks(places, [], NOW);
  assert.deepEqual(
    [...ranking.keys()],
    ["public:5", "public:4", "public:6", "public:1", "public:2", "public:3", "public:7"],
    "guide-dated specialist places by guide date, then the crawl batch, then broad-only",
  );
  assert.equal(ranking.get("public:5")?.dateKind, "published");
  assert.equal(ranking.get("public:6")?.datePrecision, "year");
  assert.equal(ranking.get("public:1")?.dateKind, "captured");

  const newest = [...ranking.keys()].sort((a, b) => compareFreshNewest(ranking.get(a), ranking.get(b)));
  // Newest first: every genuine guide date (even broad-only) before crawl dates.
  assert.deepEqual(newest, ["public:7", "public:5", "public:4", "public:6", "public:1", "public:2", "public:3"]);
});

test("guide dates use the yearly window; crawl dates keep the short window", () => {
  assert.ok(FRESH_PUBLISHED_WINDOW_DAYS > FRESH_CURATED_WINDOW_DAYS);
  const ranking = rankFreshPicks(
    [
      place(1, { sourceFacts: [{ source: "White Guide", capturedAt: iso(1), publishedAt: iso(200).slice(0, 10) }] }),
      place(2, { sourceFacts: [{ source: "White Guide", capturedAt: iso(200) }] }),
      place(3, { sourceFacts: [{ source: "White Guide", capturedAt: iso(1), publishedAt: iso(400).slice(0, 10) }] }),
    ],
    [],
    NOW,
  );
  assert.deepEqual([...ranking.keys()], ["public:1"]);
});

test("an invalid or impossible guide date falls back to the crawl date", () => {
  const ranking = rankFreshPicks(
    [
      place(1, { sourceFacts: [{ source: "Guide Michelin", capturedAt: iso(5), publishedAt: "not a date" }] }),
      place(2, { sourceFacts: [{ source: "Guide Michelin", capturedAt: iso(5), publishedAt: iso(1) }] }),
    ],
    [],
    NOW,
  );
  assert.equal(ranking.get("public:1")?.dateKind, "captured");
  assert.equal(ranking.get("public:2")?.dateKind, "captured", "published after capture is ignored");
});

test("reason line says listed for guide dates at their precision, checked for crawl dates", () => {
  const year = { rank: 1, reason: "curated", freshAt: Date.UTC(2026, 0, 1), dateKind: "published", datePrecision: "year", source: "Guide Michelin" };
  const month = { ...year, freshAt: Date.UTC(2026, 2, 1), datePrecision: "month", source: "Dagens Nyheter" };
  const day = { ...year, freshAt: Date.UTC(2026, 2, 12), datePrecision: "day", source: "White Guide Nordic" };
  const crawl = { rank: 2, reason: "curated", freshAt: Date.parse("2026-11-20T12:00:00Z"), dateKind: "captured", source: "Guide Michelin" };
  assert.equal(freshReasonLabel(year, "sv"), "Michelin · listad 2026");
  assert.equal(freshReasonLabel(year, "en"), "Michelin · listed 2026");
  assert.equal(freshReasonLabel(month, "sv"), "DN · listad mars 2026");
  assert.equal(freshReasonLabel(month, "en"), "DN · listed March 2026");
  assert.equal(freshReasonLabel(day, "sv"), "White Guide · listad 12 mars 2026");
  assert.equal(freshReasonLabel(day, "en"), "White Guide · listed 12 Mar 2026");
  assert.equal(freshReasonLabel(crawl, "sv"), "Michelin · kontrollerad 20 nov. 2026");
  assert.equal(freshReasonLabel(crawl, "en"), "Michelin · checked 20 Nov 2026");
  for (const entry of [year, month, day]) {
    for (const lang of ["sv", "en"]) {
      const text = freshReasonLabel(entry, lang);
      assert.equal(/kontrollerad|checked/.test(text), false, "guide dates are not worded as our check");
      assert.equal(/\b(ny|nytt|new|opened|öppnat)\b/i.test(text), false, "never implies a new opening");
    }
  }
});

test("undo restores the exact pin, including its original date and position", () => {
  const a = { key: "public:1", id: 1, name: "A", pinnedAt: iso(10) };
  const b = { key: "public:2", id: 2, name: "B", pinnedAt: iso(20) };
  const c = { key: "public:3", id: 3, name: "C", pinnedAt: iso(30) };
  const before = [a, b, c];
  const removed = toggleFreshPick(before, b, NOW);
  assert.deepEqual(restoreFreshPick(removed, before, "public:2"), before, "removal undone with original pinnedAt and order");

  const added = toggleFreshPick(before, { id: 9, name: "Z" }, NOW);
  assert.deepEqual(restoreFreshPick(added, before, "public:9"), before, "addition undone");

  // A later, unrelated change survives the undo.
  const later = toggleFreshPick(removed, { id: 7, name: "Later" }, NOW);
  assert.deepEqual(restoreFreshPick(later, before, "public:2").map((pick) => pick.key), ["public:7", "public:1", "public:2", "public:3"]);
});

test("toast auto-dismisses, can be held open, and offers undo and retry", async () => {
  const { readFile } = await import("node:fs/promises");
  const cms = await readFile(new URL("../src/app/cms.tsx", import.meta.url), "utf8");
  assert.match(cms, /window\.setTimeout\(\(\) => showToast\(null\), toastAction \? 8000 : 4000\)/);
  assert.match(cms, /if \(!activeToast \|\| isToastHeld\) return;/);
  assert.match(cms, /onMouseEnter=\{\(\) => setIsToastHeld\(true\)\}/);
  assert.match(cms, /label: lang === "sv" \? "Ångra" : "Undo"/);
  assert.match(cms, /label: lang === "sv" \? "Försök igen" : "Try again"/);
  assert.match(cms, /aria-label=\{lang === "sv" \? "Stäng meddelandet" : "Dismiss message"\}/);
});

test("place picker is a wired combobox with a visible Enter target", async () => {
  const { readFile } = await import("node:fs/promises");
  const picker = await readFile(new URL("../src/components/SearchablePlaceSelect.tsx", import.meta.url), "utf8");
  assert.match(picker, /useId\(\)/, "unique ids, so several pickers can share a page");
  assert.match(picker, /aria-controls=\{listId\}/);
  assert.match(picker, /aria-activedescendant=\{/);
  assert.match(picker, /id=\{optionId\(index\)\}/);
  assert.match(picker, /<label htmlFor=\{inputId\}>/);
  assert.match(picker, /if \(isOpen && highlightedIndex < 0 && filteredPlaces\.length > 0\) setHighlightedIndex\(0\)/,
    "Enter never selects an unhighlighted row");
});

test("admin Fresh-picks controls meet target, focus and contrast minimums", async () => {
  const { readFile } = await import("node:fs/promises");
  const css = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
  const rule = (selector) => {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0, `missing rule ${selector}`);
    return css.slice(start, css.indexOf("}", start));
  };
  assert.match(rule(".fresh-pick-toggle"), /min-height: 44px/);
  assert.match(rule(".superpower-submit-btn"), /min-height: 44px/);
  assert.match(rule(".superpower-form-group input.searchable-place-input"), /min-height: 46px/);
  assert.match(rule(".fresh-picks-pins button::before"), /inset: -8px/, "28px visual + 8px each side = 44px hit area");
  assert.match(rule(".searchable-place-input-wrapper:focus-within"), /outline: 2px solid var\(--color-water\)/);
  assert.doesNotMatch(rule(".fresh-picks-empty"), /color-stone/, "Stone on Paper is only 4.10:1");
});

test("All matches in the list also shows all matches on the map", async () => {
  const { readFile } = await import("node:fs/promises");
  const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
  const map = await readFile(new URL("../src/components/FoodMap.tsx", import.meta.url), "utf8");
  // Both toggles (mobile list and desktop) go through the handler that also asks the map to fit.
  assert.equal((app.match(/onClick=\{\(\) => chooseListScope\("all"\)\}/g) ?? []).length, 2);
  assert.doesNotMatch(app, /onClick=\{\(\) => setListScope\("all"\)\}/);
  assert.match(app, /if \(scope === "all"\) setMapFitAllRequest\(Date\.now\(\)\)/);
  assert.match(app, /fitAllRequest=\{mapFitAllRequest\}/);
  // The map fits on request even with a place open (the auto-fit skips that case).
  const effect = map.slice(map.indexOf("if (!fitAllRequest"), map.indexOf("}, [fitAllRequest, mapReady]);"));
  assert.match(effect, /map\.fitBounds\(bounds/);
  assert.doesNotMatch(effect, /activePlaceIdRef/);
});
