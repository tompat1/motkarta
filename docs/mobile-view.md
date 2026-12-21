# MOTKARTA Mobile View Architecture & Layout Guidelines

> Canonical reference for mobile viewport UX, controls layout, search responsiveness, and filter architecture across screen sizes (320px – 768px).

---

## 1. Overview & Screen Real Estate Philosophy

On mobile devices, vertical screen real estate is the most constrained resource. In MOTKARTA's map-first experience, the map canvas and exploration space must dominate the viewport, while critical discovery tools (search, AI Concierge, filters, device sync) remain reachable with one thumb.

### Key Breakpoints
- **Mobile compact:** 320px – 380px (iPhone SE, small Androids)
- **Mobile standard:** 381px – 430px (iPhone 12/13/14/15/16, Pixel, Samsung Galaxy S series)
- **Mobile wide / Phablet:** 431px – 768px (iPhone Plus/Max, mini tablets)
- **Desktop breakpoint:** > 768px

---

## 2. Top Controls & Filter Carousel Architecture

### Single-Row Consolidated Bar (`.mobile-controls-scroll`)
Prior to consolidation, the top mobile bar occupied ~160px of vertical space due to multi-row wrapping of action buttons and filter pills. It is now consolidated into a **single 48px sticky row**:

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│ [ FILTER (2) ]  [ 📱 SYNKA ]  │  (Alla ställen)  (★ Sparade)  (⚡ Senast)  (Kafé) │ ──> (scroll)
└──────────────────────────────────────────────────────────────────────────────────┘
```

#### Layout Hierarchy
1. **Action Group (`.mobile-filter-actions`)**:
   - `[ FILTER ]` (`.quick-filter-pill`): Opens the comprehensive bottom sheet filter modal. Displays a circular badge with active filter count when filters are applied.
   - `[ SYNKA ENHETER ]` (`.quick-filter-pill`): Opens zero-login QR code sync modal.
2. **Divider (`.mobile-controls-divider`)**:
   - Subtle vertical divider (1px, `var(--color-stone)`) separating modal triggers from quick filter toggles.
3. **Establishment Quick-Filter Pills (`.mobile-type-filters`)**:
   - Horizontally scrollable carousel of the 7 core establishment types:
     1. `All places` (`Alla ställen`)
     2. `Saved ★` (`Sparade ★`)
     3. `⚡ Fresh picks` (`⚡ Färska tips`): new and notable picks from curated guides plus admin fast-tracks (see `docs/ml/architecture.md`)
     4. `Restaurant` (`Restaurang`)
     5. `Bakery` (`Bageri`)
     6. `Café` (`Kafé`)
     7. `Specialty coffee` (`Specialkaffe`)
   - Highlights active selection with solid Ink fill and Paper text.

#### CSS Specifications
- Container: `.mobile-controls-scroll` with `overflow-x: auto`, `overflow-y: hidden`, `white-space: nowrap`, and `-webkit-overflow-scrolling: touch`.
- Scrollbars: Hidden via `scrollbar-width: none` and `::-webkit-scrollbar { display: none }`.
- Height: Fixed to 48px to guarantee predictable map and list viewport heights.

---

## 3. Comprehensive Mobile Filter Bottom Sheet (`MobileFilterBottomSheet.tsx`)

While the quick carousel provides rapid access to primary establishment filters, the full filter sheet accommodates deep discovery:

### Sheet Structure
- **Handle & Header**: Drag handle indicator, title (`Filter`), active count readout, and dismiss button (`✕`).
- **Section 1: Establishment Types (`.filter-sheet-type-grid`)**:
   - 2-column grid of all 7 establishment options with icons (Phosphor icons matching desktop) and selection checkmarks.
   - State is 100% bidirectional with the top carousel pills.
- **Section 2: Cuisines (`.filter-sheet-grid.cuisine-grid`)**:
   - Full catalog of curated cuisines with multi-select support.
- **Sticky Footer Action Bar (`.filter-sheet-actions`)**:
   - `Clear all` (`Rensa alla`) secondary button.
   - `Show [N] places` (`Visa [N] ställen`) primary submit button.

---

## 4. Search Input Layout & Mobile Width Rules

### The CSS Grid Max-Content Pitfall
In CSS Grid, child tracks with implicit or `auto` widths default to `min-content` or `max-content`. When an input container (`.search-container-relative`) uses `display: grid;` without an explicit track definition:
- The `<input>` element has an intrinsic browser width (~191px from default `size="20"`).
- The `.unified-search-ai-btn` has fixed text and padding (~157px).
- Summing icons, gaps, and borders pushed the container to **408px**, overflowing standard 390px viewports (e.g. iPhone 12 Pro) by over 40px and clipping the right border and button.

### Mandatory CSS Sizing Rules for Search Elements
To prevent viewport overflow across all mobile screens:

```css
/* 1. Force the grid track to respect container boundaries */
.search-container-relative {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
  max-width: 100%;
  min-width: 0;
}

/* 2. Constrain the input wrapper to border-box within the track */
.countermap-concierge-panel .unified-search-input-wrapper {
  border: 2px solid var(--color-ink);
  min-height: 48px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 6px 8px 6px 12px;
  gap: 8px;
}

/* 3. Allow input flex item to shrink below intrinsic placeholder size */
.countermap-concierge-panel .unified-search-input-wrapper input {
  min-width: 0;
  width: 100%;
  flex: 1 1 0%;
  font-size: 16px; /* Prevents iOS Safari auto-zoom on focus */
}

/* 4. Compact button padding on mobile to preserve input typing room */
.countermap-concierge-panel .unified-search-ai-btn {
  padding-inline: 10px;
  font-size: 11px;
  letter-spacing: 0.02em;
  flex-shrink: 0;
}

/* 5. Ultra-compact screens (<= 380px, e.g. iPhone SE) */
@media (max-width: 380px) {
  .countermap-concierge-panel .unified-search-ai-btn {
    flex: 0 0 44px;
    width: 44px;
    padding: 0;
    justify-content: center;
  }
  .countermap-concierge-panel .unified-search-ai-btn span {
    display: none; /* Icon-only Sparkle button */
  }
}
```

---

## 5. Viewport Verification & Testing

Every change touching mobile viewports must be verified against the following test suites:

1. **E2E Mobile Full Flows**:
   ```bash
   npx playwright test tests_e2e/mobile-full-flows.spec.ts --project=mobile-chrome --project=mobile-safari
   ```
   Validates search input typing, clearing, bottom sheet toggle, quick filters, and QR sync modal.

2. **E2E Mobile Controls & Sheet**:
   ```bash
   npx playwright test tests_e2e/mobile-controls.spec.ts
   ```
   Validates result counter bar, `[ VISA ]` sheet, `[ SORTERA ]` sheet, and map/list view toggle.

3. **Combined Test Gate**:
   ```bash
   npm run test:gate
   ```
   Ensures typechecking, unit tests, Python models, and all desktop/mobile Playwright projects pass with zero regressions.

---

## 5b. Bottom Toolbar & Floating Controls (`MobileAppToolbar.tsx`)

- **Map tab is the map/list switch.** On a clear map (no place preview or detail open) it shows `ListBullets` + "Lista" and opens the list; in the list it shows `MapTrifold` + "Kartan" and returns to the map. With a preview open, the first tap only clears it. The tab carries `data-shows="list" | "map"`. There is no floating "Visa lista" pill.
- **Count bar:** the collapsed sheet shows only the result count ("40 ställen") plus a caret; tap or swipe up opens the list. It stays visible on the map (including after a Map tap), since it is the only list entry on Pärlor and Sparade.
- **Icons:** one monoline weight (Phosphor regular, 1.5px at 24px) in every state, no fill swap. Active = Water + a 2px square bar on top; inactive = Charcoal. Pärlor uses the custom `GemIcon` (Phosphor geometry; Phosphor's `Diamond` reads as a road sign and `Sparkle` is the concierge mark).
- **One concierge control on mobile:** the ✦ button in the search bar. The floating "Fråga oss" bubble is hidden below 769px; the contact form opens from ☰ → "Prata med oss" and drops its concierge tab there. Desktop keeps the bubble.

## 6. Mobile Map Basemap & Place Selection Behavior

### CARTO Voyager Raster Tiles
- The map uses CARTO's Voyager basemap:
  `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=<CARTO_API_KEY>`
- Subdomains `abcd`, maxZoom 20.
- Automatic graceful fallback to Humanitarian OpenStreetMap (`https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png`) on tile load errors.

### Interactive Place Centering & Highlighting
- When a user selects any place from the search results or ranked list:
  1. The map unclusters the venue using `clusterGroup.zoomToShowLayer`.
  2. The map flies smoothly to the venue coordinates (`map.flyTo([lat, lng], Math.max(zoom, 15), { duration: 0.6 })`).
  3. The active pin switches to red with a 2-second glowing CSS aura pulse (`motkarta-active-pin-pulse`) and `zIndexOffset: 1000`.
  4. The Leaflet popup automatically opens upon animation completion (`moveend`).

---

## 7. Selection Scopes (`VISA URVAL`) & Sort Controls (`SORTERA ORDNING`)

In the mobile experience, the bottom result counter bar contains triggers for `[ VISA ]` (scope filter sheet) and `[ SORTERA ]` (sort order sheet), managed by `MobileRankControlSheet.tsx`.

### Live Selection Scopes (`VISA URVAL`)
These modes are **100% live** and directly backed by deterministic scoring formulas in `src/app/place-ranking.ts` and `lib/scoring.ts`:

| Mode Label (SV) | Mode Label (EN) | Live Catalog Count | Data Filtering & Ranking Rule |
| :--- | :--- | :--- | :--- |
| **Alla rekommendationer** | `All recommendations` | **3,198 ställen** | Baseline catalog. Ranks venues by Motkarta composite score (quality, discovery, Bayesian rating, local independence). |
| **Dolda pärlor** | `Hidden gems` | **867 ställen** | Strict filter: `place.hiddenGem?.eligible === true`. Requires passing the **double-lock gate**: high discovery/residual ratio, low mainstream exposure, and at least 2 independent citations. |
| **Populära nu** | `Popular now` | **800 ställen** | Top quartile (**top 25%**) highest popularity and active engagement percentile based on recency-weighted activity (`topShareByModeScore`). |
| **Expertvalda** | `Expert selected` | **2,441 ställen** | Filter: `expertEvidence(place) > 0`. Venues vetted and cited in curated independent specialist guides (White Guide, Star Wine List, Tasstipset, etc.). Scored by authority + quality. |
| **Mest verifierade** | `Most verified` | **878 ställen** | Filter: `place.evidence?.confidence === "High"`. Venues with audited, complete data (verified opening hours, street address, web/contact info, and cross-referenced records). |

> **Data Integrity Invariant:** Modes without sufficient backing public data (`"Local favourites"`, `"Quality first"`, `"Recently opened"`) are explicitly excluded from `visibleModes` in `src/app/place-ranking.ts`. No placeholder or speculative modes are exposed in the interface.

### Sort Order (`SORTERA ORDNING`)
The sort order controls ordering without changing the active filter scope:
1. **Motkarta score (`Motkarta-poäng`)**: Ranks by the mode-specific score formula and tiebreakers.
2. **Distance (`Avstånd`)**: Orders by geographical distance from the user's location (or central Stockholm).
3. **Alphabetical (`Bokstavsordning`)**: Lexicographical order by place name (`a.name.localeCompare(b.name)`).
4. **Surprise me (`Överraska mig`)**: Deterministic pseudo-random shuffle seeded by random seed (`onShuffle`), ensuring deterministic reproducibility during session sharing.


