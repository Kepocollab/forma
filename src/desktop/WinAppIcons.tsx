/**
 * Clean 2D app icons: flat layered tones and crisp geometry inspired by
 * Windows 11 Fluent and macOS. No gradients, filters, sheen or fake depth;
 * colors stay fully saturated in both light and dark desktops.
 */
export interface AppIconProps {
  size?: number;
  className?: string;
}

const svg = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: "0 0 48 48",
  fill: "none",
  "aria-hidden": true,
  focusable: "false" as const,
  className,
});

function Folder({ size = 44, className, band = false, badge }: AppIconProps & { band?: boolean; badge?: "doc" }) {
  return (
    <svg {...svg(size, className)}>
      <path
        d="M6 12.4A4 4 0 0 1 10 8.4h9.2c1.1 0 2.14.44 2.9 1.22l2.4 2.42c.75.76 1.79 1.2 2.88 1.2H38a4 4 0 0 1 4 4V35a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4Z"
        fill="#F5B932"
      />
      <rect x="4" y="15" width="40" height="26" rx="4.2" fill="#FFD24C" />
      <path d="M4 34.6h40v2.2A4.2 4.2 0 0 1 39.8 41H8.2A4.2 4.2 0 0 1 4 36.8Z" fill="#E59F14" />
      {band && <rect x="16.5" y="33.4" width="15" height="7.2" rx="2.4" fill="#1A73E8" />}
      {badge === "doc" && (
        <g>
          <rect x="16.5" y="19.8" width="15" height="16.4" rx="2.2" fill="#FFFFFF" />
          <path d="M20.3 24.6h7.4M20.3 28.4h7.4M20.3 32.2h4.6" stroke="#2F7CE0" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}

export function WinFolderIcon(props: AppIconProps & { badge?: "doc" }) {
  return <Folder {...props} />;
}

export function WinExplorerIcon(props: AppIconProps) {
  return <Folder {...props} band />;
}

export function WinPcIcon({ size = 44, className }: AppIconProps) {
  return (
    <svg {...svg(size, className)}>
      <rect x="20.5" y="33.2" width="7" height="6" fill="#334155" />
      <rect x="13.5" y="38.4" width="21" height="4" rx="2" fill="#334155" />
      <rect x="3.5" y="6.5" width="41" height="27.5" rx="4.6" fill="#1E293B" />
      <rect x="6.5" y="9.5" width="35" height="21" rx="2.4" fill="#38BDF8" />
      <rect x="10" y="13" width="11.5" height="2.8" rx="1.4" fill="#E0F2FE" />
      <rect x="10" y="17.8" width="18" height="2.8" rx="1.4" fill="#BAE6FD" />
    </svg>
  );
}

export function WinTrashIcon({ size = 44, className }: AppIconProps) {
  return (
    <svg {...svg(size, className)}>
      <rect x="19.2" y="5.8" width="9.6" height="7" rx="3.5" fill="#1E293B" />
      <path d="M9.5 13H38.5L36.99 37.81A3.2 3.2 0 0 1 33.6 41H14.4A3.2 3.2 0 0 1 11.01 37.81Z" fill="#B9DFFF" />
      <rect x="17.9" y="21.2" width="2.5" height="14" rx="1.25" fill="#3B87DE" />
      <rect x="22.75" y="20.5" width="2.5" height="15.5" rx="1.25" fill="#3B87DE" />
      <rect x="27.6" y="21.2" width="2.5" height="14" rx="1.25" fill="#3B87DE" />
      <rect x="8" y="10.2" width="32" height="6.2" rx="3.1" fill="#1E293B" />
    </svg>
  );
}
