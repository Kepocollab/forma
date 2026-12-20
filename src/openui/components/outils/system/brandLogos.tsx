/* Authentic multi-color vector brand logos for OS apps, dev tools, disk categories, and system icons. */
import { useEffect, useRef, useState, type JSX } from "react";
import { resolveSystemIconUrl } from "@/engine/systemBridgeClient";
export { resolveMerchantMediaBadge, MerchantBrandSvg, type MerchantBadgeMeta } from "./merchantLogos";

const normKey = (raw: string): string =>
  raw.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Crisp vector padlock icon (replaces raw emoji in TCC notices & treemap tiles). */
export function LockIcon({ size = 14 }: { size?: number }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.8" />
      <path d="M5.4 7.2V5.3a2.6 2.6 0 0 1 5.2 0v1.9" />
    </svg>
  );
}

function NativeIconOverlay({ url, iconKey, size, fallback }: { url: string; iconKey: string; size: number; fallback: JSX.Element }): JSX.Element {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  useEffect(() => { setLoaded(Boolean(imgRef.current?.complete && imgRef.current.naturalWidth > 0)); setFailed(false); }, [url]);
  if (failed) return fallback;
  return (
    <span className="fm-brand-wrap" style={{ width: size, height: size }}>
      <span className="fm-brand-fallback" data-hidden={loaded ? "true" : undefined}>{fallback}</span>
      <img ref={imgRef} className="fm-brand-img" src={url} alt="" width={size} height={size} decoding="async" draggable={false} data-native-icon={iconKey} data-loaded={loaded ? "true" : undefined} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
    </span>
  );
}

/** Authentic brand logo: prioritizes native OS icon (`iconKey`) with instant invisible fallback to vector SVG. */
export function BrandAppLogo({ brand, name = "", size = 24, iconKey }: { brand: string; name?: string; size?: number; iconKey?: string }): JSX.Element {
  const fallback = renderBrandVector(brand, name, size);
  const url = resolveSystemIconUrl(iconKey);
  return url && iconKey ? <NativeIconOverlay url={url} iconKey={iconKey} size={size} fallback={fallback} /> : fallback;
}

function renderBrandVector(brand: string, name: string, size: number): JSX.Element {
  const b = normKey(brand || name);
  const s = size;

  if (b === "chrome" || b.includes("chrome")) {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#4285F4" />
        <path d="M12 2a10 10 0 0 1 8.66 5H12a5 5 0 0 0-4.33 2.5L4.6 4.2A9.97 9.97 0 0 1 12 2Z" fill="#EA4335" />
        <path d="M4.6 4.2 7.67 9.5A5 5 0 0 0 12 17l-3.1 5.36A10 10 0 0 1 4.6 4.2Z" fill="#34A853" />
        <path d="M12 7h8.66a10 10 0 0 1-11.76 15.36L12 17a5 5 0 0 0 0-10Z" fill="#FBBC05" />
        <circle cx="12" cy="12" r="4.6" fill="#FFFFFF" />
        <circle cx="12" cy="12" r="3.6" fill="#1A73E8" />
      </svg>
    );
  }
  if (b === "docker") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#1D63ED" />
        <path d="M6.5 11.2h2.1v2H6.5zm2.7 0h2.1v2H9.2zm2.7 0h2.1v2h-2.1zm-2.7-2.6h2.1v2H9.2zm2.7 0h2.1v2h-2.1zm0-2.5h2.1v2h-2.1zm2.7 5.1h2.1v2h-2.1z" fill="#FFFFFF" />
        <path d="M5.2 14h11.3c1.2 0 2.1-.5 2.7-1.2.4.3 1.2.4 1.6.1-.3 1.2-1.1 2-2.2 2.2-1 1.7-3 2.7-5.6 2.7-4.5 0-7.7-1.9-7.8-3.8Z" fill="#E8F1FF" />
      </svg>
    );
  }
  if (b === "figma") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#1E1E1E" />
        <path d="M9.5 19a2.5 2.5 0 0 0 2.5-2.5V14H9.5a2.5 2.5 0 0 0 0 5Z" fill="#0ACF83" />
        <path d="M7 11.5A2.5 2.5 0 0 1 9.5 9H12v5H9.5A2.5 2.5 0 0 1 7 11.5Z" fill="#A259FF" />
        <path d="M7 6.5A2.5 2.5 0 0 1 9.5 4H12v5H9.5A2.5 2.5 0 0 1 7 6.5Z" fill="#F24E1E" />
        <path d="M12 4h2.5a2.5 2.5 0 0 1 0 5H12V4Z" fill="#FF7262" />
        <circle cx="14.5" cy="11.5" r="2.5" fill="#1ABCFE" />
      </svg>
    );
  }
  if (b === "vscode" || b === "code") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#007ACC" />
        <path d="M16.5 6.2 10.6 12l5.9 5.8 2.1-1V7.2l-2.1-1Z" fill="#FFFFFF" />
        <path d="M6.2 9.4 15.8 17l2.8-1.1V8.1L15.8 7 6.2 14.6l-1.4-1.1 5.2-1.5-5.2-1.5 1.4-1.1Z" fill="#D4ECFF" />
      </svg>
    );
  }
  if (b === "cursor") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#141416" />
        <path d="M12 5.2 18 8.7v6.6L12 18.8 6 15.3V8.7L12 5.2Z" fill="none" stroke="#FFFFFF" strokeWidth="1.7" />
        <path d="M12 5.2v13.6M18 8.7l-6 3.5-6-3.5" stroke="#A1A1AA" strokeWidth="1.4" />
      </svg>
    );
  }
  if (b === "chatgpt" || b === "openai") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#10A37F" />
        <circle cx="12" cy="12" r="2.2" fill="none" stroke="#FFFFFF" strokeWidth="1.5" />
        <path d="M12 6.4a2.8 2.8 0 0 1 2.8 2.8m2.1 1.3a2.8 2.8 0 0 1-1.4 3.7m0 2.4a2.8 2.8 0 0 1-3.8 1m-2.4-1a2.8 2.8 0 0 1-1.4-3.7M7.1 10.5a2.8 2.8 0 0 1 2.8-2.8m2.1-1.3L12 9.8m4.9 1.6-2.8 1.6m-4.2 3.2L12 14.2m-4.9-2.8 2.8 1.6" fill="none" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (b === "claude") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#D97757" />
        <path d="M12 5.8v12.4M5.8 12h12.4M7.6 7.6l8.8 8.8M16.4 7.6l-8.8 8.8" stroke="#FFF8F3" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (b === "slack") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#FFFFFF" stroke="rgba(24,22,19,0.12)" />
        <rect x="6" y="10.2" width="4.4" height="2" rx="1" fill="#36C5F0" />
        <rect x="10.2" y="6" width="2" height="4.4" rx="1" fill="#2EB67D" />
        <rect x="13.6" y="11.8" width="4.4" height="2" rx="1" fill="#ECB22E" />
        <rect x="11.8" y="13.6" width="2" height="4.4" rx="1" fill="#E01E5A" />
        <circle cx="9.4" cy="8.4" r="1.1" fill="#36C5F0" /><circle cx="15.6" cy="9.4" r="1.1" fill="#2EB67D" />
        <circle cx="14.6" cy="15.6" r="1.1" fill="#ECB22E" /><circle cx="8.4" cy="14.6" r="1.1" fill="#E01E5A" />
      </svg>
    );
  }
  if (b === "safari") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#1C9BF6" />
        <circle cx="12" cy="12" r="8.2" fill="none" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1" />
        <path d="m16.2 7.8-2.6 5.8-5.8 2.6 2.6-5.8 5.8-2.6Z" fill="#FFFFFF" />
        <path d="m16.2 7.8-2.6 5.8-3.2-3.2 5.8-2.6Z" fill="#EF4444" />
      </svg>
    );
  }
  if (b === "firefox") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#FF7139" />
        <circle cx="12.5" cy="12.5" r="5.5" fill="#4C1D95" />
        <path d="M18.6 9.2c-1.1-2.5-3.7-4.2-6.6-4.2-3.9 0-7 3.1-7 7 0 3.2 2.2 5.9 5.2 6.7-2.2-1.2-2.6-4.4-.5-6.1 1.6-1.3 4.3-.4 5.2 1.2 1.4-1.3 2.5-2.8 3.7-4.6Z" fill="#FFBD4F" />
      </svg>
    );
  }
  if (b === "edge") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#0078D4" />
        <path d="M5 13.5c0-4 3.4-7 7.6-7 3.8 0 6.4 2.4 6.4 5.2 0 1.9-1.3 3.2-3.3 3.2-1.6 0-2.5-.8-2.5-1.8 0-.9.6-1.5 1.3-1.7-1.1-1.6-3.7-1.6-4.8.2-1.1 1.8-.3 4.8 2.6 5.9-4.1.2-7.3-1.5-7.3-4Z" fill="#3CCBF4" />
      </svg>
    );
  }
  if (b === "brave") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#FB542B" />
        <path d="M12 5.2 17.2 7.5l-.8 6.7L12 18.8l-4.4-4.6-.8-6.7L12 5.2Z" fill="#FFFDF9" />
        <path d="M9.4 10.6 12 9.4l2.6 1.2-.6 2.8L12 15l-2-1.6-.6-2.8Z" fill="#FB542B" />
      </svg>
    );
  }
  if (b === "discord") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#5865F2" />
        <path d="M16.7 8.4a10 10 0 0 0-2.4-.8l-.3.6a9 9 0 0 0-4 0l-.3-.6a10 10 0 0 0-2.4.8C5.9 10.6 5.5 12.8 5.7 15a10 10 0 0 0 3 1.5l.6-1a6 6 0 0 1-1-.5l.2-.2a7 7 0 0 0 7 0l.2.2a6 6 0 0 1-1 .5l.6 1a10 10 0 0 0 3-1.5c.2-2.2-.3-4.4-1.6-6.6ZM9.9 13.6c-.6 0-1.1-.6-1.1-1.2 0-.7.5-1.2 1.1-1.2s1.1.5 1.1 1.2c0 .6-.5 1.2-1.1 1.2Zm4.2 0c-.6 0-1.1-.6-1.1-1.2 0-.7.5-1.2 1.1-1.2s1.1.5 1.1 1.2c0 .6-.5 1.2-1.1 1.2Z" fill="#FFFFFF" />
      </svg>
    );
  }
  if (b === "spotify") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#1DB954" />
        <path d="M7.5 9.8c3.2-.9 6.8-.6 9.6 1M8.2 12.8c2.6-.7 5.5-.5 7.8.8M8.8 15.6c2-.5 4.3-.3 6.1.6" fill="none" stroke="#121212" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (b === "obsidian" || b === "telegram" || b === "whatsapp" || b === "zoom" || b === "teams" || b === "steam" || b === "terminal") {
    const bg = b === "obsidian" ? "#6C31E3" : b === "telegram" ? "#26A5E4" : b === "whatsapp" ? "#25D366"
      : b === "zoom" ? "#2D8CFF" : b === "teams" ? "#5B5FC7" : b === "steam" ? "#1B2838" : "#23211E";
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill={bg} />
        {b === "obsidian" ? <path d="M12.6 5.4 17 10.6l-2.4 7.8-4.8-2.2-2.8-5.4 5.6-5.4Z" fill="#DDD6FE" />
          : b === "telegram" ? <path d="M17.6 7.4 6.2 11.8l3.5 1.3 5.8-3.8-4.4 4.8v3l2.2-2 2.8 2 1.5-9.7Z" fill="#FFFFFF" />
          : b === "whatsapp" ? <path d="M9.4 8.2c.4-.4.9-.3 1.2.2l.8 1.5c.2.4.1.9-.2 1.1l-.5.4c.5 1 1.4 1.9 2.4 2.4l.4-.5c.3-.3.7-.4 1.1-.2l1.5.8c.5.3.6.8.2 1.2-.8.9-2.2 1.2-3.6.6-2.1-.9-3.9-2.7-4.8-4.8-.6-1.4-.3-2.8.5-3.7Z" fill="#FFFFFF" />
          : b === "zoom" ? <><rect x="6" y="8.5" width="8.2" height="7" rx="1.6" fill="#FFFFFF" /><path d="m14.8 10.8 3.2-2v6.4l-3.2-2v-2.4Z" fill="#FFFFFF" /></>
          : b === "steam" ? <><circle cx="14.6" cy="9.4" r="3" fill="none" stroke="#FFFFFF" strokeWidth="1.7" /><path d="m6.4 13.6 4.8 2.1 2.4-3.7" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" /></>
          : b === "terminal" ? <path d="m7.2 9 3.2 3-3.2 3M12 15h4.8" fill="none" stroke="#7AE0B2" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          : <path d="M7.5 8.5h9v2.2h-3.3V17h-2.4v-6.3H7.5V8.5Z" fill="#FFFFFF" />}
      </svg>
    );
  }
  if (b === "xcode") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#157EFB" />
        <path d="M6.5 16.8 14.2 9.1l1.7 1.7-7.7 7.7-1.7-1.7Zm6.3-9.5 1.9-1.9 3.6 3.6-1.9 1.9-3.6-3.6Z" fill="#FFFFFF" />
      </svg>
    );
  }
  if (b === "rust" || b === "node" || b === "brew") {
    const bg = b === "rust" ? "#CE422B" : b === "node" ? "#3C873A" : "#FBB040";
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill={bg} />
        {b === "rust" ? (<><circle cx="12" cy="12" r="5.6" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeDasharray="3 1.8" /><text x="12" y="15" textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontWeight="700" fontFamily="system-ui">R</text></>)
          : b === "node" ? (<><path d="M12 5.5 17.6 8.8v6.4L12 18.5l-5.6-3.3V8.8L12 5.5Z" fill="none" stroke="#FFFFFF" strokeWidth="1.7" /><text x="12" y="14.6" textAnchor="middle" fill="#FFFFFF" fontSize="7.5" fontWeight="700" fontFamily="system-ui">JS</text></>)
          : (<><rect x="7" y="9" width="7.5" height="9" rx="1.6" fill="#FFFFFF" /><path d="M14.5 10.5h2a1.5 1.5 0 0 1 0 3h-2" fill="none" stroke="#FFFFFF" strokeWidth="1.6" /><circle cx="9.2" cy="7.6" r="1.6" fill="#FFFDF9" /><circle cx="12.2" cy="7.4" r="1.7" fill="#FFFDF9" /></>)}
      </svg>
    );
  }
  if (b === "macos") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#2A7EF0" />
        <path d="M12 2h5a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5h-5V2Z" fill="#63B3FF" />
        <circle cx="9" cy="10" r="1.1" fill="#181613" /><circle cx="15" cy="10" r="1.1" fill="#181613" />
        <path d="M8.5 14.5c2 1.8 5 1.8 7 0" fill="none" stroke="#181613" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (b === "windows") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#0078D4" />
        <rect x="6" y="6" width="5.4" height="5.4" rx="0.6" fill="#FFFFFF" />
        <rect x="12.6" y="6" width="5.4" height="5.4" rx="0.6" fill="#D9F0FF" />
        <rect x="6" y="12.6" width="5.4" height="5.4" rx="0.6" fill="#D9F0FF" />
        <rect x="12.6" y="12.6" width="5.4" height="5.4" rx="0.6" fill="#FFFFFF" />
      </svg>
    );
  }
  if (b === "photos" || b === "media") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#2E4A59" />
        <circle cx="9.2" cy="9.2" r="2.1" fill="#FBBF24" />
        <path d="M4.8 17.5 10 12.2l3.4 3.2 2.4-2.2 3.4 4.3H4.8Z" fill="#7DD3FC" />
      </svg>
    );
  }
  if (b === "downloads" || b === "dmg" || b === "zip") {
    const bg = b === "dmg" ? "#B84A27" : b === "zip" ? "#B45309" : "#3B6E8C";
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill={bg} />
        <path d="M12 6.8v7.6m0 0-3-3m3 3 3-3M7.2 17.2h9.6" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (b === "arc" || b === "notion" || b === "docs") {
    const bg = b === "arc" ? "#3B5BDB" : b === "docs" ? "#2E4A59" : "#181613";
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill={bg} />
        <path d="M8 7h5l3 3v7H8V7Zm4.5 0v3.5H16" fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    );
  }
  if (b === "apps") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#1D6B52" />
        <rect x="6.3" y="6.3" width="4.6" height="4.6" rx="1.2" fill="#FFFFFF" />
        <rect x="13.1" y="6.3" width="4.6" height="4.6" rx="1.2" fill="#A7F3D0" />
        <rect x="6.3" y="13.1" width="4.6" height="4.6" rx="1.2" fill="#A7F3D0" />
        <rect x="13.1" y="13.1" width="4.6" height="4.6" rx="1.2" fill="#FFFFFF" />
      </svg>
    );
  }
  if (b === "dev" || b === "ssd") {
    return (
      <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill={b === "dev" ? "#B45309" : "#38342E"} />
        {b === "ssd" ? (
          <path d="M6.5 8.5h11a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 14v-4a1.5 1.5 0 0 1 1.5-1.5Zm9 3.5h.01" fill="none" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" />
        ) : (
          <path d="M8.5 8.5 5.5 12l3 3.5M15.5 8.5l3 3.5-3 3.5M13.2 7.5l-2.4 9" fill="none" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        )}
      </svg>
    );
  }

  const ch = (name || brand || "A").trim().charAt(0).toUpperCase() || "A";
  return (
    <svg className="fm-brand-logo" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#46413A" />
      <text x="12" y="15.5" textAnchor="middle" fill="#FFFDF9" fontSize="11" fontWeight="650" fontFamily="system-ui">{ch}</text>
    </svg>
  );
}
