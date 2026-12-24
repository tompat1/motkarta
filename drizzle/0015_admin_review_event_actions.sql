-- Widen admin_review_events.action to every admin decision the API records.
-- The old CHECK allowed only promote/merge_duplicate/keep_separate, so
-- create_place, update_place, delete_place, mark_closed, mark_commercial,
-- update_district and update_website events failed and were dropped silently.
-- SQLite cannot alter a CHECK, so the table is rebuilt and every row is copied.
-- Keep the list in step with lib/review-event-actions.ts.
PRAGMA defer_foreign_keys = on;
--> statement-breakpoint
CREATE TABLE `admin_review_events_new` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `establishment_id` integer NOT NULL,
  `lifecycle_state` text NOT NULL
    CHECK (`lifecycle_state` IN ('baseline', 'candidate', 'verified', 'featured')),
  `validation_label` text
    CHECK (`validation_label` IS NULL OR `validation_label` IN ('known_mainstream', 'known_hidden_gem', 'not_enough_evidence', 'closed_wrong_category')),
  `validation_notes` text,
  `reviewed_at` text NOT NULL,
  `action` text DEFAULT 'promote' NOT NULL
    CHECK (`action` IN ('promote', 'merge_duplicate', 'keep_separate', 'create_place', 'update_place', 'delete_place', 'mark_closed', 'mark_commercial', 'update_district', 'update_website')),
  `target_establishment_id` integer,
  FOREIGN KEY (`establishment_id`) REFERENCES `establishments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `admin_review_events_new`
  (`id`, `establishment_id`, `lifecycle_state`, `validation_label`, `validation_notes`, `reviewed_at`, `action`, `target_establishment_id`)
SELECT `id`, `establishment_id`, `lifecycle_state`, `validation_label`, `validation_notes`, `reviewed_at`, `action`, `target_establishment_id`
FROM `admin_review_events`;
--> statement-breakpoint
DROP TABLE `admin_review_events`;
--> statement-breakpoint
ALTER TABLE `admin_review_events_new` RENAME TO `admin_review_events`;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `admin_review_events_establishment_idx` ON `admin_review_events` (`establishment_id`, `reviewed_at`);
