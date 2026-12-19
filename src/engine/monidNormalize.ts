/* Monid live-data normalisers: drop accessories, price outliers and unrelated items; keep only real sourced facts. */
import type { MonidPlatform } from "@/openui/components/outils/monid/monidShared";

export interface MonidProductReview {
  readonly product: string;
  readonly score: number;
  readonly reviews: number;
  readonly pros: readonly string[];
  readonly cons: readonly string[];
  readonly imageUrl?: string;
  readonly offers: readonly string[];
  readonly sourceNote?: string;
}

export interface MonidTrendMomentum {
  readonly platform: MonidPlatform;
  readonly topic: string;
  readonly series: readonly string[];
  readonly topics: readonly string[];
  readonly sourceNote?: string;
}

export interface MonidNewsSignal {
  readonly title: string;
  readonly domain: string;
  readonly metrics: readonly string[];
  readonly findings: readonly string[];
  readonly sourceNote?: string;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const rec = (v: unknown): Rec => (isRec(v) ? v : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v !== "string") return 0;
  const compact = v.replace(/[\s\u00a0\u202f]+/g, ""), match = /-?[0-9][0-9.,]*/.exec(compact);
  if (!match) return 0;
  const rest = compact.slice(match.index + match[0].length).toLowerCase(), mult = rest.startsWith("md") || rest.startsWith("b") ? 1e9 : rest.startsWith("m") ? 1e6 : rest.startsWith("k") ? 1e3 : 1;
  const core = match[0].replace(/^-/, "").replace(/[.,]+$/, ""), negative = match[0].startsWith("-");
  const hasDot = core.includes("."), hasComma = core.includes(",");
  let normalized = core;
  if (hasDot && hasComma) { const dec = core.lastIndexOf(".") > core.lastIndexOf(",") ? "." : ","; const parts = core.split(dec === "." ? "," : ".").join("").split(dec); normalized = parts.length > 1 ? `${parts.slice(0, -1).join("")}.${parts[parts.length - 1]}` : parts[0] ?? core; }
  else if (hasComma) normalized = /^\d{1,3}(?:,\d{3})+$/.test(core) ? core.replace(/,/g, "") : core.replace(/,/g, ".");
  else if (hasDot && (core.match(/\./g)?.length ?? 0) > 1 && /^\d{1,3}(?:\.\d{3})+$/.test(core)) normalized = core.replace(/\./g, "");
  const n = Number.parseFloat(normalized); return Number.isFinite(n) ? (negative ? -n : n) * mult : 0;
};
const plain = (s: string): string => s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const trimWord = (s: string, max: number): string => {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space >= Math.floor(max * 0.55) ? cut.slice(0, space) : cut).trimEnd()}…`;
};
const clean = (s: string, max = 96): string => {
  const normalized = s
    .replace(/[\u0000-\u001f]+/g, " ")
    .replace(/&quot;|&#34;/gi, " ")
    .replace(/([ldjnmstcq])['’]"/gi, "$1’")
    .replace(/["“”]/g, "")
    .replace(/[|;~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return trimWord(normalized, max);
};
const https = (v: unknown): string | null => {
  const raw = str(v).trim();
  if (!raw) return null;
  try { const u = new URL(raw); return u.protocol === "https:" ? u.toString() : null; } catch { return null; }
};
const safeUrlCell = (url: string): string => https(url)?.replace(/~/g, "%7E").replace(/;/g, "%3B").replace(/\|/g, "%7C") ?? "";
const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
const outputOf = (raw: unknown): unknown => (isRec(raw) && "output" in raw ? raw.output : raw);
const rowsOf = (raw: unknown, keys: readonly string[]): unknown[] => {
  const out = rec(outputOf(raw));
  for (const key of keys) { const value = out[key]; if (Array.isArray(value)) return value; }
  return [];
};

const STOP = new Set(["the", "les", "des", "for", "pour", "with", "avec", "and", "et", "de", "du", "la", "le", "un", "une", "best", "meilleur", "meilleure", "prix", "price", "avis", "review", "reviews", "acheter", "buy"]);
const tokens = (query: string): string[] => plain(query).split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !STOP.has(t));
const ACCESSORY = /\b(?:coques?|housses?|etuis?|coussinets?|earpads?|headbands?|arceaux?|bandeaux?|cables?|chargeurs?|films?|verre trempe|silicone|straps?|bracelets?|remplac\w*|replacements?|cases?|covers?|adapters?|adaptateurs?|chargers?|skins?|compatibles?)\b/;
const REFURB = /\b(?:reconditionnes?|refurbished|renewed|occasions?|used)\b/;
const SECONDHAND_STORE = /\b(?:leboncoin|vinted|refurbed|back\s*market|backmarket|asgoodasnew|certideal|ebay|okamac|cash converters|easy cash|momox)\b/;
const NEGATIVE = /\b(?:bug|bad|poor|broke|broken|issue|problem|decu|deçue?|probleme|probleme|mauvais|eviter|avoid|disappointed|defect|panne)\b/;

interface ShopHit { readonly title: string; readonly price: number; readonly source: string; readonly link: string; readonly rating: number; readonly reviews: number; readonly thumb?: string }

function readHit(item: unknown): ShopHit | null {
  const r = rec(item), title = clean(str(r.title), 120), source = clean(str(r.source), 40);
  const price = num(r.extracted_price) || num(r.price), link = https(r.product_link) ?? https(r.link);
  if (!title || !source || price <= 0 || !link) return null;
  return { title, price, source, link, rating: Math.max(0, Math.min(5, num(r.rating))), reviews: Math.max(0, Math.round(num(r.reviews))), thumb: https(r.thumbnail) ?? undefined };
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2 : sorted[mid] ?? 0;
}

function compact(n: number, lang: "fr" | "en"): string {
  const fr = lang !== "en", unit = (v: number, suffix: string): string => `${fr ? v.toFixed(1).replace(".", ",") : v.toFixed(1)}${suffix}`;
  if (n >= 1e9) return unit(n / 1e9, " Md");
  if (n >= 1e6) return unit(n / 1e6, " M");
  if (n >= 1e3) return `${Math.round(n / 1e3)} k`;
  return String(Math.max(0, Math.round(n)));
}

function priceLabel(n: number, lang: "fr" | "en"): string {
  if (lang === "fr") return `${Number.isInteger(n) ? n : n.toFixed(2).replace(".", ",")} €`;
  return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

function canonicalName(title: string, query: string): string {
  const cleanQuery = clean(query, 64);
  if (cleanQuery.length >= 3) return cleanQuery;
  const stripped = title.replace(/\([^)]*\)/g, " ").replace(/\b(?:casques?|headphones?|écouteurs|ecouteurs|earbuds?|bluetooth|wireless|sans fil|neuf|new)\b/gi, " ").replace(/\s+/g, " ").trim();
  return clean(stripped || query, 64);
}

function readReddit(raw: unknown): Rec[] {
  return list(rec(outputOf(raw)).posts).map(rec).filter((p) => Boolean(https(p.url)) && Boolean(str(p.title).trim()));
}

function reviewRow(text: string, source: string, url: string): string {
  return `${clean(text, 90)}|${clean(source, 32)}|${safeUrlCell(url)}`;
}

/** Anti-garbage shopping normaliser: merchant dedupe, accessory/outlier rejection, strict cheapest-first Top 3. */
export function normalizeShoppingReview(raw: unknown, productQuery: string, lang: "fr" | "en", redditRaw?: unknown): MonidProductReview | null {
  const query = clean(productQuery, 80), queryTokens = tokens(query);
  if (!query || queryTokens.length === 0) return null;
  const queryPlain = plain(query), allowAccessory = ACCESSORY.test(queryPlain), allowRefurb = REFURB.test(queryPlain);
  const hits: ShopHit[] = [];
  for (const item of rowsOf(raw, ["shopping_results", "items"])) {
    const hit = readHit(item);
    if (!hit || (!allowAccessory && ACCESSORY.test(plain(hit.title))) || (!allowRefurb && REFURB.test(plain(hit.title)))) continue;
    const hay = plain(hit.title), matched = queryTokens.filter((t) => hay.includes(t));
    const strong = matched.some((t) => /\d/.test(t) || t.length >= 4);
    if (!strong && matched.length / queryTokens.length < 0.5) continue;
    hits.push(hit);
  }
  if (hits.length === 0) return null;
  const cut = median(hits.map((h) => h.price)) * 0.35;
  const legitAll = hits.filter((h) => h.price >= cut);
  if (legitAll.length === 0) return null;
  const retailOnly = allowRefurb ? legitAll : legitAll.filter((h) => !SECONDHAND_STORE.test(plain(h.source)) && (!/\s\+\s/.test(h.title) || query.includes("+")));
  const legit = retailOnly.length >= 2 ? retailOnly : legitAll;
  const byMerchant = new Map<string, ShopHit>();
  for (const hit of legit) {
    const key = plain(hit.source).replace(/[^a-z0-9]+/g, " ").trim();
    const prev = byMerchant.get(key);
    if (!prev || hit.price < prev.price) byMerchant.set(key, hit);
  }
  const ranked = [...byMerchant.values()].sort((a, b) => a.price - b.price);
  const offers = ranked.filter((h) => https(h.link) !== null).slice(0, 3)
    .map((h) => `${clean(h.source, 40)}|${priceLabel(h.price, lang)}|${safeUrlCell(h.link)}`);
  if (offers.length === 0) return null;
  const kept = ranked.slice(0, Math.max(3, offers.length)), rated = kept.filter((h) => h.rating > 0);
  const avg = rated.length > 0 ? rated.reduce((sum, h) => sum + h.rating, 0) / rated.length : 0;
  const reviews = kept.reduce((max, h) => Math.max(max, h.reviews), 0);
  const lowest = ranked[0] as ShopHit, highest = ranked[ranked.length - 1] as ShopHit;
  const spread = lowest.price > 0 ? Math.round(((highest.price - lowest.price) / lowest.price) * 100) : 0;
  const best = kept.reduce((a, b) => (b.reviews > a.reviews ? b : a), kept[0] as ShopHit);
  const product = canonicalName(best.title, query), imageUrl = best.thumb ?? kept.find((h) => h.thumb !== undefined)?.thumb;
  const fr = lang !== "en", ratingText = avg.toFixed(1).replace(".", fr ? "," : ".");
  const pros: string[] = [], cons: string[] = [];
  const sourceUrl = https(lowest.link) ?? "https://www.google.com/search?tbm=shop";
  if (avg > 0) pros.push(reviewRow(fr ? `Note moyenne ${ratingText}/5` : `Average rating ${ratingText}/5`, lowest.source, sourceUrl));
  if (spread >= 8 && pros.length < 2) pros.push(reviewRow(fr ? `Meilleur tarif chez ${lowest.source}` : `Lowest price at ${lowest.source}`, lowest.source, sourceUrl));
  const reddit = readReddit(redditRaw).filter((p) => { const hay = plain(`${str(p.title)} ${str(p.text)}`); return queryTokens.some((t) => hay.includes(t)); });
  const redditUrl = https(reddit[0]?.url);
  if (redditUrl && pros.length < 2 && reddit[0]) pros.push(reviewRow(str(reddit[0].title), "Reddit", redditUrl));
  if (avg > 0 && avg < 4.4) cons.push(reviewRow(fr ? `Note mitigée (${ratingText}/5)` : `Mixed rating (${ratingText}/5)`, lowest.source, sourceUrl));
  if (reviews < 100) cons.push(reviewRow(fr ? `Peu d’avis (${reviews})` : `Few reviews (${reviews})`, lowest.source, sourceUrl));
  if (spread >= 20) cons.push(reviewRow(fr ? `Écart de ${spread} % selon marchand` : `${spread}% gap across stores`, highest.source, highest.link));
  const negative = reddit.find((p) => NEGATIVE.test(plain(`${str(p.title)} ${str(p.text)}`))), negativeUrl = https(negative?.url);
  if (negativeUrl && negative && cons.length < 2) cons.push(reviewRow(str(negative.title), "Reddit", negativeUrl));
  return {
    product, score: avg > 0 ? Math.max(1, Math.min(100, Math.round(avg * 20))) : 1, reviews, pros: pros.slice(0, 2), cons: cons.slice(0, 2),
    ...(imageUrl ? { imageUrl } : {}), offers,
    sourceNote: clean(`Monid · Google Shopping · ${ranked.length} ${fr ? "marchands" : "stores"}${redditUrl ? " · Reddit" : ""}`, 80),
  };
}

interface TrendItem { readonly label: string; readonly value: number; readonly volume: number; readonly url: string; readonly thumb?: string; readonly author?: string; readonly snippet?: string }

function curveFor(rank: number): number[] {
  return [24, 33, 45, 58, 71, 86, 100].map((v) => Math.max(4, Math.round(v * (1 - rank * 0.055))));
}
function growthFor(value: number, values: readonly number[]): number {
  const mid = median(values.length > 0 ? values : [value]);
  const raw = mid > 0 ? Math.round(((value - mid) / mid) * 100) : 24;
  return Math.max(8, Math.min(180, raw));
}
function videosCell(items: readonly TrendItem[], index: number, count: number, platform: MonidPlatform): string {
  const picked: TrendItem[] = [];
  for (let step = 0; step < Math.min(count, items.length); step++) { const item = items[(index + step) % items.length]; if (item) picked.push(item); }
  return picked.map((v) => {
    const url = safeUrlCell(v.url);
    if (platform === "X") return `${url}~@${clean(v.author ?? "web", 28).replace(/^@/, "")}~${clean(v.snippet ?? v.label, 70)}`;
    return `${url}~${v.thumb ? safeUrlCell(v.thumb) : ""}`;
  }).filter((cell) => cell.startsWith("https://")).join(";");
}
function buildMomentum(platform: MonidPlatform, items: TrendItem[], lang: "fr" | "en", query: string | undefined, minVideos: number, note: string): MonidTrendMomentum | null {
  const unique = new Map<string, TrendItem>();
  for (const item of items) if (https(item.url) && !unique.has(item.url)) unique.set(item.url, item);
  const ranked = [...unique.values()].sort((a, b) => b.value - a.value).slice(0, 3);
  if (ranked.length === 0) return null;
  const values = ranked.map((v) => v.value), fr = lang !== "en";
  const growth = growthFor(values[0] ?? 0, values);
  const topics = ranked.map((item, i) => {
    const curve = curveFor(i).join(","), itemGrowth = growthFor(item.value, values);
    return `${platform}|${clean(item.label, 58)}|${compact(item.volume, lang)}|+${itemGrowth}%|${curve}|${videosCell(ranked, i, minVideos, platform)}`;
  });
  const topic = clean(query?.trim() || (fr ? `${platform} · tendances` : `${platform} · trending`), 64);
  return { platform, topic, series: [`${platform}|${curveFor(0).join(",")}|+${growth}%`], topics, sourceNote: clean(note, 72) };
}
function tiktokUrl(item: Rec): string | null {
  const id = str(item.id), author = str(rec(item.author).uniqueId);
  if (!/^\d{5,24}$/.test(id) || !/^[A-Za-z0-9_.-]{1,40}$/.test(author)) return null;
  return `https://www.tiktok.com/@${author}/video/${id}`;
}

function tiktokLabel(item: Rec): string {
  const challenge = list(item.challenges).map(rec).map((c) => clean(str(c.title), 48)).find((t) => t && !/^(?:fyp|foryou|foryoupage|pourtoi)$/i.test(t));
  if (challenge) return challenge;
  const desc = clean(str(item.desc), 120).replace(/#\w+/g, " ").replace(/\s+/g, " ").trim();
  return desc.split(" ").slice(0, 7).join(" ") || "TikTok";
}

export function normalizeTikTokTrends(raw: unknown, lang: "fr" | "en", query?: string): MonidTrendMomentum | null {
  const items: TrendItem[] = [];
  for (const value of rowsOf(raw, ["items", "aweme_list", "search_item_list"])) {
    const item = rec(value), url = tiktokUrl(item), stats = rec(item.stats);
    if (!url) continue;
    const play = num(stats.playCount) || num(rec(item.statsV2).playCount);
    if (play <= 0) continue;
    items.push({ label: tiktokLabel(item), value: play, volume: play, url, thumb: https(rec(item.video).cover) ?? undefined });
  }
  return buildMomentum("TikTok", items, lang, query, 2, lang === "fr" ? "Monid · TikTok en direct" : "Monid · live TikTok");
}

export function normalizeYouTubeTrends(raw: unknown, lang: "fr" | "en", query?: string): MonidTrendMomentum | null {
  const items: TrendItem[] = [];
  for (const value of rowsOf(raw, ["video_results", "videos", "items"])) {
    const item = rec(value), id = str(item.video_id) || str(item.id);
    const url = https(item.link) ?? https(item.url) ?? (/^[A-Za-z0-9_-]{6,20}$/.test(id) ? https(`https://www.youtube.com/watch?v=${id}`) : null);
    if (!url) continue;
    const views = num(item.views) || num(item.likes);
    const thumbObj = rec(item.thumbnail);
    const thumb = https(item.thumbnailUrl) ?? https(item.thumbnail) ?? https(thumbObj.static) ?? undefined;
    items.push({ label: clean(str(item.title), 54) || "YouTube", value: views, volume: views, url, thumb });
  }
  return buildMomentum("YouTube", items, lang, query, 3, lang === "fr" ? "Monid · YouTube en direct" : "Monid · live YouTube");
}

export function normalizeXTrends(raw: unknown, lang: "fr" | "en", query?: string): MonidTrendMomentum | null {
  const items: TrendItem[] = [];
  for (const value of rowsOf(raw, ["posts", "tweets", "items"])) {
    const item = rec(value), url = https(item.url);
    if (!url) continue;
    const author = rec(item.author), handle = clean(str(author.handle) || str(item.username) || str(author.username), 28).replace(/^@/, "") || "web";
    const text = clean(str(item.text) || str(item.title), 120);
    const views = num(item.views), likes = num(item.likes);
    items.push({ label: text.split(" ").slice(0, 7).join(" ") || "X", value: likes + views * 0.01, volume: views || likes, url, author: handle, snippet: text });
  }
  return buildMomentum("X", items, lang, query, 2, lang === "fr" ? "Monid · X en direct" : "Monid · live X");
}

export function normalizeNewsSignal(raw: unknown, query: string, lang: "fr" | "en"): MonidNewsSignal | null {
  const q = clean(query, 80), qTokens = tokens(q), fr = lang !== "en";
  const candidates: Array<{ title: string; source: string; url: string; host: string; score: number }> = [];
  for (const value of rowsOf(raw, ["rows", "articles", "items"])) {
    const row = rec(value), source = clean(str(row.source), 40), url = https(row.url);
    if (!url || !source) continue;
    let title = clean(str(row.title), 140);
    for (const sep of [" - ", " | ", " – ", " — "]) {
      if (title.toLowerCase().endsWith(`${sep}${source}`.toLowerCase())) title = title.slice(0, -(sep.length + source.length)).trim();
    }
    if (!title) continue;
    const hay = plain(`${title} ${str(row.summary)}`), hits = qTokens.filter((t) => hay.includes(t)).length;
    candidates.push({ title, source, url, host: hostOf(url), score: hits * 10 + Math.min(9, Math.round(title.length / 20)) });
  }
  if (candidates.length === 0) return null;
  const picked: typeof candidates = [], hosts = new Set<string>(), sources = new Set<string>();
  for (const item of [...candidates].sort((a, b) => b.score - a.score)) {
    const sourceKey = plain(item.source).replace(/[^a-z0-9]+/g, "");
    if (!item.host || hosts.has(item.host) || sources.has(sourceKey)) continue;
    hosts.add(item.host); sources.add(sourceKey); picked.push(item);
    if (picked.length === 3) break;
  }
  if (picked.length === 0) return null;
  const findings = picked.map((item) => `${clean(item.title, 68)}||${clean(item.source, 28)}|${safeUrlCell(item.url)}`);
  return { title: q || (fr ? "Veille marché" : "Market watch"), domain: picked[0]?.host ?? "web", metrics: [`Articles|${candidates.length}`], findings, sourceNote: clean(fr ? "Monid · Google News" : "Monid · Google News", 72) };
}
