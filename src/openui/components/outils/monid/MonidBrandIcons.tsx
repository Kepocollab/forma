/* Logos officiels vectoriels TikTok, YouTube, X et logos marchands/médias réels (offline-first + favicon fallback). */
import { useEffect, useState } from "react";
import { MerchantBrandSvg, resolveMerchantMediaBadge } from "../system/brandLogos";
import type { MonidPlatform } from "./monidShared";

const TIKTOK_NOTE =
  "M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z";
const YOUTUBE_PILL =
  "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z";
const YOUTUBE_PLAY = "M9.545 15.568V8.432L15.818 12l-6.273 3.568z";
const X_MARK =
  "M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z";

export function MonidPlatformLogo({ platform, size = 16 }: { platform: MonidPlatform; size?: number }) {
  if (platform === "TikTok") {
    return (
      <svg className="mnd-brand-svg mnd-brand-tiktok" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <path d={TIKTOK_NOTE} fill="#25F4EE" transform="translate(-0.7 -0.5)" />
        <path d={TIKTOK_NOTE} fill="#FE2C55" transform="translate(0.7 0.5)" />
        <path d={TIKTOK_NOTE} fill="currentColor" />
      </svg>
    );
  }
  if (platform === "YouTube") {
    return (
      <svg className="mnd-brand-svg mnd-brand-youtube" width={Math.round(size * 1.18)} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <path d={YOUTUBE_PILL} fill="#FF0000" />
        <path d={YOUTUBE_PLAY} fill="#FFFFFF" />
      </svg>
    );
  }
  return (
    <svg className="mnd-brand-svg mnd-brand-x" width={Math.max(12, size - 2)} height={Math.max(12, size - 2)} viewBox="0 0 24 24" aria-hidden="true">
      <path d={X_MARK} fill="currentColor" />
    </svg>
  );
}

function extractHost(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./i, ""); } catch { return ""; }
}

/** Renders an authentic inline vector brand mark for known stores/press, falling back to favicon then clean initial. */
export function MonidSiteLogo({ url, source }: { url: string; source: string }) {
  const host = extractHost(url);
  const inlineBrand = resolveMerchantMediaBadge(source) ?? resolveMerchantMediaBadge(host);
  const [failed, setFailed] = useState(false);
  const faviconUrl = host ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64` : "";
  useEffect(() => { setFailed(false); }, [faviconUrl]);

  if (inlineBrand) {
    return (
      <span className="mnd-site-badge mnd-site-brand" aria-hidden="true">
        <MerchantBrandSvg meta={inlineBrand} size={18} />
      </span>
    );
  }
  const initial = (source.trim() || host || "?").charAt(0).toUpperCase();
  if (!faviconUrl || failed) {
    return <span className="mnd-site-badge mnd-site-fallback" aria-hidden="true">{initial}</span>;
  }
  return (
    <span className="mnd-site-badge" aria-hidden="true">
      <img className="mnd-site-favicon" src={faviconUrl} alt="" width={14} height={14} loading="lazy"
        decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    </span>
  );
}
