import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const appSource = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
const stylesSource = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
const lazyMediaSource = await readFile(new URL("../lib/lazy-media.ts", import.meta.url), "utf8");
const detailSheetSource = await readFile(new URL("../src/components/PlaceDetailSheet.tsx", import.meta.url), "utf8");
const mobilePlaceCardSource = await readFile(new URL("../src/components/MobilePlaceCardList.tsx", import.meta.url), "utf8");

test("App.tsx replaces recommendation paragraph with map card photo container", () => {
  // Recommendation paragraph with red line is removed from map card
  assert.ok(!appSource.includes('<p className="recommendation">'), "App.tsx should not contain <p className=\"recommendation\">");

  // Map card photo container is integrated
  assert.match(appSource, /className=\{`map-card-photo-container \$\{\!activeCardPhoto \? "map-card-photo-container-dummy" : ""\}`\}/);
  assert.match(appSource, /className=\{`map-card-hero-photo \$\{\!activeCardPhoto \? "map-card-hero-photo-dummy" : ""\}`\}/);
  assert.match(appSource, /src=\{activeCardPhoto\?\.url \?\? DUMMY_PLACE_IMAGE_URL\}/);

  // Map card photo is display-only on desktop; feedback/save controls live in the header
  assert.match(appSource, /className="map-card-action-controls"/);
  assert.match(appSource, /className="map-card-reaction-btn map-card-reaction-btn-up"/);
  assert.match(appSource, /className=\{`map-card-bookmark-btn \$\{savedPlaceIds\.includes\(active\.id\) \? "is-saved" : ""\}`\}/);
  assert.match(appSource, /setMapCardFeedbackType\("up"\)/);
  assert.ok(
    !appSource.includes("map-card-photo-container") || !appSource.match(/map-card-photo-container[\s\S]{0,200}onClick/),
    "photo container should not be wired as a click target",
  );
  assert.match(appSource, /window\.addEventListener\("motkarta:photo_added", handlePhotoAdded\)/);
  assert.match(appSource, /detail\?\.placeId === active\.id/);
});

test("App.tsx removes note paragraph from map card", () => {
  // Note paragraph is removed from the map card
  assert.ok(!appSource.includes('<p className="note">{active.note}</p>'), "App.tsx map card should not contain <p className=\"note\">{active.note}</p>");
});

test("map card exposes a user photo upload flow", async () => {
  const uploadSource = await readFile(new URL("../src/components/UserPhotoUploadModal.tsx", import.meta.url), "utf8");

  assert.match(appSource, /className="map-card-add-photo-btn"/);
  assert.match(appSource, /setIsUserPhotoUploadOpen\(true\)/);
  assert.match(appSource, /<UserPhotoUploadModal/);
  assert.match(uploadSource, /processImageFile/);
  assert.match(uploadSource, /await uploadUserPhoto\(placeId/);
  assert.match(uploadSource, /accept="image\/jpeg,image\/png,image\/webp"/);
});

test("PlaceDetailSheet filters out raw OpenStreetMap notes", () => {
  assert.match(detailSheetSource, /place\.note && !place\.note\.toLowerCase\(\)\.includes\("from openstreetmap"\)/);
});

test("lazy-media.ts exports DUMMY_PLACE_IMAGE_URL", () => {
  assert.match(lazyMediaSource, /export const DUMMY_PLACE_IMAGE_URL = "\/motkarta_drop_divided_black_red\.svg";/);
});

test("styles.css defines map card photo container and responsive styling", () => {
  assert.match(stylesSource, /\.map-card-photo-container\s*\{/);
  assert.match(stylesSource, /\.map-card-photo-container-dummy\s*\{/);
  assert.match(stylesSource, /\.map-card-hero-photo\s*\{[\s\S]*?object-fit:\s*contain;/);
  assert.match(stylesSource, /\.map-card-hero-photo-dummy\s*\{/);
  assert.match(stylesSource, /\.map-card-photo-credit\s*\{/);
  assert.match(stylesSource, /\.map-card-action-controls\s*\{/);
  assert.match(stylesSource, /\.map-card-reaction-btn\s*\{/);
  assert.match(stylesSource, /\.map-card-bookmark-btn\s*\{/);
});

test("mobile cards without photos show the Motkarta mark in white and red on the dark card", () => {
  assert.match(mobilePlaceCardSource, /src=\{DUMMY_PLACE_IMAGE_ON_DARK_URL\}[\s\S]*?className="mobile-photo-card-dummy-logo"/);
  const logoRule = stylesSource.match(/\.mobile-photo-card-dummy-logo\s*\{[^}]*\}/)?.[0] ?? "";
  assert.match(logoRule, /opacity:\s*0\.9;/);
  assert.doesNotMatch(logoRule, /filter:/); // a grayscale filter would drop the red slash of the brand mark
});

test("the slide-up card shows the Motkarta mark in full colour, not faded", () => {
  const dummyRule = stylesSource.match(/\.mobile-slide-up-thumb\.is-dummy\s*\{[^}]*\}/)?.[0] ?? "";
  assert.match(dummyRule, /background:\s*#ffffff;/);
  assert.doesNotMatch(dummyRule, /opacity:/);
});

const mediaDrawerSource = await readFile(new URL("../src/components/LazyPlaceMediaDrawer.tsx", import.meta.url), "utf8");

test("LazyPlaceMediaDrawer excludes main placeholder photo to prevent duplicate images in map card", () => {
  // App.tsx passes exclusion props to LazyPlaceMediaDrawer
  assert.match(appSource, /<LazyPlaceMediaDrawer[\s\S]*?excludePhotoId=\{activeCardPhoto\?\.id\}/);
  assert.match(appSource, /excludeFirstPhoto=\{false\}/);

  // LazyPlaceMediaDrawer accepts exclusion props and filters out main photo
  assert.match(mediaDrawerSource, /excludePhotoId\?: string \| null/);
  assert.match(mediaDrawerSource, /const displayPhotos = photos\s*\?\s*photos\.filter/);
  assert.match(mediaDrawerSource, /if \(excludePhotoId && img\.id === excludePhotoId\) return false;/);
  assert.match(mediaDrawerSource, /if \(excludeFirstPhoto && idx === 0\) return false;/);
});
