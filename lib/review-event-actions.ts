/**
 * Actions an admin can record in `admin_review_events`. Keep in step with the
 * CHECK constraint in drizzle/0015_admin_review_event_actions.sql.
 *
 * Only human admin decisions belong here. Automated jobs (region resolution,
 * triage, enrichment, price batches) write no review events.
 */
export const ADMIN_REVIEW_EVENT_ACTIONS = [
  "promote",
  "merge_duplicate",
  "keep_separate",
  "create_place",
  "update_place",
  "delete_place",
  "mark_closed",
  "mark_commercial",
  "update_district",
  "update_website",
] as const;

export type AdminReviewEventAction = (typeof ADMIN_REVIEW_EVENT_ACTIONS)[number];

/**
 * Actions whose `validation_label` is the place's human label after the decision.
 * The latest of these per place is the exported label; a null label there means
 * the admin cleared it.
 */
export const LABEL_EVENT_ACTIONS: ReadonlySet<string> = new Set([
  "promote",
  "create_place",
  "update_place",
  "mark_closed",
  "mark_commercial",
]);

/** Duplicate decisions: exported separately, never as preference or quality labels. */
export const DUPLICATE_EVENT_ACTIONS: ReadonlySet<string> = new Set(["merge_duplicate", "keep_separate"]);

/** SQL CHECK body for the `action` column. */
export function reviewEventActionCheckSql(column = "action") {
  return `${column} IN (${ADMIN_REVIEW_EVENT_ACTIONS.map((action) => `'${action}'`).join(", ")})`;
}
