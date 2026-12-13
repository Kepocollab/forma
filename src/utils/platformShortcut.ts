export interface ShortcutSpec {
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
  key: string;
}

interface NavigatorLike {
  platform?: string;
  userAgent?: string;
  userAgentData?: { platform?: string };
}

/** Detects Apple platforms (macOS / iPadOS / iOS) without throwing in SSR or Node tests. */
export function isApplePlatform(nav?: NavigatorLike | null): boolean {
  const target =
    nav === undefined ? (typeof navigator !== "undefined" ? (navigator as NavigatorLike) : null) : nav;
  if (!target) return false;
  const uaPlatform = target.userAgentData?.platform;
  if (typeof uaPlatform === "string" && uaPlatform.length > 0) {
    return /mac|ios|iphone|ipad|ipod/i.test(uaPlatform);
  }
  const raw = `${target.platform ?? ""} ${target.userAgent ?? ""}`;
  return /mac|iphone|ipad|ipod/i.test(raw);
}

/** Formats keyboard shortcuts natively: `⌘⇧K` / `⌘Z` on Apple vs `Ctrl+Shift+K` / `Ctrl+Z` on Windows/Linux. */
export function formatShortcut(spec: ShortcutSpec, apple = isApplePlatform()): string {
  const key = spec.key.length === 1 ? spec.key.toUpperCase() : spec.key;
  if (apple) {
    return `${spec.mod ? "⌘" : ""}${spec.alt ? "⌥" : ""}${spec.shift ? "⇧" : ""}${key}`;
  }
  const parts: string[] = [];
  if (spec.mod) parts.push("Ctrl");
  if (spec.alt) parts.push("Alt");
  if (spec.shift) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}
