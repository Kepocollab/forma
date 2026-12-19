/* Forma × Monid — types partagés, parseurs tolérants et géométrie de courbe lissée. */

export type MonidLang = "fr" | "en";
export type MonidPlatform = "TikTok" | "YouTube" | "X";
export type ReviewFilter = "all" | "pro" | "con";

export interface TrendVideo { readonly url: string; readonly thumb?: string; readonly author?: string; readonly snippet?: string; readonly tone: number; }
export interface TrendTopic { readonly label: string; readonly volume: string; readonly growth: string; readonly curve: readonly number[]; readonly videos: readonly TrendVideo[]; }
export interface TrendSeries { readonly platform: "TikTok" | "YouTube" | "X"; readonly metric: string; readonly delta: string; readonly points: readonly number[]; readonly topics: readonly TrendTopic[]; }
export interface ReviewPoint { readonly text: string; readonly source: string; readonly url?: string; readonly kind: "pro" | "con"; }
export interface SignalMetric { readonly label: string; readonly value: string; }
export interface SignalFinding { readonly id: string; readonly title: string; readonly detail: string; readonly source: string; readonly url?: string; }

export const MONID_PLATFORMS: readonly MonidPlatform[] = ["TikTok", "YouTube", "X"];
const DEFAULT_CURVE: readonly number[] = [18, 26, 40, 52, 68, 88];
const clampUnit = (v: number): number => Math.min(1, Math.max(0, v));

export function safeHttpUrl(raw?: string): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch { return null; }
}

/** Découpe les lignes OpenUI Lang `"a|b|c"` en cellules nettoyées (lignes vides retirées). */
export function parsePipes(items: readonly string[]): readonly (readonly string[])[] {
  return items.map((line) => line.split("|").map((cell) => cell.trim())).filter((cells) => cells.some((cell) => cell.length > 0));
}

export function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string" || !raw.trim().startsWith("{")) return null;
  try { const parsed: unknown = JSON.parse(raw); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null; } catch { return null; }
}

function parseCurve(raw: string, fallback: readonly number[]): readonly number[] {
  const nums = raw.split(/[,;\s]+/).map((part) => Number.parseFloat(part.replace(",", "."))).filter((n) => Number.isFinite(n));
  return nums.length >= 2 ? nums.slice(0, 12) : fallback;
}

export const DEFAULT_TRENDS: Record<MonidLang, readonly string[]> = {
  fr: ["TikTok|Design génératif|2,4 M vues|+128 %|18,26,40,52,68,88", "TikTok|Prototypage IA|1,1 M vues|+64 %|12,22,30,36,50,62", "TikTok|Voix & interfaces|840 k vues|+41 %|10,16,24,38,44,54", "YouTube|Ateliers OpenUI|410 k vues|+52 %|20,24,34,46,48,72", "YouTube|Tests de modèles|260 k vues|+33 %|14,20,26,30,42,50", "YouTube|Coulisses studio|190 k vues|+19 %|12,16,20,28,34,40",
    "X|Fil IA & design|96 k vues|+87 %|10,18,36,30,52,76", "X|Débats open source|54 k vues|+38 %|8,14,22,20,34,48", "X|Sorties d’outils|31 k vues|+22 %|6,10,18,24,30,36"],
  en: ["TikTok|Generative design|2.4M views|+128 %|18,26,40,52,68,88", "TikTok|AI prototyping|1.1M views|+64 %|12,22,30,36,50,62", "TikTok|Voice & interfaces|840k views|+41 %|10,16,24,38,44,54", "YouTube|OpenUI workshops|410k views|+52 %|20,24,34,46,48,72", "YouTube|Model reviews|260k views|+33 %|14,20,26,30,42,50", "YouTube|Studio diaries|190k views|+19 %|12,16,20,28,34,40",
    "X|AI & design thread|96k views|+87 %|10,18,36,30,52,76", "X|Open source debate|54k views|+38 %|8,14,22,20,34,48", "X|Tool launches|31k views|+22 %|6,10,18,24,30,36"],
};

function platformVideoUrl(platform: MonidPlatform, query: string): string {
  const q = encodeURIComponent(query);
  if (platform === "TikTok") return `https://www.tiktok.com/search?q=${q}`;
  if (platform === "YouTube") return `https://www.youtube.com/results?search_query=${q}`;
  return `https://x.com/search?q=${q}`;
}

function parseTrendVideos(raw: string | undefined, platform: MonidPlatform, label: string, fr: boolean): readonly TrendVideo[] {
  const parsed: TrendVideo[] = [];
  for (const chunk of (raw ?? "").split(";")) {
    const [urlRaw, secondRaw, thirdRaw] = chunk.split("~");
    const url = safeHttpUrl(urlRaw);
    if (!url) continue;
    const thumb = safeHttpUrl(secondRaw);
    const author = !thumb && secondRaw?.trim() ? secondRaw.trim() : undefined;
    const snippet = thirdRaw?.trim() || undefined;
    parsed.push({ url, ...(thumb?.startsWith("https://") ? { thumb } : {}), ...(author ? { author } : {}), ...(snippet ? { snippet } : {}), tone: parsed.length % 4 });
    if (parsed.length >= 4) break;
  }
  if (parsed.length > 0) return parsed;
  if (platform === "X") {
    const handles = ["@design_lab", "@atelier_ai"];
    const lines = fr
      ? [`Fil tendance sur ${label} — retours en direct.`, `Démo rapide autour de ${label}.`]
      : [`Trending thread on ${label} — live takeaways.`, `Quick demo around ${label}.`];
    return handles.map((author, i) => ({ url: platformVideoUrl("X", label), author, snippet: lines[i]!, tone: i }));
  }
  const suffixes = fr ? ["", " tuto", " viral"] : ["", " tutorial", " trending"];
  return suffixes.map((suffix, i) => ({ url: platformVideoUrl(platform, `${label}${suffix}`), tone: i }));
}

export function parseTrendEntries(rows: readonly (readonly string[])[], platform: MonidPlatform, seedRows: readonly (readonly string[])[], lang: MonidLang): readonly TrendTopic[] {
  const fr = lang !== "en";
  return rows.map((r, i) => {
    const label = r[1] || seedRows[i]?.[1] || (fr ? "Sujet" : "Topic");
    return {
      label, volume: r[2] || seedRows[i]?.[2] || "—", growth: r[3] || seedRows[i]?.[3] || "+0 %",
      curve: parseCurve(r[4] ?? "", parseCurve(seedRows[i]?.[4] ?? "", DEFAULT_CURVE)),
      videos: parseTrendVideos(r[5], platform, label, fr),
    };
  });
}

export function buildTrendSeries(entries: readonly string[], lang: MonidLang): Record<MonidPlatform, TrendSeries> {
  const fr = lang !== "en";
  const ownRows = parsePipes(entries), seedRows = parsePipes(DEFAULT_TRENDS[lang]);
  const make = (platform: MonidPlatform, metric: string): TrendSeries => {
    const own = ownRows.filter((r) => (r[0] ?? "").toLowerCase() === platform.toLowerCase());
    const seed = seedRows.filter((r) => (r[0] ?? "").toLowerCase() === platform.toLowerCase());
    const rows = (own.length > 0 ? own : seed).slice(0, 3);
    const topics = parseTrendEntries(rows, platform, seed, lang);
    return { platform, metric, delta: topics[0]?.growth ?? "+0 %", points: topics[0]?.curve ?? DEFAULT_CURVE, topics };
  };
  const views = fr ? "Vues · 7 j" : "Views · 7d";
  return { TikTok: make("TikTok", views), YouTube: make("YouTube", views), X: make("X", fr ? "Impressions · 7 j" : "Impressions · 7d") };
}

const REVIEW_SEEDS: Record<MonidLang, Record<"pro" | "con", readonly string[]>> = {
  fr: { pro: ["Réduction de bruit de référence|Les Numériques|https://www.lesnumeriques.com/", "Autonomie 30 h réelles|01net|https://www.01net.com/", "Confort léger 250 g|Trusted Reviews|https://www.trustedreviews.com/"], con: ["Prix élevé à 399 €|Que Choisir|https://www.quechoisir.org/", "Microphone perfectible en appel|Numerama|https://www.numerama.com/", "Pas de charge rapide|The Verge|https://www.theverge.com/"] },
  en: { pro: ["Reference noise cancelling|The Verge|https://www.theverge.com/", "Real 30-hour battery|01net|https://www.01net.com/", "Light 250 g comfort|Trusted Reviews|https://www.trustedreviews.com/"], con: ["Steep $399 price|Which?|https://www.which.co.uk/", "Middling call microphone|Wired|https://www.wired.com/", "No fast charging|Engadget|https://www.engadget.com/"] },
};

export function buildReviewPoints(raw: readonly string[], kind: "pro" | "con", lang: MonidLang): readonly ReviewPoint[] {
  const rows = parsePipes(raw);
  const source = rows.length > 0 ? rows : parsePipes(REVIEW_SEEDS[lang][kind]);
  return source.slice(0, 6).map((cells) => {
    const url = safeHttpUrl(cells[2]);
    return { text: cells[0] || (lang === "en" ? "Untitled note" : "Point sans titre"), source: cells[1] || (lang === "en" ? "Local preview" : "Aperçu local"), ...(url ? { url } : {}), kind };
  });
}

export interface ProductOffer { readonly store: string; readonly price: string; readonly url: string; }

const OFFER_SEEDS: Record<MonidLang, readonly string[]> = {
  fr: ["Fnac|319 €|https://www.fnac.com/SearchResult/ResultList.aspx?Search={q}", "Amazon|329 €|https://www.amazon.fr/s?k={q}", "Boulanger|349 €|https://www.boulanger.com/resultats?tr={q}"],
  en: ["Amazon|$329|https://www.amazon.com/s?k={q}", "Best Buy|$349|https://www.bestbuy.com/site/searchpage.jsp?st={q}", "B&H|$359|https://www.bhphotovideo.com/c/search?q={q}"],
};

export function buildProductOffers(raw: readonly string[], subject: string, lang: MonidLang): readonly ProductOffer[] {
  const parsed: ProductOffer[] = [];
  for (const cells of parsePipes(raw)) {
    const store = cells[0] ?? "", url = safeHttpUrl(cells[2]);
    if (!store || !url) continue;
    parsed.push({ store, price: cells[1] || "—", url });
    if (parsed.length >= 3) break;
  }
  if (parsed.length > 0) return parsed;
  const q = encodeURIComponent(subject.trim() || "Sony WH-1000XM5").replace(/%20/g, "+");
  return parsePipes(OFFER_SEEDS[lang]).flatMap((cells) => {
    const url = safeHttpUrl(cells[2]?.replace("{q}", q));
    return cells[0] && url ? [{ store: cells[0], price: cells[1] || "—", url }] : [];
  });
}

const SIGNAL_METRIC_SEEDS: Record<MonidLang, readonly string[]> = {
  fr: ["Volume de recherche|48,2 k", "Croissance 30 j|+26 %", "Sources suivies|14"],
  en: ["Search volume|48.2k", "30-day growth|+26%", "Tracked sources|14"],
};

export function buildSignalMetrics(raw: readonly string[], lang: MonidLang): readonly SignalMetric[] {
  const own = parsePipes(raw).slice(0, 3), seeds = parsePipes(SIGNAL_METRIC_SEEDS[lang]);
  const hasOwn = own.length > 0;
  const rows = (hasOwn ? own : seeds).slice(0, 3);
  const defaultLabel = lang === "en" ? "Signal" : "Repère";
  return rows.map((cells, i) => ({
    label: cells[0] || (hasOwn ? defaultLabel : seeds[i]?.[0] || defaultLabel),
    value: cells[1] || (hasOwn ? "—" : seeds[i]?.[1] || "—"),
  }));
}

const SIGNAL_FINDING_SEEDS: Record<MonidLang, readonly string[]> = {
  fr: ["Interfaces génératives : adoption record|Les recherches liées aux interfaces composables progressent de 34 % en trente jours, portées par les outils de prototypage.|Aperçu local|", "Accessibilité : critère d’achat|Les composants lisibles et pilotables au clavier pèsent désormais dans les comparaisons d’outils web.|W3C|https://www.w3.org/",
    "Le local-first rassure|Les équipes préfèrent les données conservées sur l’appareil et les exports portables aux comptes obligatoires.|A List Apart|https://alistapart.com/"],
  en: ["Generative interfaces go mainstream|Searches for composable UI patterns rose 34% in thirty days, led by prototyping tools and live workspaces.|Local preview|", "Accessibility becomes a buying criterion|Legible, keyboard-ready components now tip web tool comparisons and procurement checklists.|W3C|https://www.w3.org/",
    "Local-first builds trust|Teams favor on-device data and portable exports over mandatory accounts and opaque cloud sync.|A List Apart|https://alistapart.com/"],
};

export function buildSignalFindings(raw: readonly string[], lang: MonidLang): readonly SignalFinding[] {
  const rows = parsePipes(raw);
  const source = rows.length > 0 ? rows : parsePipes(SIGNAL_FINDING_SEEDS[lang]);
  return source.slice(0, 5).map((cells, i) => {
    const url = safeHttpUrl(cells[3]);
    return { id: `finding-${i}`, title: cells[0] || (lang === "en" ? "Untitled signal" : "Signal sans titre"), detail: cells[1] || (lang === "en" ? "No detail provided." : "Aucun détail fourni."), source: cells[2] || (lang === "en" ? "Local preview" : "Aperçu local"), ...(url ? { url } : {}) };
  });
}

/** Courbe lissée Catmull-Rom → Bézier cubique + aire fermée, coordonnées dans le viewBox. */
export function buildSmoothAreaPath(
  points: readonly number[], w: number, h: number, padX: number, padY: number,
): { line: string; area: string; coords: readonly { x: number; y: number }[] } {
  const list = points.length > 0 ? points : [0, 1];
  const min = Math.min(...list), max = Math.max(...list), span = max - min || 1;
  const innerW = Math.max(1, w - padX * 2), innerH = Math.max(1, h - padY * 2);
  const coords = list.map((v, i) => ({ x: padX + (list.length === 1 ? 0.5 : i / (list.length - 1)) * innerW, y: padY + (1 - (v - min) / span) * innerH }));
  const r = (n: number): string => n.toFixed(1);
  const first = coords[0]!, last = coords[coords.length - 1]!;
  let line = `M ${r(first.x)} ${r(first.y)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i - 1] ?? coords[i]!, p1 = coords[i]!, p2 = coords[i + 1]!, p3 = coords[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
    line += ` C ${r(c1x)} ${r(c1y)}, ${r(c2x)} ${r(c2y)}, ${r(p2.x)} ${r(p2.y)}`;
  }
  return { line, area: `${line} L ${r(last.x)} ${r(h)} L ${r(first.x)} ${r(h)} Z`, coords };
}

/** Échantillonne la courbe Hermite aux coordonnées du viewBox pour le scrub 120 Hz. */
export function sampleCurvePoint(
  points: readonly number[], ratio: number, w: number, h: number, padX: number, padY: number,
): { x: number; y: number; value: number } {
  const n = points.length;
  if (n === 0) return { x: padX, y: h / 2, value: 0 };
  const min = Math.min(...points), max = Math.max(...points), span = max - min || 1;
  const pos = clampUnit(ratio) * (n - 1);
  const i = Math.min(Math.max(0, Math.floor(pos)), Math.max(0, n - 2));
  const t = n > 1 ? clampUnit(pos - i) : 0, t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  const p0 = points[Math.max(0, i - 1)] ?? min, p1 = points[i] ?? min, p2 = points[i + 1] ?? p1, p3 = points[Math.min(n - 1, i + 2)] ?? p2;
  const value = h00 * p1 + h10 * ((p2 - p0) / 2) + h01 * p2 + h11 * ((p3 - p1) / 2);
  const x = padX + (n === 1 ? 0.5 : clampUnit(pos / (n - 1))) * (w - padX * 2);
  return { x, y: padY + (1 - (value - min) / span) * (h - padY * 2), value };
}
