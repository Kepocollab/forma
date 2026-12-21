import type { ChromeFaviconKind, ChromeTabState } from "./desktopTypes";

export const CHROME_NEWTAB_URL = "chrome://newtab";
export const CHROME_DAILY_NOTES_URL = "chrome://daily-notes";

export const CHROME_WORD_COLORS = ["#4285F4", "#EA4335", "#FBBC04", "#34A853", "#4285F4", "#EA4335"] as const;

/** Chrome UI strings kept beside the site model so the component stays lean. */
export const CHROME_UI_COPY = {
  fr: {
    newTab: "Nouvel onglet", search: "Rechercher sur le Web",
    address: "Rechercher sur le Web ou saisir une URL",
    back: "Retour", forward: "Avancer", reload: "Recharger",
    bookmark: "Ajouter aux favoris", bookmarked: "Retirer des favoris",
    external: "Ouvrir dans le navigateur", favorites: "Favoris", shortcuts: "Raccourcis",
    closeTab: "Fermer l’onglet", loading: "Chargement",
    blockedTitle: "Ce site refuse l’affichage intégré",
    blockedBody: "restreint l’intégration de ses pages dans une frame (X-Frame-Options).",
    searchWiki: "Rechercher sur Wikipédia", openExternal: "Ouvrir dans un onglet externe",
    tryAnyway: "Essayer quand même", backToNotice: "Revenir au message",
  },
  en: {
    newTab: "New tab", search: "Search the web",
    address: "Search the web or type a URL",
    back: "Back", forward: "Forward", reload: "Reload",
    bookmark: "Bookmark this tab", bookmarked: "Remove bookmark",
    external: "Open in browser", favorites: "Bookmarks", shortcuts: "Shortcuts",
    closeTab: "Close tab", loading: "Loading",
    blockedTitle: "This site refuses to be embedded",
    blockedBody: "restricts embedding its pages in a frame (X-Frame-Options).",
    searchWiki: "Search Wikipedia", openExternal: "Open in an external tab",
    tryAnyway: "Try anyway", backToNotice: "Back to notice",
  },
} as const;

export interface ChromeBookmark {
  id: string;
  title: string;
  url: string;
  shortLabel: string;
  faviconKind: ChromeFaviconKind;
  color: string;
}

/** Hosts that are known to refuse being framed (`X-Frame-Options` / `frame-ancestors`). */
export const KNOWN_FRAME_BLOCKED_HOSTS = [
  "google.com", "github.com", "youtube.com", "x.com", "twitter.com", "facebook.com",
  "instagram.com", "linkedin.com", "reddit.com", "gmail.com", "mail.google.com",
  "notion.so", "figma.com", "chatgpt.com", "openai.com",
] as const;

type Lang = "fr" | "en";
interface Localized { fr: string; en: string }

interface BookmarkSeed {
  id: string;
  title: Localized;
  shortLabel: Localized;
  url: Localized;
  faviconKind: ChromeFaviconKind;
  color: string;
}

const OSM_PARIS = "https://www.openstreetmap.org/export/embed.html?bbox=2.26%2C48.815%2C2.415%2C48.902&layer=mapnik";

const BOOKMARK_SEEDS = [
  {
    id: "daily-notes", title: { fr: "Carnet du jour", en: "Daily Notes" }, shortLabel: { fr: "Carnet du jour", en: "Daily Notes" },
    url: { fr: CHROME_DAILY_NOTES_URL, en: CHROME_DAILY_NOTES_URL }, faviconKind: "docs", color: "#B45309",
  },
  {
    id: "wikipedia", title: { fr: "Wikipédia", en: "Wikipédia (FR)" }, shortLabel: { fr: "Wikipédia", en: "Wikipédia" },
    url: { fr: "https://fr.wikipedia.org/wiki/Wikip%C3%A9dia:Accueil_principal", en: "https://fr.wikipedia.org/wiki/Wikip%C3%A9dia:Accueil_principal" },
    faviconKind: "wiki", color: "#3F6285",
  },
  {
    id: "wikipedia-en", title: { fr: "Wikipedia (EN)", en: "Wikipedia" }, shortLabel: { fr: "Wikipedia", en: "Wikipedia" },
    url: { fr: "https://en.wikipedia.org/wiki/Main_Page", en: "https://en.wikipedia.org/wiki/Main_Page" },
    faviconKind: "wiki", color: "#2F566E",
  },
  {
    id: "openstreetmap", title: { fr: "OpenStreetMap · Paris", en: "OpenStreetMap · Paris" }, shortLabel: { fr: "OpenStreetMap", en: "OpenStreetMap" },
    url: { fr: OSM_PARIS, en: OSM_PARIS }, faviconKind: "map", color: "#4F7A52",
  },
  {
    id: "wiktionary", title: { fr: "Wiktionnaire", en: "Wiktionary" }, shortLabel: { fr: "Wiktionnaire", en: "Wiktionary" },
    url: {
      fr: "https://fr.wiktionary.org/wiki/Wiktionnaire:Page_d%E2%80%99accueil",
      en: "https://en.wiktionary.org/wiki/Wiktionary:Main_Page",
    },
    faviconKind: "docs", color: "#A9641E",
  },
  {
    id: "wikibooks", title: { fr: "Wikilivres", en: "Wikibooks" }, shortLabel: { fr: "Wikilivres", en: "Wikibooks" },
    url: { fr: "https://fr.wikibooks.org/wiki/Accueil", en: "https://en.wikibooks.org/wiki/Main_Page" },
    faviconKind: "docs", color: "#2E6B5E",
  },
  {
    id: "example", title: { fr: "Example Domain", en: "Example Domain" }, shortLabel: { fr: "Example", en: "Example" },
    url: { fr: "https://example.com", en: "https://example.com" }, faviconKind: "web", color: "#1E5A78",
  },
] as const satisfies readonly BookmarkSeed[];

function toBookmark(seed: BookmarkSeed, lang: Lang): ChromeBookmark {
  return {
    id: seed.id,
    title: seed.title[lang],
    shortLabel: seed.shortLabel[lang],
    url: seed.url[lang],
    faviconKind: seed.faviconKind,
    color: seed.color,
  };
}

const FR_BOOKMARKS: readonly ChromeBookmark[] = BOOKMARK_SEEDS.map((seed) => toBookmark(seed, "fr"));
const EN_BOOKMARKS: readonly ChromeBookmark[] = [
  toBookmark(BOOKMARK_SEEDS[0], "en"),
  toBookmark(BOOKMARK_SEEDS[2], "en"),
  toBookmark(BOOKMARK_SEEDS[1], "en"),
  ...BOOKMARK_SEEDS.slice(3).map((seed) => toBookmark(seed, "en")),
];

export const CHROME_BOOKMARKS: readonly ChromeBookmark[] = FR_BOOKMARKS;

export function chromeBookmarks(lang: Lang): readonly ChromeBookmark[] {
  return lang === "fr" ? FR_BOOKMARKS : EN_BOOKMARKS;
}

const DOMAIN_PATTERN = /^(?:[\w-]+\.)+[a-z]{2,}(?::\d{2,5})?(?:[/?#]\S*)?$/i;
const LOCAL_PATTERN = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3})(?::\d{2,5})?(?:[/?#]\S*)?$/i;
const UNSAFE_PATTERN = /^(?:javascript|data|vbscript|file|blob):/i;
const WEB_SEARCH_URL = "https://duckduckgo.com/?q=";
const DIRECT_SHORTCUTS: Readonly<Record<string, string>> = {
  youtube: "https://www.youtube.com",
  github: "https://github.com",
  gmail: "https://mail.google.com",
  google: "https://www.google.com",
  reddit: "https://www.reddit.com",
  x: "https://x.com",
  twitter: "https://x.com",
  wikipedia: "https://fr.wikipedia.org",
  "wikipédia": "https://fr.wikipedia.org",
  maps: "https://www.openstreetmap.org",
  openstreetmap: "https://www.openstreetmap.org",
  figma: "https://www.figma.com",
  notion: "https://www.notion.so",
  chatgpt: "https://chatgpt.com",
  claude: "https://claude.ai",
  drive: "https://drive.google.com",
  calendar: "https://calendar.google.com",
  twitch: "https://www.twitch.tv",
  spotify: "https://open.spotify.com",
  linkedin: "https://www.linkedin.com",
  instagram: "https://www.instagram.com",
  vercel: "https://vercel.com",
};

function decode(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

function looksLikeAddress(input: string): boolean {
  return /^https?:\/\//i.test(input) || /^\/\//.test(input) || DOMAIN_PATTERN.test(input) || LOCAL_PATTERN.test(input);
}

function normalizeHttpUrl(input: string): string | null {
  if (!input || UNSAFE_PATTERN.test(input)) return null;
  const normalized = /^(?:https?:)?\/\//i.test(input) ? input.replace(/^\/\//, "https://") : `https://${input}`;
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function directShortcutUrl(input: string, lang: Lang): string | null {
  const key = input.toLowerCase().replace(/\/+$/, "");
  const hit = Object.hasOwn(DIRECT_SHORTCUTS, key) ? DIRECT_SHORTCUTS[key] ?? null : null;
  return hit === "https://fr.wikipedia.org" && lang === "en" ? "https://en.wikipedia.org" : hit;
}

export function wikipediaSearchUrl(query: string, lang: Lang): string {
  return `https://${lang}.wikipedia.org/w/index.php?search=${encodeURIComponent(query)}`;
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function isLikelyFrameBlocked(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return KNOWN_FRAME_BLOCKED_HOSTS.some((blocked) => hostMatches(host, blocked));
  } catch {
    return false;
  }
}

export function detectFaviconKind(url: string): ChromeFaviconKind {
  if (url === CHROME_DAILY_NOTES_URL) return "docs";
  if (!url || url === CHROME_NEWTAB_URL || url.startsWith("chrome://")) return "newtab";
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (hostMatches(host, "wikipedia.org")) return "wiki";
    if (hostMatches(host, "openstreetmap.org")) return "map";
    if (hostMatches(host, "wiktionary.org") || hostMatches(host, "wikibooks.org")) return "docs";
    return "web";
  } catch {
    return "web";
  }
}

export function deriveTabTitle(url: string, lang: Lang): string {
  if (url === CHROME_DAILY_NOTES_URL) return lang === "fr" ? "Carnet du jour" : "Daily Notes";
  if (!url || url === CHROME_NEWTAB_URL || url.startsWith("chrome://")) {
    return lang === "fr" ? "Nouvel onglet" : "New tab";
  }
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    const query = hostMatches(host, "duckduckgo.com") ? parsed.searchParams.get("q") : parsed.searchParams.get("search");
    if (query && (hostMatches(host, "wikipedia.org") || hostMatches(host, "duckduckgo.com"))) return lang === "fr" ? `Recherche : ${query}` : `Search: ${query}`;
    const article = parsed.pathname.split("/wiki/")[1];
    if (article && hostMatches(host, "wikipedia.org")) return decode(article).replace(/_/g, " ");
    if (hostMatches(host, "wiktionary.org")) return lang === "fr" ? "Wiktionnaire" : "Wiktionary";
    if (hostMatches(host, "wikibooks.org")) return lang === "fr" ? "Wikilivres" : "Wikibooks";
    if (hostMatches(host, "openstreetmap.org")) return "OpenStreetMap";
    if (host === "example.com") return "Example Domain";
    return host || url;
  } catch {
    return url;
  }
}

export function formatAddressDisplay(url: string): string {
  if (url === CHROME_DAILY_NOTES_URL) return "daily-notes";
  if (!url || url === CHROME_NEWTAB_URL || url.startsWith("chrome://")) return "";
  return decode(url.replace(/^https?:\/\//i, "").replace(/\/$/, ""));
}

export function resolveOmniboxInput(raw: string, lang: Lang): { url: string; title: string; faviconKind: ChromeFaviconKind } {
  const input = raw.trim();
  const normalized = input.replace(/\/+$/, "").toLowerCase();
  if (normalized === CHROME_DAILY_NOTES_URL || normalized === "daily-notes" || normalized === "carnet-jour") {
    return { url: CHROME_DAILY_NOTES_URL, title: deriveTabTitle(CHROME_DAILY_NOTES_URL, lang), faviconKind: "docs" };
  }
  if (!input || normalized === CHROME_NEWTAB_URL) {
    return { url: CHROME_NEWTAB_URL, title: deriveTabTitle(CHROME_NEWTAB_URL, lang), faviconKind: "newtab" };
  }
  const direct = !UNSAFE_PATTERN.test(input) && looksLikeAddress(input) ? normalizeHttpUrl(input) : null;
  const shortcut = direct ? null : directShortcutUrl(input, lang);
  const url = direct ?? shortcut ?? `${WEB_SEARCH_URL}${encodeURIComponent(input)}`;
  return { url, title: deriveTabTitle(url, lang), faviconKind: detectFaviconKind(url) };
}

let chromeTabSeq = 0;

export function isLiveChromeUrl(url: string): boolean {
  return url !== CHROME_NEWTAB_URL && url !== CHROME_DAILY_NOTES_URL && !isLikelyFrameBlocked(url);
}

export function resolveChromeTarget(raw: string, lang: Lang): { url: string; title: string; faviconKind: ChromeFaviconKind } {
  if (raw === CHROME_DAILY_NOTES_URL) return { url: CHROME_DAILY_NOTES_URL, title: deriveTabTitle(CHROME_DAILY_NOTES_URL, lang), faviconKind: "docs" };
  return raw === CHROME_NEWTAB_URL
    ? { url: CHROME_NEWTAB_URL, title: deriveTabTitle(CHROME_NEWTAB_URL, lang), faviconKind: "newtab" }
    : resolveOmniboxInput(raw, lang);
}

export function createChromeTab(lang: Lang, raw = CHROME_NEWTAB_URL, title?: string): ChromeTabState {
  const target = resolveChromeTarget(raw, lang);
  chromeTabSeq += 1;
  return {
    id: `chrome-tab-${chromeTabSeq}`, title: title ?? target.title, url: target.url,
    history: [target.url], historyIndex: 0, loading: isLiveChromeUrl(target.url), faviconKind: target.faviconKind,
  };
}

export function navigateChromeTab(tab: ChromeTabState, raw: string, lang: Lang, title?: string): ChromeTabState {
  const target = resolveChromeTarget(raw, lang);
  const same = target.url === tab.url;
  const history = same ? tab.history : [...tab.history.slice(0, tab.historyIndex + 1), target.url];
  return {
    ...tab, title: title ?? target.title, url: target.url, faviconKind: target.faviconKind,
    history, historyIndex: same ? tab.historyIndex : history.length - 1, loading: isLiveChromeUrl(target.url),
  };
}

export function chromeHistoryMeta(url: string, lang: Lang): { title: string; faviconKind: ChromeFaviconKind } {
  return { title: deriveTabTitle(url, lang), faviconKind: detectFaviconKind(url) };
}
