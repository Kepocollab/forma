import { useId } from "react";

export interface BrandIconProps {
  size?: number;
  className?: string;
}

/** Official 4-color Google Drive rounded ribbon triangle. */
export function GoogleDriveIcon({ size = 18, className }: BrandIconProps) {
  const clipId = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={clipId} clipRule="evenodd">
          <path
            fillRule="evenodd"
            d="M7.95 3.85 Q8.5 2.9 9.6 2.9 H14.4 Q15.5 2.9 16.05 3.85 L21.95 14.07 Q22.5 15.02 21.95 15.97 L19.55 20.14 Q19 21.09 17.9 21.09 H6.1 Q5 21.09 4.45 20.14 L2.05 15.97 Q1.5 15.02 2.05 14.07 Z M12 8.96 L8.5 15.02 H15.5 Z"
          />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <path d="M1 15.05 L8.5 2.5 L12.05 9.0 L8.55 15.05 Z" fill="#00AC47" />
        <path d="M8.45 2.5 H15.55 L12 9.05 Z" fill="#00832D" />
        <path d="M15.5 2.5 L23 15.05 H15.45 L11.95 9.0 Z" fill="#FFBA00" />
        <path d="M1 15.02 H8.55 L5 21.6 Z" fill="#0066DA" />
        <path d="M8.5 15.02 H15.55 L19.1 21.6 H4.9 Z" fill="#2684FC" />
        <path d="M15.45 15.02 H23.5 L19 21.6 Z" fill="#EA4335" />
      </g>
    </svg>
  );
}

/** Official 4-color Gmail M monogram. */
export function GmailIcon({ size = 20, className }: BrandIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6.45 5.54 L12 9.7 L17.55 5.54 V12.82 L12 16.95 L6.45 12.82 Z" fill="#EA4335" />
      <path d="M2 9.4 L6.55 12.8 V19.5 H3.6 A1.6 1.6 0 0 1 2 17.9 Z" fill="#4285F4" />
      <path d="M22 9.4 L17.45 12.8 V19.5 H20.4 A1.6 1.6 0 0 0 22 17.9 Z" fill="#34A853" />
      <path d="M2 9.5 V6.8 A2.3 2.3 0 0 1 5.68 4.96 L6.55 5.6 V12.85 Z" fill="#C5221F" />
      <path d="M22 9.5 V6.8 A2.3 2.3 0 0 0 18.32 4.96 L17.45 5.6 V12.85 Z" fill="#FBBC04" />
    </svg>
  );
}

/** Official 4-color Google Calendar "31" badge with folded corner. */
export function GoogleCalendarIcon({ size = 18, className }: BrandIconProps) {
  const clipId = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={clipId}>
          <path d="M5.2 2 H18.8 A3.2 3.2 0 0 1 22 5.2 V18 L18 22 H5.2 A3.2 3.2 0 0 1 2 18.8 V5.2 A3.2 3.2 0 0 1 5.2 2 Z" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect x="2" y="2" width="20" height="20" fill="#FFFFFF" />
        <rect x="2" y="2" width="16" height="4.2" fill="#4285F4" />
        <rect x="2" y="6" width="4.2" height="12" fill="#4285F4" />
        <rect x="2" y="2" width="4.2" height="4.2" fill="#1967D2" />
        <rect x="17.8" y="2" width="4.2" height="4.2" fill="#1967D2" />
        <rect x="17.8" y="6" width="4.2" height="12" fill="#FBBC04" />
        <rect x="6" y="17.8" width="12" height="4.2" fill="#34A853" />
        <rect x="2" y="17.8" width="4.2" height="4.2" fill="#188038" />
        <path d="M17.8 17.8 H22 L17.8 22 Z" fill="#EA4335" />
        <path
          d="M8.6 9.9 C9.0 9.1 9.8 8.8 10.6 8.9 C11.4 9.0 12.0 9.5 12.0 10.3 C12.0 11.0 11.4 11.6 10.4 11.7 L9.8 11.75 M10.4 11.7 C11.5 11.8 12.2 12.4 12.2 13.3 C12.2 14.3 11.4 15.0 10.4 15.0 C9.5 15.0 8.8 14.6 8.4 14.0"
          stroke="#1A73E8"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M13.9 9.9 L15.2 8.95 V15.0"
          stroke="#1A73E8"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
