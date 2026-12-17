import { useId, type JSX } from "react";
import type { DesktopTargetOs } from "@/utils/osPlatform";

export interface OsIconProps {
  size?: number;
  className?: string;
}

/** Crisp single-ink Apple logo silhouette aligned at optical height for TopBar pills and modals. */
export function AppleIcon({ size = 15, className = "dm-apple-icon" }: OsIconProps): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="currentColor"
        d="M16.52 12.68c-.03-2.55 2.08-3.78 2.18-3.84-1.19-1.74-3.04-1.98-3.69-2.01-1.55-.16-3.05.93-3.84.93-.8 0-2.01-.91-3.32-.88-1.7.03-3.27.99-4.15 2.52-1.78 3.09-.46 7.66 1.27 10.17.85 1.22 1.85 2.59 3.17 2.54 1.28-.05 1.76-.82 3.31-.82 1.54 0 1.98.82 3.32.79 1.38-.02 2.24-1.24 3.07-2.47.98-1.42 1.38-2.81 1.4-2.88-.03-.02-2.69-1.03-2.72-4.05ZM13.97 5.14c.69-.84 1.16-2 1.03-3.17-1 .04-2.23.67-2.94 1.51-.63.73-1.2 1.93-1.05 3.06 1.12.09 2.26-.56 2.96-1.4Z"
      />
    </svg>
  );
}

/** Four-pane Windows icon matching the Windows 11 blue gradient with animated pane classes on hover. */
export function WindowsIcon({ size = 15, className = "dm-win-icon" }: OsIconProps): JSX.Element {
  const gradId = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradId} x1="1" y1="1" x2="15" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#35B6F7" />
          <stop offset="100%" stopColor="#0078D4" />
        </linearGradient>
      </defs>
      <rect className="dm-pane dm-pane-tl" x="1" y="1" width="6.5" height="6.5" fill={`url(#${gradId})`} />
      <rect className="dm-pane dm-pane-tr" x="8.5" y="1" width="6.5" height="6.5" fill={`url(#${gradId})`} />
      <rect className="dm-pane dm-pane-bl" x="1" y="8.5" width="6.5" height="6.5" fill={`url(#${gradId})`} />
      <rect className="dm-pane dm-pane-br" x="8.5" y="8.5" width="6.5" height="6.5" fill={`url(#${gradId})`} />
    </svg>
  );
}

/** Renders the native Apple or Windows mark matching `os`. */
export function PlatformOsIcon({ os, size = 15, className }: OsIconProps & { os: DesktopTargetOs }): JSX.Element {
  return os === "mac" ? <AppleIcon size={size} className={className} /> : <WindowsIcon size={size} className={className} />;
}
