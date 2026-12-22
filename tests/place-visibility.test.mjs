import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { filterPublishedPlaces, samePlaceIdentity } from "../lib/place-visibility.ts";
import { passesMapPublicationGate } from "../lib/stockholm-boundary-gate.ts";
import { onRequestGet as getVisibility } from "../functions/api/place-visibility.ts";
import { onRequestPost as review, onRequestGet as candidates } from "../functions/api/admin/candidates.ts";
import { onRequestPost as ensureSchema } from "../functions/api/admin/schema.ts";
import { onRequestGet as getPlaces } from "../functions/api/places.ts";
import { processConciergeQuery } from "../functions/api/concierge.ts";
import { sanitizeAndAugmentPlaces } from "../src/app/place-sanitization.ts";

const catalog = JSON.parse(readFileSync(new URL("../public/data/places.json", import.meta.url))).places;
const arirang = catalog.find((place) => place.name === "Arirang");
const belgo = catalog.find((place) => place.name === "Belgobarens bakficka");
const token = "local-test-only";
const request = (path, body) => new Request(`https://motkarta.test${path}`, {
  method: body ? "POST" : "GET",
  headers: { "x-motkarta-admin-token": token, "content-type": "application/json" },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

async function database(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const dir = new URL("../drizzle/", import.meta.url);
  for (const filename of readdirSync(dir).filter((name) => /^\d.*\.sql$/.test(name)).sort()) {
    sqlite.exec(readFileSync(new URL(filename, dir), "utf8"));
  }
  const DB = { prepare(query) {
    const statement = sqlite.prepare(query);
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async all() { return { results: statement.all(...values) }; },
      async run() { return { success: true, meta: { changes: Number(statement.run(...values).changes) } }; },
    };
  } };
  const env = { DB, MOTKARTA_ADMIN_TOKEN: token };
  assert.equal((await ensureSchema({ request: request("/api/admin/schema", {}), env })).status, 200);
  sqlite.prepare(`INSERT INTO establishments
    (id, name, type, district, description, latitude, longitude, osm_type, osm_id, created_at, updated_at)
    VALUES (?, ?, 'Restaurant', 'Kungsholmen', '', ?, ?, 'node', '3845015364', '2026-09-16', '2026-09-16')`)
    .run(42, belgo.name, belgo.latitude, belgo.longitude);
  return { env, sqlite };
}

test("static Arirang closure is respected before map/list/search scoring", () => {
  assert.ok(arirang && belgo);
  assert.deepEqual(sanitizeAndAugmentPlaces([arirang, belgo]).map((p) => p.name), [belgo.name]);
});

test("publication identity handles namespaces, branches, aliases and legacy imports", () => {
  const d1 = { ...belgo, id: 42, idNamespace: "d1" };
  assert.equal(samePlaceIdentity(belgo, d1), true);
  assert.equal(samePlaceIdentity(belgo, { ...d1, osmIdentity: "node:999" }), false);
  assert.equal(samePlaceIdentity(belgo, { ...d1, osmIdentity: "node:999", osmAliases: [belgo.osmIdentity] }), true);
  assert.equal(samePlaceIdentity(belgo, { ...d1, osmIdentity: undefined }), true);
  assert.equal(samePlaceIdentity(belgo, { ...d1, osmIdentity: undefined, latitude: 59.4 }), false);
  assert.equal(samePlaceIdentity(belgo, { id: belgo.id, idNamespace: "d1", name: "Different venue" }), false);
  const canonical = { ...belgo, id: 1 };
  assert.deepEqual(filterPublishedPlaces([canonical, { ...belgo, id: 2, duplicateResolution: "merged" }]), [canonical]);
  assert.deepEqual(filterPublishedPlaces([canonical, { ...belgo, id: 3, lifecycleState: "candidate" }]), [canonical]);
});

test("pending_confirmation queue surfaces unconfirmed candidates and places missing coordinates with user submissions first", async (t) => {
  const { env, sqlite } = await database(t);
  sqlite.prepare(`INSERT INTO establishments
    (id, name, type, district, description, latitude, longitude, lifecycle_state, candidate_source_type, created_at, updated_at, address)
    VALUES
    (101, 'New User Tip', 'Café', 'Södermalm', '', NULL, NULL, 'candidate', 'user_submission', '2026-11-20', '2026-11-20', NULL),
    (102, 'Imported Candidate', 'Restaurant', 'Vasastan', '', 59.34, 18.05, 'candidate', 'osm_baseline', '2026-11-21', '2026-11-21', 'Odengatan 9'),
    (103, 'Missing Coords Baseline', 'Bakery', 'Östermalm', '', NULL, NULL, 'baseline', 'osm_baseline', '2026-11-19', '2026-11-19', NULL),
    (104, 'Closed Candidate', 'Restaurant', 'Solna', '', NULL, NULL, 'candidate', 'user_submission', '2026-11-22', '2026-11-22', NULL)`)
    .run();
  sqlite.prepare(`UPDATE establishments SET validation_label = 'closed_wrong_category' WHERE id = 104`).run();

  const res = await candidates({ request: request("/api/admin/candidates?state=pending_confirmation"), env });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.candidates.map((p) => p.name), ["New User Tip", "Imported Candidate", "Missing Coords Baseline"]);
});

test("imported candidates without data wait in queue_needs_data and strong candidates lead the pending queue", async (t) => {
  const { env, sqlite } = await database(t);
  sqlite.prepare(`INSERT INTO establishments
    (id, name, type, district, description, latitude, longitude, address, website, opening_hours, lifecycle_state, candidate_source_type, created_at, updated_at)
    VALUES
    (301, 'Tip Without Data', 'Café', 'Södermalm', '', NULL, NULL, NULL, NULL, NULL, 'candidate', 'user_submission', '2026-11-01', '2026-11-01'),
    (302, 'Address Only', 'Restaurant', 'Vasastan', '', 59.34, 18.05, 'Odengatan 1', NULL, NULL, 'candidate', 'municipal_unmatched', '2026-11-25', '2026-11-25'),
    (303, 'Strong Candidate', 'Restaurant', 'Vasastan', '', 59.34, 18.05, 'Odengatan 2', 'https://strong.example', NULL, 'candidate', 'google_metadata', '2026-11-02', '2026-11-02'),
    (304, 'Hours Only', 'Bar', 'Vasastan', '', 59.34, 18.05, NULL, 'https://hours.example', 'Mo-Su 16:00-01:00', 'candidate', 'osm_unmatched', '2026-11-03', '2026-11-03'),
    (305, 'No Position', 'Restaurant', 'Kungsholmen', '', NULL, NULL, 'Fleminggatan 1', 'https://nopos.example', NULL, 'candidate', 'osm_unmatched', '2026-11-04', '2026-11-04'),
    (306, 'Nothing Known', 'Restaurant', 'Kungsholmen', '', 59.33, 18.03, '  ', NULL, NULL, 'candidate', 'osm_unmatched', '2026-11-05', '2026-11-05')`)
    .run();

  const pending = await (await candidates({ request: request("/api/admin/candidates?state=pending_confirmation"), env })).json();
  assert.deepEqual(pending.candidates.map((p) => p.name), ["Tip Without Data", "Strong Candidate", "Hours Only", "Address Only"]);

  const waiting = await (await candidates({ request: request("/api/admin/candidates?state=queue_needs_data"), env })).json();
  assert.deepEqual(waiting.candidates.map((p) => p.name).sort(), ["No Position", "Nothing Known"]);

  const searched = await (await candidates({ request: request("/api/admin/candidates?state=queue_needs_data&q=Nothing"), env })).json();
  assert.deepEqual(searched.candidates.map((p) => p.name), ["Nothing Known"]);
});

test("featured queue automatically includes venues with 2+ verified source badges", async (t) => {
  const { env, sqlite } = await database(t);
  sqlite.prepare(`INSERT INTO establishments
    (id, name, type, district, description, latitude, longitude, lifecycle_state, created_at, updated_at)
    VALUES
    (201, 'Two Badge Bistro', 'Restaurant', 'Södermalm', '', 59.31, 18.07, 'baseline', '2026-11-20', '2026-11-20'),
    (202, 'One Badge Cafe', 'Café', 'Vasastan', '', 59.34, 18.05, 'baseline', '2026-11-20', '2026-11-20'),
    (203, 'Manual Featured Spot', 'Restaurant', 'Östermalm', '', 59.33, 18.08, 'featured', '2026-11-20', '2026-11-20')`)
    .run();
  sqlite.prepare(`INSERT INTO establishment_tags (establishment_id, tag) VALUES
    (201, 'White Guide'),
    (201, 'Visit Stockholm'),
    (202, 'White Guide')`).run();

  const res = await candidates({ request: request("/api/admin/candidates?state=featured"), env });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.candidates.map((p) => p.name), ["Manual Featured Spot", "Two Badge Bistro"]);
});

test("duplicatesOnly=1 scans all active candidates before applying limit and excludes closed rows", async (t) => {
  const { env, sqlite } = await database(t);
  // belgo (id=42) is already in Kungsholmen as baseline.
  sqlite.prepare(`INSERT INTO establishments
    (id, name, type, district, description, latitude, longitude, lifecycle_state, created_at, updated_at)
    VALUES
    (301, 'AAA Non Duplicate', 'Café', 'Södermalm', '', 59.31, 18.07, 'candidate', '2026-11-22', '2026-11-22'),
    (302, ?, 'Restaurant', 'Kungsholmen', '', ?, ?, 'candidate', '2026-11-20', '2026-11-20'),
    (303, ?, 'Restaurant', 'Kungsholmen', '', ?, ?, 'candidate', '2026-11-21', '2026-11-21'),
    (304, 'Burger King', 'Restaurant', 'Norrmalm', '', 59.33, 18.06, 'candidate', '2026-11-22', '2026-11-22'),
    (305, 'Burger King', 'Restaurant', 'Norrmalm', '', 59.33, 18.06, 'baseline', '2026-11-20', '2026-11-20')`)
    .run(belgo.name, belgo.latitude, belgo.longitude, belgo.name, belgo.latitude, belgo.longitude);
  sqlite.prepare(`UPDATE establishments SET validation_label = 'closed_wrong_category' WHERE id = 303`).run();

  const res = await candidates({ request: request("/api/admin/candidates?state=candidate&duplicatesOnly=1&limit=10"), env });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.candidates.map((p) => p.id), [302]);
  assert.equal(body.candidates[0].possibleDuplicateCount, 1);
});

test("authenticated removal and restoration propagate through SQLite, static catalog, places API and concierge", async (t) => {
  const { env, sqlite } = await database(t);
  const serveEnv = { ...env, ASSETS: { fetch: async () => Response.json({ places: [arirang, belgo] }) } };
  const closure = { id: 42, state: "candidate", validationLabel: "closed_wrong_category", validationNotes: "Admin reviewed closure." };

  const unauthorized = await review({ request: new Request("https://motkarta.test/api/admin/candidates", { method: "POST", body: JSON.stringify(closure) }), env });
  assert.equal(unauthorized.status, 401);
  assert.equal((await review({ request: request("/api/admin/candidates", closure), env })).status, 200);
  const visibility = await getVisibility({ env });
  assert.equal(visibility.headers.get("cache-control"), "no-store");
  const { blocked } = await visibility.json();
  assert.equal(blocked[0].id, 42);
  assert.equal(blocked[0].osmIdentity, belgo.osmIdentity);
  assert.deepEqual(filterPublishedPlaces([arirang, belgo], blocked), []);

  const removed = await candidates({ request: request("/api/admin/candidates?state=removed&q=Belgobarens"), env });
  assert.deepEqual((await removed.json()).candidates.map((p) => p.id), [42]);
  const unmatched = await candidates({ request: request("/api/admin/candidates?state=removed&q=Unknown"), env });
  assert.deepEqual((await unmatched.json()).candidates, []);
  const publicResult = await getPlaces({ request: request("/api/places"), env: serveEnv });
  assert.deepEqual((await publicResult.json()).places, []);
  const concierge = await processConciergeQuery(belgo.name, serveEnv, {}, false, "https://motkarta.test");
  assert.deepEqual((await concierge.json()).cards, []);

  assert.equal((await review({ request: request("/api/admin/candidates", { id: 42, state: "baseline", validationLabel: null, validationNotes: "Rechecked." }), env })).status, 200);
  assert.deepEqual((await (await getVisibility({ env })).json()).blocked, []);
  const restored = await getPlaces({ request: request("/api/places"), env: serveEnv });
  assert.deepEqual((await restored.json()).places.map((p) => p.name), [belgo.name]);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM admin_review_events").get().count, 2);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM establishments").get().count, 1);
  assert.equal((await review({ request: request("/api/admin/candidates", { ...closure, id: 999 }), env })).status, 404);
});

test("mark_commercial permanently flags chain_status='chain', hides from map/list/concierge/queues, and can be restored", async (t) => {
  const { env, sqlite } = await database(t);
  const serveEnv = { ...env, ASSETS: { fetch: async () => Response.json({ places: [arirang, belgo] }) } };

  // Flag venue #42 as commercial
  const flagRes = await review({
    request: request("/api/admin/candidates", { action: "mark_commercial", id: 42 }),
    env,
  });
  assert.equal(flagRes.status, 200);
  const flagBody = await flagRes.json();
  assert.equal(flagBody.chainStatus, "chain");
  assert.equal(flagBody.validationLabel, "closed_wrong_category");

  // Blocked in /api/place-visibility, /api/places, sanitizeAndAugmentPlaces, and concierge
  const { blocked } = await (await getVisibility({ env })).json();
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].id, 42);
  assert.deepEqual(sanitizeAndAugmentPlaces([{ ...belgo, chainStatus: "chain" }]), []);
  const publicPlaces = await (await getPlaces({ request: request("/api/places"), env: serveEnv })).json();
  assert.deepEqual(publicPlaces.places, []);
  const concierge = await processConciergeQuery(belgo.name, serveEnv, {}, false, "https://motkarta.test");
  assert.deepEqual((await concierge.json()).cards, []);

  // Excluded from candidate, pending_confirmation, needs_input, & duplicatesOnly; visible in removed with chainStatus='chain'
  const candidateQueue = await (await candidates({ request: request("/api/admin/candidates?state=candidate"), env })).json();
  assert.deepEqual(candidateQueue.candidates, []);
  const pending = await (await candidates({ request: request("/api/admin/candidates?state=pending_confirmation"), env })).json();
  assert.deepEqual(pending.candidates, []);
  const needsInput = await (await candidates({ request: request("/api/admin/candidates?state=needs_input"), env })).json();
  assert.deepEqual(needsInput.candidates, []);
  const removed = await (await candidates({ request: request("/api/admin/candidates?state=removed"), env })).json();
  assert.equal(removed.candidates.length, 1);
  assert.equal(removed.candidates[0].id, 42);
  assert.equal(removed.candidates[0].chainStatus, "chain");

  // Restoring clears chain_status and brings venue back to /api/places
  const restoreRes = await review({
    request: request("/api/admin/candidates", { id: 42, state: "baseline", validationLabel: null, validationNotes: "Independent after all" }),
    env,
  });
  assert.equal(restoreRes.status, 200);
  assert.equal(sqlite.prepare("SELECT chain_status FROM establishments WHERE id = 42").get().chain_status, "unknown");
  const restoredPlaces = await (await getPlaces({ request: request("/api/places"), env: serveEnv })).json();
  assert.deepEqual(restoredPlaces.places.map((p) => p.name), [belgo.name]);
});

test("publication read failures do not resurrect static venues", async () => {
  const env = { DB: { prepare() { return { async all() { throw new Error("D1 unavailable"); } }; } }, ASSETS: { fetch: async () => Response.json({ places: [belgo] }) } };
  assert.equal((await getVisibility({ env })).status, 503);
  assert.equal((await getVisibility({ env: {} })).status, 503);
  const response = await getPlaces({ request: request("/api/places"), env });
  assert.equal(response.status, 503);
  assert.deepEqual((await response.json()).places, []);
  const concierge = await processConciergeQuery(belgo.name, env, {}, false, "https://motkarta.test");
  assert.equal(concierge.status, 503);
});

test("boundary and outer-ring corroboration gate blocks uncurated exurban outliers while keeping curated metro gems", () => {
  const energikallan = {
    id: 2317499849,
    name: "Energikällan",
    latitude: 59.2369,
    longitude: 18.1922,
    area: "Söderort",
    address: "Söderort, Stockholm",
    cuisine: "",
    sourceFacts: [],
    tags: [],
  };
  const akersberga = {
    id: 990001,
    name: "Glassverkstan",
    latitude: 59.479,
    longitude: 18.299,
    area: "Åkersberga",
    tags: ["Visit Stockholm"],
  };
  const lidingoGem = {
    id: 990002,
    name: "450 Gradi",
    latitude: 59.3652,
    longitude: 18.1225,
    area: "Lidingö",
    tags: ["White Guide"],
  };
  assert.equal(passesMapPublicationGate(energikallan), false);
  assert.equal(passesMapPublicationGate(akersberga), false);
  assert.equal(passesMapPublicationGate(lidingoGem), true);
  assert.deepEqual(
    filterPublishedPlaces([belgo, energikallan, akersberga, lidingoGem]).map((p) => p.name),
    [belgo.name, lidingoGem.name],
  );
});
