import React from "react";

/**
 * Faceted gem in Phosphor's "regular" geometry (256 grid, 16-unit stroke,
 * round joins), so it sits beside Compass, MapTrifold and BookmarkSimple
 * without looking borrowed. Phosphor's own Diamond is a bare rhombus that
 * reads as a road sign, and Sparkle is already the concierge mark.
 */
export function GemIcon({
  size = 24,
  className,
  "aria-hidden": ariaHidden = true,
}: {
  size?: number | string;
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      stroke="currentColor"
      strokeWidth={16}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={ariaHidden}
    >
      <path d="M80 48h96l48 56-96 112L32 104Z" />
      <path d="M32 104h192" />
      <path d="M104 48 88 104l40 112 40-112-16-56" />
    </svg>
  );
}
