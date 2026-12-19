export interface GitBrandIconProps {
  size?: number;
  className?: string;
}

/** Official Monid 6-spoked asterisk — crisp vector mark, zero raster aliasing. */
export function MonidIcon({ size = 20, className }: GitBrandIconProps) {
  const bar = "M10.05 1.35 Q12 0.8 13.95 1.35 L13.55 12 L13.95 22.65 Q12 23.2 10.05 22.65 L10.45 12 Z";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="var(--monid-mark, #0016D7)"
      shapeRendering="geometricPrecision"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d={bar} />
      <path d={bar} transform="rotate(60 12 12)" />
      <path d={bar} transform="rotate(120 12 12)" />
    </svg>
  );
}

/** Official Git diamond in orange-vermilion with the white branch-and-nodes mark. */
export function GitIcon({ size = 20, className }: GitBrandIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      shapeRendering="geometricPrecision"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <g transform="rotate(45 12 12)">
        <rect x="4.85" y="4.85" width="14.3" height="14.3" rx="3.15" fill="#F05032" />
        <g fill="none" stroke="#FFFFFF" strokeLinecap="round" strokeWidth="1.75">
          <path d="M12 8.45v7.1" />
          <path d="M12 11.4c0 1.9 1.15 2.9 2.85 2.9" />
        </g>
        <g fill="#FFFFFF">
          <circle cx="12" cy="7.7" r="1.42" />
          <circle cx="12" cy="16.3" r="1.42" />
          <circle cx="15.85" cy="14.65" r="1.42" />
        </g>
      </g>
    </svg>
  );
}

/** Official GitHub Octocat silhouette, tinted through currentColor for both themes. */
export function GitHubIcon({ size = 20, className }: GitBrandIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="currentColor"
      shapeRendering="geometricPrecision"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        fillRule="evenodd"
        d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.012 8.012 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
      />
    </svg>
  );
}
