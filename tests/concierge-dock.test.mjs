import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_CONCIERGE_DOCK_SIZES,
  isConciergeDockPosition,
  readConciergeDockSizes,
  resizeConciergeDockFromKeyboard,
  resizeConciergeDockFromPointer,
} from "../src/app/concierge-dock.ts";

const desktopViewport = { width: 1440, height: 900 };

test("concierge dock accepts only supported edges", () => {
  assert.equal(isConciergeDockPosition("bottom"), true);
  assert.equal(isConciergeDockPosition("left"), true);
  assert.equal(isConciergeDockPosition("right"), true);
  assert.equal(isConciergeDockPosition("top"), false);
});

test("concierge dock restores valid sizes and repairs invalid stored values", () => {
  assert.deepEqual(readConciergeDockSizes(null), DEFAULT_CONCIERGE_DOCK_SIZES);
  assert.deepEqual(readConciergeDockSizes("not-json"), DEFAULT_CONCIERGE_DOCK_SIZES);
  assert.deepEqual(readConciergeDockSizes('{"bottom":500,"left":"wide","right":480}'), {
    bottom: 500,
    left: DEFAULT_CONCIERGE_DOCK_SIZES.left,
    right: 480,
  });
});

test("pointer resizing follows the docked edge and clamps to viewport-safe bounds", () => {
  assert.equal(resizeConciergeDockFromPointer("bottom", 420, 0, -80, desktopViewport), 500);
  assert.equal(resizeConciergeDockFromPointer("left", 420, 80, 0, desktopViewport), 500);
  assert.equal(resizeConciergeDockFromPointer("right", 420, -80, 0, desktopViewport), 500);
  assert.equal(resizeConciergeDockFromPointer("left", 420, -1000, 0, desktopViewport), 320);
  assert.equal(resizeConciergeDockFromPointer("bottom", 420, 0, -1000, desktopViewport), 720);
});

test("keyboard resizing uses arrows that point toward or away from the dock edge", () => {
  assert.equal(resizeConciergeDockFromKeyboard("bottom", 420, "ArrowUp", desktopViewport), 444);
  assert.equal(resizeConciergeDockFromKeyboard("bottom", 420, "ArrowDown", desktopViewport), 396);
  assert.equal(resizeConciergeDockFromKeyboard("left", 420, "ArrowRight", desktopViewport), 444);
  assert.equal(resizeConciergeDockFromKeyboard("right", 420, "ArrowLeft", desktopViewport), 444);
  assert.equal(resizeConciergeDockFromKeyboard("right", 420, "ArrowUp", desktopViewport), 420);
});
