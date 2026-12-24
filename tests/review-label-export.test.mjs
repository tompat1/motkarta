import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";

import {
  onRequestGet as getReviewLabels,
  onRequestPost as postReviewLabels,
} from "../functions/api/admin/review-labels.ts";
import { recordReviewLabelCheckpoint } from "../lib/admin-label-exports.ts";
import { buildReviewLabelExport } from "../lib/review-labels.ts";

const execFileAsync = promisify(execFile);
const adminToken = "review-secret";

test("review label export converts latest admin events into labels and duplicate resolutions", async () => {
  const source = join(tmpdir(), `motkarta-review-events-${process.pid}.json`);
  const target = join(tmpdir(), `motkarta-review-labels-${process.pid}.json`);

  await writeFile(
    source,
    JSON.stringify({
      results: [
        {
          event_id: 3,
          establishment_id: 10,
          name: "Quiet Counter",
          candidate_source_type: "municipal_unmatched",
          candidate_source_id: "source-10",
          duplicate_resolution: null,
          merged_into_establishment_id: null,
          lifecycle_state: "verified",
          validation_label: "known_hidden_gem",
          validation_notes: "Two independent signals and field check.",
          action: "promote",
          target_establishment_id: null,
          reviewed_at: "2026-08-21T10:00:00Z",
        },
        {
          event_id: 4,
          establishment_id: 11,
          name: "Duplicate Counter",
          candidate_source_type: "google_metadata",
          candidate_source_id: "google-11",
          duplicate_resolution: "merged",
          merged_into_establishment_id: 10,
          lifecycle_state: "candidate",
          validation_label: null,
          validation_notes: "Merged into canonical row.",
          action: "merge_duplicate",
          target_establishment_id: 10,
          reviewed_at: "2026-08-21T10:03:00Z",
        },
      ],
    }),
    "utf8",
  );

  await execFileAsync("node", ["scripts/export_review_labels.mjs", source, target]);
  const payload = JSON.parse(await readFile(target, "utf8"));

  assert.equal(payload.labels.length, 1);
  assert.equal(payload.labels[0].label, "known_hidden_gem");
  assert.equal(payload.labels[0].sourceType, "municipal_unmatched");
  assert.equal(payload.duplicateResolutions.length, 1);
  assert.equal(payload.duplicateResolutions[0].duplicateResolution, "merged");
  assert.equal(payload.duplicateResolutions[0].targetEstablishmentId, 10);
});

test("review label builder keeps the latest event per establishment", () => {
  const payload = buildReviewLabelExport(
    [
      {
        event_id: 1,
        establishment_id: 10,
        name: "Quiet Counter",
        validation_label: "not_enough_evidence",
        reviewed_at: "2026-08-21T09:00:00Z",
      },
      {
        event_id: 2,
        establishment_id: 10,
        name: "Quiet Counter",
        validation_label: "known_hidden_gem",
        reviewed_at: "2026-08-21T10:00:00Z",
      },
    ],
    { updatedAt: "2026-08-21T11:00:00Z" },
  );

  assert.equal(payload.updatedAt, "2026-08-21T11:00:00Z");
  assert.equal(payload.labels.length, 1);
  assert.equal(payload.labels[0].label, "known_hidden_gem");
});

test("website, district and duplicate events never replace an earlier human label", () => {
  const promote = { event_id: 1, establishment_id: 10, name: "Quiet Counter", action: "promote", validation_label: "known_hidden_gem", reviewed_at: "2026-08-21T09:00:00Z" };
  const payload = buildReviewLabelExport([
    promote,
    { event_id: 2, establishment_id: 10, action: "update_website", validation_label: null, reviewed_at: "2026-08-22T09:00:00Z" },
    { event_id: 3, establishment_id: 10, action: "update_district", validation_label: null, reviewed_at: "2026-08-23T09:00:00Z" },
    { event_id: 4, establishment_id: 10, action: "keep_separate", validation_label: null, reviewed_at: "2026-08-24T09:00:00Z" },
    { event_id: 5, establishment_id: 10, action: "resolve_region", validation_label: "known_mainstream", reviewed_at: "2026-08-25T09:00:00Z" },
  ]);

  assert.equal(payload.version, "review-labels-v2");
  assert.deepEqual(payload.labels.map((label) => [label.id, label.label, label.reviewedAt]), [["place:10", "known_hidden_gem", promote.reviewed_at]]);
  assert.equal(payload.duplicateResolutions.length, 1);
  assert.equal(payload.duplicateResolutions[0].action, "keep_separate");
});

test("mark_commercial and update_place are label decisions; a cleared label removes the place", () => {
  const payload = buildReviewLabelExport([
    { event_id: 1, establishment_id: 20, action: "promote", validation_label: null, reviewed_at: "2026-08-21T09:00:00Z" },
    { event_id: 2, establishment_id: 20, action: "mark_commercial", validation_label: "closed_wrong_category", reviewed_at: "2026-08-22T09:00:00Z" },
    { event_id: 3, establishment_id: 30, action: "promote", validation_label: "known_hidden_gem", reviewed_at: "2026-08-21T09:00:00Z" },
    { event_id: 4, establishment_id: 30, action: "update_place", validation_label: null, reviewed_at: "2026-08-22T09:00:00Z" },
    { event_id: 5, establishment_id: 40, action: "create_place", validation_label: null, reviewed_at: "2026-08-22T09:00:00Z" },
  ]);

  assert.deepEqual(payload.labels.map((label) => [label.id, label.label]), [["place:20", "closed_wrong_category"]]);
  assert.equal(payload.duplicateResolutions.length, 0);
});

test("review labels endpoint is closed when no admin token is configured", async () => {
  const response = await getReviewLabels({
    request: new Request("https://motkarta.test/api/admin/review-labels"),
    env: {},
  });
  const payload = await response.json();

  assert.equal(response.status, 503);
  assert.match(payload.error, /not configured/i);
});

test("review labels endpoint does not export demo labels when D1 is missing", async () => {
  const response = await getReviewLabels({
    request: new Request("https://motkarta.test/api/admin/review-labels", {
      headers: { "x-motkarta-admin-token": adminToken },
    }),
    env: { MOTKARTA_ADMIN_TOKEN: adminToken },
  });
  const payload = await response.json();

  assert.equal(response.status, 503);
  assert.equal(payload.source, "unavailable");
  assert.deepEqual(payload.labels, []);
  assert.deepEqual(payload.duplicateResolutions, []);
});

test("review labels endpoint exports D1 admin review events", async () => {
  const db = fakeReviewLabelsD1([
    {
      event_id: 3,
      establishment_id: 10,
      name: "Quiet Counter",
      candidate_source_type: "municipal_unmatched",
      candidate_source_id: "source-10",
      duplicate_resolution: null,
      merged_into_establishment_id: null,
      lifecycle_state: "verified",
      validation_label: "known_hidden_gem",
      validation_notes: "Two independent signals and field check.",
      action: "promote",
      target_establishment_id: null,
      reviewed_at: "2026-08-21T10:00:00Z",
    },
    {
      event_id: 4,
      establishment_id: 11,
      name: "Duplicate Counter",
      candidate_source_type: "municipal_unmatched",
      candidate_source_id: "source-11",
      duplicate_resolution: "keep_separate",
      merged_into_establishment_id: null,
      lifecycle_state: "candidate",
      validation_label: null,
      validation_notes: "Different operator.",
      action: "keep_separate",
      target_establishment_id: null,
      reviewed_at: "2026-08-21T10:03:00Z",
    },
  ]);

  const response = await getReviewLabels({
    request: new Request("https://motkarta.test/api/admin/review-labels", {
      headers: { authorization: `Bearer ${adminToken}` },
    }),
    env: { DB: db, MOTKARTA_ADMIN_TOKEN: adminToken },
  });
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.source, "d1");
  assert.equal(payload.labels.length, 1);
  assert.equal(payload.labels[0].label, "known_hidden_gem");
  assert.equal(payload.duplicateResolutions.length, 1);
  assert.equal(payload.duplicateResolutions[0].duplicateResolution, "keep_separate");
  assert.match(db.queries[0], /FROM admin_review_events/);
});

test("recordReviewLabelCheckpoint writes export metadata from review events", async () => {
  const db = fakeReviewLabelsD1([
    {
      event_id: 3,
      establishment_id: 10,
      name: "Quiet Counter",
      candidate_source_type: "municipal_unmatched",
      candidate_source_id: "source-10",
      validation_label: "known_hidden_gem",
      validation_notes: "Two independent signals.",
      action: "promote",
      reviewed_at: "2026-08-21T10:00:00Z",
    },
  ]);

  const payload = await recordReviewLabelCheckpoint(db, { exportedBy: "auto_review" });

  assert.equal(payload?.labels.length, 1);
  assert.equal(db.exports.length, 1);
  assert.equal(db.exports[0].exportedBy, "auto_review");
  assert.equal(db.exports[0].labelCount, 1);
});

test("review labels POST records an export checkpoint", async () => {
  const db = fakeReviewLabelsD1([
    {
      event_id: 3,
      establishment_id: 10,
      name: "Quiet Counter",
      candidate_source_type: "municipal_unmatched",
      candidate_source_id: "source-10",
      validation_label: "known_hidden_gem",
      validation_notes: "Two independent signals.",
      action: "promote",
      reviewed_at: "2026-08-21T10:00:00Z",
    },
  ]);

  const response = await postReviewLabels({
    request: new Request("https://motkarta.test/api/admin/review-labels", {
      method: "POST",
      headers: { "x-motkarta-admin-token": adminToken },
    }),
    env: { DB: db, MOTKARTA_ADMIN_TOKEN: adminToken },
  });
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.exportRecorded, true);
  assert.equal(db.exports.length, 1);
  assert.equal(db.exports[0].eventCount, 1);
  assert.equal(db.exports[0].labelCount, 1);
  assert.equal(db.exports[0].duplicateResolutionCount, 0);
});

function fakeReviewLabelsD1(rows) {
  const db = {
    queries: [],
    exports: [],
    prepare(query) {
      this.queries.push(query);
      return {
        values: [],
        bind(...values) {
          this.values = values;
          return this;
        },
        async all() {
          return { results: rows };
        },
        async run() {
          if (query.includes("INSERT INTO admin_label_exports")) {
            const [exportedAt, eventCount, labelCount, duplicateResolutionCount, exportedBy] = this.values;
            db.exports.push({ exportedAt, eventCount, labelCount, duplicateResolutionCount, exportedBy });
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 0 } };
        },
      };
    },
  };
  return db;
}
