import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { ADMIN_REVIEW_EVENT_ACTIONS, reviewEventActionCheckSql } from "../lib/review-event-actions.ts";
import { onRequestPost as review } from "../functions/api/admin/candidates.ts";

const dir = new URL("../drizzle/", import.meta.url);
const migrations = readdirSync(dir).filter((name) => /^\d.*\.sql$/.test(name)).sort();
const widen = "0015_admin_review_event_actions.sql";
const token = "local-test-only";

function migrate(sqlite, files) {
  for (const filename of files) sqlite.exec(readFileSync(new URL(filename, dir), "utf8"));
}

function insertPlace(sqlite, id) {
  const columns = sqlite.prepare("PRAGMA table_info(establishments)").all();
  const required = columns.filter((c) => c.notnull && c.dflt_value === null && !c.pk);
  const names = ["id", ...required.map((c) => c.name)];
  const values = [id, ...required.map((c) => (/int|real|num/i.test(c.type) ? 0 : c.name === "lifecycle_state" ? "baseline" : `x${id}`))];
  sqlite.prepare(`INSERT INTO establishments (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(...values);
}

const insertEvent = (sqlite, id, action) =>
  sqlite.prepare(
    "INSERT INTO admin_review_events (establishment_id, lifecycle_state, validation_label, reviewed_at, action) VALUES (?, 'candidate', NULL, '2026-12-24T00:00:00Z', ?)",
  ).run(id, action);

test("migration 0015 keeps every review event and accepts all admin actions", () => {
  assert.ok(migrations.includes(widen));
  const sqlite = new DatabaseSync(":memory:");
  migrate(sqlite, migrations.filter((name) => name < widen));
  insertPlace(sqlite, 1);
  sqlite.prepare(
    "INSERT INTO admin_review_events (id, establishment_id, lifecycle_state, validation_label, validation_notes, reviewed_at, action, target_establishment_id) VALUES (7, 1, 'verified', 'known_hidden_gem', 'kept', '2026-08-21T10:00:00Z', 'merge_duplicate', 1)",
  ).run();
  assert.throws(() => insertEvent(sqlite, 1, "mark_commercial"), /CHECK constraint failed/);
  const before = sqlite.prepare("SELECT * FROM admin_review_events ORDER BY id").all();

  migrate(sqlite, migrations.filter((name) => name >= widen));

  assert.deepEqual(sqlite.prepare("SELECT * FROM admin_review_events ORDER BY id").all(), before);
  for (const action of ADMIN_REVIEW_EVENT_ACTIONS) insertEvent(sqlite, 1, action);
  assert.throws(() => insertEvent(sqlite, 1, "resolve_region"), /CHECK constraint failed/);
  const ids = sqlite.prepare("SELECT id FROM admin_review_events ORDER BY id").all().map((row) => row.id);
  assert.ok(ids.slice(1).every((id) => id > 7), "new ids continue after the copied rows");
  assert.ok(sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name = 'admin_review_events_establishment_idx'").get());
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'admin_review_events_new'").get().n, 0);
  // Deleting a place still removes its events.
  sqlite.prepare("DELETE FROM establishments WHERE id = 1").run();
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM admin_review_events").get().n, 0);
  sqlite.close();
});

test("the migration CHECK lists exactly the shared admin actions", () => {
  const sql = readFileSync(new URL(widen, dir), "utf8");
  const listed = sql.match(/`action` IN \(([^)]*)\)/)[1].match(/'([a-z_]+)'/g).map((v) => v.slice(1, -1));
  assert.deepEqual(listed, [...ADMIN_REVIEW_EVENT_ACTIONS]);
  assert.equal(reviewEventActionCheckSql(), `action IN (${listed.map((a) => `'${a}'`).join(", ")})`);
});

test("mark_commercial now records its review event", async () => {
  const sqlite = new DatabaseSync(":memory:");
  migrate(sqlite, migrations);
  insertPlace(sqlite, 5);
  const DB = { prepare(query) {
    const statement = sqlite.prepare(query);
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async all() { return { results: statement.all(...values) }; },
      async first() { return statement.get(...values) ?? null; },
      async run() { return { success: true, meta: { changes: Number(statement.run(...values).changes) } }; },
    };
  } };
  const response = await review({
    request: new Request("https://motkarta.test/api/admin/candidates", {
      method: "POST",
      headers: { "x-motkarta-admin-token": token, "content-type": "application/json" },
      body: JSON.stringify({ action: "mark_commercial", id: 5, validationNotes: "Chain" }),
    }),
    env: { DB, MOTKARTA_ADMIN_TOKEN: token },
  });
  assert.equal(response.status, 200);
  const events = sqlite.prepare("SELECT action, validation_label FROM admin_review_events WHERE establishment_id = 5").all();
  assert.deepEqual(events.map((e) => ({ ...e })), [{ action: "mark_commercial", validation_label: "closed_wrong_category" }]);
  sqlite.close();
});
