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
  assert.deepEqual(newest, ["public:3", "public:2", "public:4", "public:1"]);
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
