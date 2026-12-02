#!/usr/bin/env bash
set -euo pipefail

if [[ ! -f dist/index.html ]]; then
  echo "dist/index.html is missing. Run npm run build first." >&2
  exit 69
fi

if [[ ! -s dist/_worker.js || ! -s dist/_routes.json ]]; then
  echo "Compiled Pages worker/routes are missing. Run npm run build first." >&2
  exit 69
fi

node -e "
const fs = require('node:fs');
const routes = JSON.parse(fs.readFileSync('dist/_routes.json', 'utf8'));
if (routes.version !== 1 || !Array.isArray(routes.include) || !routes.include.length || !Array.isArray(routes.exclude)) {
  console.error('Invalid Pages routing artifact.');
  process.exit(69);
}
"

if [[ ! -f dist/admin || ! -f dist/admin.html ]]; then
  echo "Admin SPA aliases are missing. Run npm run build first." >&2
  exit 69
fi

if ! find dist/assets -type f \( -name "*.js" -o -name "*.css" \) | grep -q .; then
  echo "Built JS/CSS assets are missing from dist/assets." >&2
  exit 69
fi

if [[ ! -f dist/data/places.json ]]; then
  echo "dist/data/places.json is missing. Run npm run mvp before npm run build." >&2
  exit 69
fi

node -e "
const fs = require('node:fs');
const payload = JSON.parse(fs.readFileSync('dist/data/places.json', 'utf8'));
const first = payload.places?.[0];
const allowedPayloadSources = new Set(['osm', 'osm_curated_open_sources', 'osm_curated_open_sources+enrichment', 'osm+enrichment']);

if (!allowedPayloadSources.has(payload.source) || !payload.places?.length || typeof first?.latitude !== 'number' || typeof first?.longitude !== 'number') {
  console.error('dist/data/places.json must contain OSM/open curated places with latitude/longitude.');
  process.exit(69);
}
const allowedSourceNames = new Set([
  'anders husa & kaitlin orr guide',
  'openstreetmap',
  'openstreetmap contributors',
  'specialty coffee sweden registry',
  'spotted by locals stockholm',
  'stockholms stad livsmedelskontroll',
  'tasstipset',
  'visit stockholm (officiella stadsguiden)',
  'white guide nordic',
  'burgerdudes',
  'guide michelin',
  'guide michelin nordic',
  'sveriges bästa',
  'dagens nyheter',
  'dagens nyheter (krogkommissionen)',
  'svenska dagbladet',
  'svenska dagbladet (svd krogguiden)',
  'allt om mat',
  'vagabond',
  'stora restaurangpriset',
  'european coffee trip',
  'thatsup',
  'thatsup stockholm',
  'stockholm city break',
]);
const forbiddenText = /Google Places|google_metadata|rating-only|review-only|demo fixture/i;
const forbiddenFields = [
  'ratingAverage',
  'reliableRatingCount',
  'reviewCount',
  'categoryMeanRating',
  'categoryPopularityRaw',
  'localPopularityPercentile',
  'priceLevel',
];
for (const place of payload.places) {
  if (forbiddenText.test(JSON.stringify(place))) {
    console.error('dist/data/places.json contains demo or commercial source text.');
    process.exit(69);
  }
  const normalizedSource = String(place.sourceName || 'openstreetmap').trim().toLowerCase();
  if (!allowedSourceNames.has(normalizedSource)) {
    console.error('dist/data/places.json contains an unsupported static source:', place.sourceName);
    process.exit(69);
  }
  for (const field of forbiddenFields) {
    if (Number(place[field] ?? 0) !== 0) {
      console.error('dist/data/places.json contains non-neutral value/rating fields.');
      process.exit(69);
    }
  }
  if (typeof place.latitude === 'number' && typeof place.longitude === 'number') {
    const r = 6371.0;
    const p1 = (59.3326 * Math.PI) / 180;
    const p2 = (place.latitude * Math.PI) / 180;
    const dp = ((place.latitude - 59.3326) * Math.PI) / 180;
    const dl = ((place.longitude - 18.0649) * Math.PI) / 180;
    const distKm = 2 * r * Math.asin(Math.sqrt(Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2));
    if (distKm > 17.5) {
      console.error('dist/data/places.json contains an exurban place beyond 17.5 km:', place.name, distKm.toFixed(1), 'km');
      process.exit(69);
    }
    if (/\b(?:åkersberga|akersberga|österskär|osterskar|älta|alta)\b/i.test((place.area || '') + ' ' + (place.address || ''))) {
      console.error('dist/data/places.json contains an excluded exurban locality:', place.name, place.address);
      process.exit(69);
    }
  }
}
"

node scripts/check-pages-worker.mjs
echo "Validated Pages artifact: compiled worker/routes, admin aliases, bundled assets and neutral OSM/open curated coordinate data are present."
