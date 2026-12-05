export type ConciergeDockPosition = "bottom" | "left" | "right";

export type ConciergeDockSizes = Record<ConciergeDockPosition, number>;

export const DEFAULT_CONCIERGE_DOCK_SIZES: ConciergeDockSizes = {
  bottom: 420,
  left: 420,
  right: 420,
};

const MIN_BOTTOM_DOCK_HEIGHT = 240;
const MIN_SIDE_DOCK_WIDTH = 320;
const MAX_BOTTOM_DOCK_HEIGHT = 720;
const MAX_SIDE_DOCK_WIDTH = 640;

export function isConciergeDockPosition(value: unknown): value is ConciergeDockPosition {
  return value === "bottom" || value === "left" || value === "right";
}

export function readConciergeDockSizes(value: string | null): ConciergeDockSizes {
  if (!value) return DEFAULT_CONCIERGE_DOCK_SIZES;

  try {
    const stored = JSON.parse(value) as Partial<Record<ConciergeDockPosition, unknown>>;
    return {
      bottom: typeof stored.bottom === "number" && Number.isFinite(stored.bottom)
        ? stored.bottom
        : DEFAULT_CONCIERGE_DOCK_SIZES.bottom,
      left: typeof stored.left === "number" && Number.isFinite(stored.left)
        ? stored.left
        : DEFAULT_CONCIERGE_DOCK_SIZES.left,
      right: typeof stored.right === "number" && Number.isFinite(stored.right)
        ? stored.right
        : DEFAULT_CONCIERGE_DOCK_SIZES.right,
    };
  } catch {
    return DEFAULT_CONCIERGE_DOCK_SIZES;
  }
}

function dockSizeBounds(
  position: ConciergeDockPosition,
  viewport: { width: number; height: number },
) {
  if (position === "bottom") {
    return {
      min: MIN_BOTTOM_DOCK_HEIGHT,
      max: Math.max(
        MIN_BOTTOM_DOCK_HEIGHT,
        Math.min(MAX_BOTTOM_DOCK_HEIGHT, viewport.height - 96),
      ),
    };
  }

  return {
    min: MIN_SIDE_DOCK_WIDTH,
    max: Math.max(
      MIN_SIDE_DOCK_WIDTH,
      Math.min(MAX_SIDE_DOCK_WIDTH, viewport.width - 96),
    ),
  };
}

export function clampConciergeDockSize(
  position: ConciergeDockPosition,
  size: number,
  viewport: { width: number; height: number },
) {
  const { min, max } = dockSizeBounds(position, viewport);
  return Math.min(max, Math.max(min, Math.round(size)));
}

export function resizeConciergeDockFromPointer(
  position: ConciergeDockPosition,
  startSize: number,
  deltaX: number,
  deltaY: number,
  viewport: { width: number; height: number },
) {
  const nextSize = position === "bottom"
    ? startSize - deltaY
    : position === "left"
      ? startSize + deltaX
      : startSize - deltaX;

  return clampConciergeDockSize(position, nextSize, viewport);
}

export function resizeConciergeDockFromKeyboard(
  position: ConciergeDockPosition,
  currentSize: number,
  key: string,
  viewport: { width: number; height: number },
  step = 24,
) {
  let delta = 0;
  if (position === "bottom") {
    if (key === "ArrowUp") delta = step;
    if (key === "ArrowDown") delta = -step;
  } else if (position === "left") {
    if (key === "ArrowRight") delta = step;
    if (key === "ArrowLeft") delta = -step;
  } else {
    if (key === "ArrowLeft") delta = step;
    if (key === "ArrowRight") delta = -step;
  }

  return clampConciergeDockSize(position, currentSize + delta, viewport);
}
