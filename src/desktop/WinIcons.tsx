/**
 * Shell glyphs: Start logo, Chrome mark, caption buttons and tray.
 * Clean flat 2D vector art, optically balanced from 16px to 44px; no
 * gradients, filters or fake depth. App icons live in WinAppIcons.
 */
export { WinExplorerIcon, WinFolderIcon, WinPcIcon, WinTrashIcon } from "./WinAppIcons";

export interface WinIconProps {
  size?: number;
  className?: string;
}

const frame = (size: number, viewBox = "0 0 24 24") =>
  ({
    width: size,
    height: size,
    viewBox,
    fill: "none",
    "aria-hidden": true,
    focusable: "false",
  }) as const;

export function Win11LogoIcon({ size = 24, className }: WinIconProps) {
  return (
    <svg {...frame(size)} className={className}>
      <g className="wd-logo-panes">
        <rect className="wd-pane wd-pane-tl" x="2" y="2" width="9.2" height="9.2" rx="1.5" fill="#28A8EA" />
        <rect className="wd-pane wd-pane-tr" x="12.8" y="2" width="9.2" height="9.2" rx="1.5" fill="#28A8EA" />
        <rect className="wd-pane wd-pane-bl" x="2" y="12.8" width="9.2" height="9.2" rx="1.5" fill="#0078D4" />
        <rect className="wd-pane wd-pane-br" x="12.8" y="12.8" width="9.2" height="9.2" rx="1.5" fill="#0078D4" />
      </g>
    </svg>
  );
}

export function ChromeLogoIcon({ size = 24, className }: WinIconProps) {
  return (
    <svg {...frame(size)} className={className}>
      <circle cx="12" cy="12" r="12" fill="#EA4335" />
      <path d="M9.3 16.677 18.581 22.035A12 12 0 0 0 17.4 1.284L17.4 12A5.4 5.4 0 0 1 9.3 16.677Z" fill="#FBBC05" />
      <path d="M9.3 7.323 0.019 12.682A12 12 0 0 0 18.581 22.035L9.3 16.677A5.4 5.4 0 0 1 9.3 7.323Z" fill="#34A853" />
      <circle cx="12" cy="12" r="5.4" fill="#FFFFFF" />
      <circle cx="12" cy="12" r="4.15" fill="#4285F4" />
    </svg>
  );
}

export function WinMinimizeIcon({ size = 10, className }: WinIconProps) {
  return (
    <svg {...frame(size, "0 0 10 10")} className={className}>
      <path d="M2 5h6" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

export function WinMaximizeIcon({ size = 10, className }: WinIconProps) {
  return (
    <svg {...frame(size, "0 0 10 10")} className={className}>
      <rect x="2.5" y="2.5" width="5" height="5" rx=".6" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

export function WinRestoreIcon({ size = 10, className }: WinIconProps) {
  return (
    <svg {...frame(size, "0 0 10 10")} className={className}>
      <path d="M4 2.5h3.5V6" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      <rect x="2" y="4" width="3.6" height="3.6" rx=".5" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

export function WinCloseIcon({ size = 10, className }: WinIconProps) {
  return (
    <svg {...frame(size, "0 0 10 10")} className={className}>
      <path d="M2.4 2.4 7.6 7.6M7.6 2.4 2.4 7.6" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

export function WinTrayWifiIcon({ size = 20, className }: WinIconProps) {
  return (
    <svg {...frame(size)} className={className}>
      <path d="M2.6 9.6a13.2 13.2 0 0 1 18.8 0" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" />
      <path d="M6.2 13.6a8.2 8.2 0 0 1 11.6 0" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" />
      <path fill="currentColor" d="M9.6 17.5a3.6 3.6 0 0 1 4.8 0c.4.38.42 1.02.04 1.42l-1.72 1.82a1 1 0 0 1-1.44 0l-1.72-1.82a1 1 0 0 1 .04-1.42Z" />
    </svg>
  );
}

export function WinTrayVolumeIcon({ size = 18, className }: WinIconProps) {
  return (
    <svg {...frame(size)} className={className}>
      <path
        d="M3.4 9.3a1.3 1.3 0 0 1 1.3-1.3h2.4c.4 0 .8-.14 1.1-.4l3.8-3.1a1.1 1.1 0 0 1 1.8.86v13.3a1.1 1.1 0 0 1-1.8.86l-3.8-3.1a1.7 1.7 0 0 0-1.1-.4H4.7a1.3 1.3 0 0 1-1.3-1.3Z"
        fill="currentColor"
      />
      <path d="M15.3 9.1a4.4 4.4 0 0 1 0 5.8M18.2 6.3a8.5 8.5 0 0 1 0 11.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function WinTrayBatteryIcon({ size = 15, className }: WinIconProps) {
  const width = Math.round(size * (26 / 15));
  return (
    <svg width={width} height={size} viewBox="0 0 26 15" fill="none" aria-hidden="true" focusable="false" className={className}>
      <rect x="0.9" y="1.6" width="21.8" height="11.8" rx="3.4" stroke="currentColor" strokeWidth="1.5" />
      <rect x="3" y="3.7" width="15" height="7.6" rx="1.8" fill="currentColor" />
      <rect x="23.9" y="5.1" width="1.9" height="4.8" rx="0.95" fill="currentColor" />
    </svg>
  );
}
