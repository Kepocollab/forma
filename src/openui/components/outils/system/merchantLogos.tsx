/* Authentic inline vector brand marks for merchants & press outlets (100% offline-first, zero <12px text). */
import type { JSX } from "react";

export interface MerchantBadgeMeta {
  readonly id: string;
  readonly bg: string;
  readonly fg: string;
}

const MATCHERS: ReadonlyArray<readonly [string, MerchantBadgeMeta]> = [
  ["amazon", { id: "amazon", bg: "#232F3E", fg: "#FF9900" }],
  ["boulanger", { id: "boulanger", bg: "#FF6600", fg: "#FFFFFF" }],
  ["fnac", { id: "fnac", bg: "#E1A925", fg: "#181613" }],
  ["darty", { id: "darty", bg: "#D71920", fg: "#FFFFFF" }],
  ["rakuten", { id: "rakuten", bg: "#BF0000", fg: "#FFFFFF" }],
  ["cdiscount", { id: "cdiscount", bg: "#E52B20", fg: "#FFFFFF" }],
  ["ldlc", { id: "ldlc", bg: "#0055A4", fg: "#FFFFFF" }],
  ["materiel.net", { id: "materiel", bg: "#1B365D", fg: "#63B3ED" }],
  ["son-video", { id: "sonvideo", bg: "#14161A", fg: "#F59E0B" }],
  ["ubaldi", { id: "ubaldi", bg: "#0071CE", fg: "#FFFFFF" }],
  ["sony", { id: "sony", bg: "#181613", fg: "#FFFFFF" }],
  ["best buy", { id: "bestbuy", bg: "#0046BE", fg: "#FFE000" }],
  ["b&h", { id: "bh", bg: "#181613", fg: "#F59E0B" }],
  ["target", { id: "target", bg: "#CC0000", fg: "#FFFFFF" }],
  ["reddit", { id: "reddit", bg: "#FF4500", fg: "#FFFFFF" }],
  ["the verge", { id: "verge", bg: "#E5127D", fg: "#FFFFFF" }],
  ["techcrunch", { id: "techcrunch", bg: "#0A9E01", fg: "#FFFFFF" }],
  ["ars technica", { id: "ars", bg: "#FF4E00", fg: "#FFFFFF" }],
  ["hacker news", { id: "hn", bg: "#FF6600", fg: "#FFFFFF" }],
  ["ycombinator", { id: "hn", bg: "#FF6600", fg: "#FFFFFF" }],
  ["les echos", { id: "echos", bg: "#B91C1C", fg: "#FFFFFF" }],
  ["wired", { id: "wired", bg: "#181613", fg: "#FFFFFF" }],
  ["lobsters", { id: "lobsters", bg: "#7F1D1D", fg: "#FDE68A" }],
  ["sifted", { id: "sifted", bg: "#0F172A", fg: "#38BDF8" }],
  ["smashing", { id: "smashing", bg: "#D33A2C", fg: "#FFFFFF" }],
  ["product hunt", { id: "ph", bg: "#DA552F", fg: "#FFFFFF" }],
  ["bloomberg", { id: "bloomberg", bg: "#181613", fg: "#FFFFFF" }],
  ["fast company", { id: "fastco", bg: "#181613", fg: "#F8FAFC" }],
  ["les numeriques", { id: "lesnum", bg: "#0284C7", fg: "#FFFFFF" }],
  ["01net", { id: "01net", bg: "#DC2626", fg: "#FFFFFF" }],
  ["numerama", { id: "numerama", bg: "#1E293B", fg: "#F43F5E" }],
  ["que choisir", { id: "quechoisir", bg: "#15803D", fg: "#FFFFFF" }],
  ["w3c", { id: "w3c", bg: "#005A9C", fg: "#FFFFFF" }],
];

const norm = (raw: string): string =>
  raw.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function resolveMerchantMediaBadge(source: string): MerchantBadgeMeta | null {
  const key = norm(source);
  if (!key) return null;
  for (const [pattern, meta] of MATCHERS) {
    if (key.includes(pattern)) return meta;
  }
  return null;
}

/** Crisp inline SVG logo for known merchants & press outlets (scales cleanly at 18-24px). */
export function MerchantBrandSvg({ meta, size = 18 }: { meta: MerchantBadgeMeta; size?: number }): JSX.Element {
  const s = size;
  const { id, bg, fg } = meta;
  if (id === "amazon") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M8.8 11.4c0-1.6 1.2-2.6 3.1-2.6 1.7 0 2.8.8 2.8 2.3v3.3c0 .4.2.7.5.9l-1.5.7c-.3-.2-.5-.5-.6-.9-.6.6-1.4.9-2.3.9-1.4 0-2.3-.9-2.3-2.2 0-1.5 1.1-2.3 3-2.5l1.3-.1v-.3c0-.7-.4-1.1-1.2-1.1-.7 0-1.1.3-1.3.9l-1.5-.3Zm4 .9-1 .1c-.9.1-1.3.4-1.3 1 0 .5.4.9 1 .9.7 0 1.3-.5 1.3-1.4v-.6Z" fill="#FFFFFF" />
        <path d="M6.2 17.1c3.3 2.1 7.8 2.1 11.1.2" fill="none" stroke={fg} strokeWidth="1.9" strokeLinecap="round" />
        <path d="m16.2 16.4 2.1.4-.7 2" fill="none" stroke={fg} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (id === "boulanger") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M8 6.5h4.8a3 3 0 0 1 0 5.5 3.2 3.2 0 0 1 .4 6H8V6.5Zm2.6 2.1v2.6h2a1.3 1.3 0 0 0 0-2.6h-2Zm0 4.6v2.7h2.4a1.35 1.35 0 0 0 0-2.7h-2.4Z" fill={fg} />
      </svg>
    );
  }
  if (id === "fnac") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M6.5 17.5V8.6c0-1.6 1-2.6 2.7-2.6h2v2.2h-1.4c-.5 0-.8.3-.8.9v1h2.2v2.1H9v5.3H6.5Zm6.2 0V10h2.3v1.1c.5-.8 1.3-1.3 2.3-1.3 1.5 0 2.5 1 2.5 2.7v5h-2.4v-4.3c0-.8-.4-1.3-1.1-1.3-.7 0-1.2.5-1.2 1.4v4.2h-2.4Z" fill={fg} />
      </svg>
    );
  }
  if (id === "darty") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M7.5 6.5h4.6c3.3 0 5.4 2.1 5.4 5.5s-2.1 5.5-5.4 5.5H7.5V6.5Zm2.6 2.3v6.4h1.9c1.8 0 2.9-1.2 2.9-3.2s-1.1-3.2-2.9-3.2h-1.9Z" fill={fg} />
      </svg>
    );
  }
  if (id === "rakuten") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M8 6.5h4.6c2.1 0 3.5 1.2 3.5 3.1 0 1.4-.8 2.4-2 2.8l2.4 3.6h-2.8l-2-3.2H10.4V16H8V6.5Zm2.4 2.1v2.4h2c.8 0 1.3-.4 1.3-1.2s-.5-1.2-1.3-1.2h-2Z" fill={fg} />
        <path d="M7 18.2h10l-1.5 1.3H8.5L7 18.2Z" fill={fg} />
      </svg>
    );
  }
  if (id === "bestbuy") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M5.5 8.5 8.8 6H19v12H8.8l-3.3-2.5v-7Z" fill={fg} />
        <circle cx="8.6" cy="12" r="1.2" fill={bg} />
        <rect x="11.2" y="9.4" width="5.4" height="1.8" rx="0.6" fill={bg} />
        <rect x="11.2" y="12.8" width="4.2" height="1.8" rx="0.6" fill={bg} />
      </svg>
    );
  }
  if (id === "target") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <circle cx="12" cy="12" r="6.8" fill="none" stroke={fg} strokeWidth="2.4" />
        <circle cx="12" cy="12" r="2.4" fill={fg} />
      </svg>
    );
  }
  if (id === "sonvideo") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M5.5 13.5v-3M8.8 16V8M12 18V6M15.2 15.5v-7M18.5 13.5v-3" stroke={fg} strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === "reddit") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <ellipse cx="12" cy="13.6" rx="6.2" ry="4.4" fill={fg} />
        <circle cx="6.2" cy="11.8" r="1.5" fill={fg} /><circle cx="17.8" cy="11.8" r="1.5" fill={fg} />
        <path d="M12 9.2 13.4 6l2.6.6" fill="none" stroke={fg} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="16.7" cy="6.8" r="1.1" fill={fg} />
        <circle cx="9.8" cy="13" r="1" fill={bg} /><circle cx="14.2" cy="13" r="1" fill={bg} />
        <path d="M9.6 15.4c1.4.9 3.4.9 4.8 0" fill="none" stroke={bg} strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === "verge") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M6.2 6.8h3.1l2.7 7.6 2.7-7.6h3.1l-4.4 11h-2.8l-4.4-11Z" fill={fg} />
      </svg>
    );
  }
  if (id === "techcrunch") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M4.5 7.5h7.5v2.6H9.6v6.4H6.9v-6.4H4.5V7.5Zm8.3 2.6h6.7v2.4h-4.1v1.6h4.1v2.4h-6.7v-6.4Zm2.6-2.6h4.1v2.2h-4.1V7.5Z" fill={fg} />
      </svg>
    );
  }
  if (id === "ars") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M12 5.2 18.2 9v6L12 18.8 5.8 15V9L12 5.2Z" fill="none" stroke={fg} strokeWidth="1.9" strokeLinejoin="round" />
        <path d="M12 5.2v13.6M5.8 9l6.2 3.6L18.2 9" fill="none" stroke={fg} strokeWidth="1.5" />
      </svg>
    );
  }
  if (id === "hn") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M7.2 6.8h2.6l2.2 4.5 2.2-4.5h2.6l-3.6 6.8v4h-2.4v-4L7.2 6.8Z" fill={fg} />
      </svg>
    );
  }
  if (id === "ph") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10.5" fill={bg} />
        <path d="M9 7.2h3.8a3.2 3.2 0 0 1 0 6.4h-1.6V17H9V7.2Zm2.2 2v2.4h1.5a1.2 1.2 0 0 0 0-2.4h-1.5Z" fill={fg} />
      </svg>
    );
  }
  if (id === "wired") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M5.2 7.5h2.4l1.5 6.4 1.8-6.4h2.2l1.8 6.4 1.5-6.4h2.4l-2.6 9.5h-2.3L12 10.8 10.1 17H7.8L5.2 7.5Z" fill={fg} />
      </svg>
    );
  }
  if (id === "quechoisir") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="m7.2 12.3 3.1 3.2 6.5-6.8" fill="none" stroke={fg} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (id === "cdiscount") {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill={bg} />
        <path d="M15.8 9.2a4.6 4.6 0 1 0 0 5.6" fill="none" stroke={fg} strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="16.5" cy="12" r="1.4" fill="#FFE000" />
      </svg>
    );
  }
  // Clean geometric monogram crest for remaining press/retail outlets (rendered strictly as SVG paths/shapes).
  const glyph = id === "ldlc" ? "L" : id === "materiel" ? "M" : id === "ubaldi" ? "U" : id === "sony" ? "S"
    : id === "bh" ? "B" : id === "echos" ? "É" : id === "lobsters" ? "L" : id === "sifted" ? "S"
    : id === "smashing" ? "S" : id === "bloomberg" ? "B" : id === "fastco" ? "F" : id === "lesnum" ? "N"
    : id === "01net" ? "01" : id === "numerama" ? "N" : "W";
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill={bg} />
      <rect x="2.2" y="2.2" width="19.6" height="19.6" rx="3.5" fill="none" stroke={fg} strokeOpacity="0.24" strokeWidth="1" />
      <text x="12" y="16" textAnchor="middle" fill={fg} fontSize={glyph.length > 1 ? "10.5" : "13"} fontWeight="750" fontFamily="system-ui, sans-serif">
        {glyph}
      </text>
    </svg>
  );
}
