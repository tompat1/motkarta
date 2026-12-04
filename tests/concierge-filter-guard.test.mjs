import assert from "node:assert/strict";
import test from "node:test";
import {
  getActiveFilterLabels,
  hasActiveConciergeLimitingFilters,
  shouldPromptFilterReset,
} from "../src/app/concierge-filter-guard.ts";
import { allCuisines } from "../src/app/shared.ts";

const emptySnapshot = {
  kind: "All places",
  cuisine: allCuisines,
  selectedTags: [],
  seasonalFilterActive: false,
  selectedSourceLabel: null,
};

test("shouldPromptFilterReset stays false when no limiting filters are active", () => {
  assert.equal(hasActiveConciergeLimitingFilters(emptySnapshot), false);
  assert.equal(shouldPromptFilterReset("best Mexican tacos in Vasastan", emptySnapshot), false);
});

test("shouldPromptFilterReset does not prompt when Concierge query aligns with active cuisine filter", () => {
  const italian = { ...emptySnapshot, cuisine: "Italian" };
  assert.equal(shouldPromptFilterReset("bästa pastan i stan", italian), false);
  assert.equal(shouldPromptFilterReset("italian restaurant in Södermalm", italian), false);
});

test("shouldPromptFilterReset prompts when user asks about something else with cuisine, kind, tag, seasonal, or source filter active", () => {
  assert.equal(
    shouldPromptFilterReset("best Mexican tacos in Vasastan", { ...emptySnapshot, cuisine: "Italian" }),
    true,
  );
  assert.equal(
    shouldPromptFilterReset("best wine bars in Södermalm", { ...emptySnapshot, kind: "Specialty coffee" }),
    true,
  );
  assert.equal(
    shouldPromptFilterReset("specialty coffee in Södermalm", { ...emptySnapshot, kind: "Specialty coffee" }),
    false,
  );
  assert.equal(
    shouldPromptFilterReset("best Mexican tacos in Vasastan", { ...emptySnapshot, selectedTags: ["Dog friendly"] }),
    true,
  );
  assert.equal(
    shouldPromptFilterReset("hundvänliga restauranger i Vasastan", { ...emptySnapshot, selectedTags: ["Dog friendly"] }),
    false,
  );
  assert.equal(
    shouldPromptFilterReset("best Mexican tacos in Vasastan", {
      ...emptySnapshot,
      seasonalFilterActive: true,
      seasonalLabel: "Julbord",
    }),
    true,
  );
  assert.equal(
    shouldPromptFilterReset("best Mexican tacos in Vasastan", {
      ...emptySnapshot,
      selectedSourceLabel: "White Guide",
    }),
    true,
  );
});

test("getActiveFilterLabels returns localized labels for active filters", () => {
  const snapshot = {
    kind: "Bakery",
    cuisine: "Italian",
    selectedTags: ["Dog friendly"],
    seasonalFilterActive: false,
    selectedSourceLabel: "Michelin",
  };
  assert.deepEqual(getActiveFilterLabels(snapshot, "sv"), ["Bageri", "Italienskt", "Hundvänligt", "Michelin"]);
  assert.deepEqual(getActiveFilterLabels(snapshot, "en"), ["Bakery", "Italian", "Dog friendly", "Michelin"]);
});
