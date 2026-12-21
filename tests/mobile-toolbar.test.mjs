import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const toolbar = await read("src/components/MobileAppToolbar.tsx");
const app = await read("src/App.tsx");
const styles = await read("src/styles.css");
const utilities = await read("src/components/SiteUtilities.tsx");
const gemSource = await read("src/components/GemIcon.tsx");

test("map tab doubles as the map/list switch and the floating show-list pill is gone", () => {
  assert.match(toolbar, /mapShowsList \? <ListBullets size=\{24\} \/> : <MapTrifold size=\{24\} \/>/);
  assert.match(toolbar, /data-shows=/);
  assert.match(app, /const isMobileMapClear = mobileTab === "map" && mobileViewMode === "map" && selected === null && !isPlaceDetailOpen;/);
  assert.match(app, /tab === "map" && isMobileMapClear/);
  assert.match(app, /mapShowsList=\{isMobileMapClear\}/);
  assert.doesNotMatch(app, /mobile-restore-sheet-pill/);
  assert.doesNotMatch(styles, /mobile-restore-sheet-pill/);
});

test("collapsed bar keeps the count but not a second list button", () => {
  assert.doesNotMatch(app, /ställen \(Visa lista\)/);
  assert.doesNotMatch(app, /setIsMobileBottomSheetHidden\(true\)/, "map tab no longer hides the count bar");
});

test("toolbar icons share one monoline weight and on-palette states", () => {
  assert.doesNotMatch(toolbar, /weight=\{activeTab/, "no fill swap on the active tab");
  assert.doesNotMatch(toolbar, /\bDiamond\b/);
  assert.match(toolbar, /<GemIcon size=\{24\} \/>/);
  const gem = gemSource;
  assert.match(gem, /strokeWidth=\{16\}/, "Phosphor regular stroke on the 256 grid");
  const tab = styles.slice(styles.indexOf(".mobile-toolbar-tab {"), styles.indexOf("}", styles.indexOf(".mobile-toolbar-tab {")));
  assert.match(tab, /min-height: 44px/);
  assert.doesNotMatch(styles, /\.mobile-toolbar-tab\.is-active \{\s*color: #1a73e8/);
  assert.match(styles, /\.mobile-toolbar-tab:focus-visible/);
});

test("mobile keeps one concierge control; contact moves into the menu", () => {
  assert.match(utilities, /contactRequest/);
  assert.match(utilities, /contact-panel-tab-concierge/);
  assert.match(app, /mobile-menu-contact-btn/);
  assert.match(app, /setContactRequest\(\(count\) => count \+ 1\)/);
  assert.match(styles, /\.contact-toggle \{\s*display: none;\s*\}/, "bubble hidden in the mobile media block");
});
