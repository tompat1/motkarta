import type { ConciergeDockPosition } from "../app/concierge-dock";

export function ConciergeDockPositionIcon({
  position,
  size = 16,
}: {
  position: ConciergeDockPosition;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={Math.round((size * 14) / 16)}
      viewBox="0 0 18 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="1.25"
        y="1.25"
        width="15.5"
        height="13.5"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      {position === "left" ? (
        <path
          d="M3.75 1.25H7.25V14.75H3.75C2.36929 14.75 1.25 13.6307 1.25 12.25V3.75C1.25 2.36929 2.36929 1.25 3.75 1.25Z"
          fill="currentColor"
        />
      ) : position === "bottom" ? (
        <path
          d="M1.25 9.25H16.75V12.25C16.75 13.6307 15.6307 14.75 14.25 14.75H3.75C2.36929 14.75 1.25 13.6307 1.25 12.25V9.25Z"
          fill="currentColor"
        />
      ) : (
        <path
          d="M10.75 1.25H14.25C15.6307 1.25 16.75 2.36929 16.75 3.75V12.25C16.75 13.6307 15.6307 14.75 14.25 14.75H10.75V1.25Z"
          fill="currentColor"
        />
      )}
    </svg>
  );
}
