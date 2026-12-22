-- Move two specialty coffee venues off hand-typed coordinates and onto their
-- OpenStreetMap venue points (same values as public/data/places.json and
-- drizzle/seed-candidates.sql since commit a2f51ff).
-- Each update only matches a row still at the old point, so a rerun changes nothing.
--
-- Run:   npx wrangler d1 execute motkarta-prod --remote --file scripts/sql/2026-12-22-fix-coffee-coordinates.sql
-- Check: npx wrangler d1 execute motkarta-prod --remote --command "SELECT id, name, latitude, longitude FROM establishments WHERE name IN ('Standout Coffee', 'Pascal Café & Bakery')"

-- Standout Coffee: was in the water off Gärdet (59.3478, 18.1189).
UPDATE establishments
SET latitude = 59.34095, longitude = 18.11659, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE name = 'Standout Coffee'
  AND ABS(latitude - 59.3478) < 0.0001 AND ABS(longitude - 18.1189) < 0.0001;

-- Pascal Café & Bakery: was a block off (59.3134, 18.0832).
UPDATE establishments
SET latitude = 59.31209, longitude = 18.07885, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE name = 'Pascal Café & Bakery'
  AND ABS(latitude - 59.3134) < 0.0001 AND ABS(longitude - 18.0832) < 0.0001;
