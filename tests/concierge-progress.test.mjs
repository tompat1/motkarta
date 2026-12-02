import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { getConciergeProgressSteps } from "../src/app/concierge-progress.ts";

test("getConciergeProgressSteps returns localized RAG status phases in EN and SV", () => {
  const enSteps = getConciergeProgressSteps("en", "Best ramen in Södermalm");
  assert.equal(enSteps.length, 6);
  assert.equal(enSteps[0].label, "Resolving query...");
  assert.match(enSteps[3].label, /Pulling the answer together/i);
  assert.match(enSteps[4].label, /Composing your answer/i);
  assert.match(enSteps[5].label, /Wrapping up/i);

  const svSteps = getConciergeProgressSteps("sv", "Bästa ramen på Södermalm");
  assert.equal(svSteps.length, 6);
  assert.equal(svSteps[0].label, "Tolkar din fråga...");
  assert.match(svSteps[4].label, /Skriver ditt svar/i);

  const nearbyEn = getConciergeProgressSteps("en", "coffee near me");
  assert.match(nearbyEn[1].label, /nearby/i);

  const freshSv = getConciergeProgressSteps("sv", "nyöppnad bar på Södermalm");
  assert.match(freshSv[2].label, /nya öppningar/i);
});

test("ConciergeProgressIndicator component renders live step toggle, shimmer text, and stop button", () => {
  const src = readFileSync(new URL("../src/components/ConciergeProgressIndicator.tsx", import.meta.url), "utf8");
  assert.match(src, /data-testid="concierge-progress-indicator"/);
  assert.match(src, /role="status"/);
  assert.match(src, /concierge-progress-steps-toggle/);
  assert.match(src, /concierge-progress-shimmer-text/);
  assert.match(src, /concierge-progress-stop-btn/);
  assert.match(src, /concierge-progress-step-list/);
});

test("App.tsx and SiteUtilities.tsx wire live Concierge progress indicators", () => {
  const appSrc = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(appSrc, /useConciergeProgressStep/);
  assert.match(appSrc, /<ConciergeProgressIndicator/);
  assert.match(appSrc, /conciergeProgress\.currentStep\.shortLabel/);

  const utilsSrc = readFileSync(new URL("../src/components/SiteUtilities.tsx", import.meta.url), "utf8");
  assert.match(utilsSrc, /contact-concierge-live-status/);
  assert.match(utilsSrc, /concierge-progress-shimmer-text/);
});

test("styles.css defines Concierge shimmer sweep, orb pulse, and reduced-motion fallback", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css, /@keyframes conciergeShimmerSweep/);
  assert.match(css, /\.concierge-progress-shimmer-text/);
  assert.match(css, /\.concierge-progress-orb/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});
