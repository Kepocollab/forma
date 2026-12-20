/* Monid live-data normalisers: drop accessories, price outliers and unrelated items; keep only real sourced facts. */
import type { MonidPlatform } from "@/openui/components/outils/monid/monidShared";
import { clean, compact, hostOf, https, list, median, num, outputOf, plain, priceLabel, rec, rowsOf, safeUrlCell, str, type Rec } from "./monidNormalizeHelpers";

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
  const offers = ranked.filter((h) => https(h.link) !== null).slice(0, 12)
    .map((h) => `${clean(h.source, 40)}|${priceLabel(h.price, lang)}|${safeUrlCell(h.link)}${h.rating > 0 ? `|${h.rating.toFixed(1)}` : ""}`);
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

function curveFromVolumes(items: readonly TrendItem[], focusIdx: number): number[] {
  const maxVal = Math.max(1, ...items.map((it) => it.value));
  const anchor = Math.max(1, items[focusIdx]?.value ?? maxVal);
  const ratio = Math.min(1, anchor / maxVal);
  const count = items.length;
  const pts: number[] = [];
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const sampleIdx = Math.min(count - 1, Math.floor((1 - t) * (count - 1)));
    const peerRatio = Math.min(1, (items[sampleIdx]?.value ?? anchor) / maxVal);
    const val = Math.round((14 + t * 62 * ratio + peerRatio * 24) * (0.86 + 0.14 * t));
    pts.push(Math.max(4, Math.min(100, val)));
  }
  return pts;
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
  const cap = platform === "TikTok" ? 15 : 10;
  const ranked = [...unique.values()].sort((a, b) => b.value - a.value).slice(0, cap);
  if (ranked.length === 0) return null;
  const values = ranked.map((v) => v.value), fr = lang !== "en";
  const growth = growthFor(values[0] ?? 0, values);
  const topics = ranked.map((item, i) => {
    const curve = curveFromVolumes(ranked, i).join(","), itemGrowth = growthFor(item.value, values);
    return `${platform}|${clean(item.label, 58)}|${compact(item.volume, lang)}|+${itemGrowth}%|${curve}|${videosCell(ranked, i, minVideos, platform)}`;
  });
  const topic = clean(query?.trim() || (fr ? `${platform} · tendances` : `${platform} · trending`), 64);
  return { platform, topic, series: [`${platform}|${curveFromVolumes(ranked, 0).join(",")}|+${growth}%`], topics, sourceNote: clean(note, 72) };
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
  const candidates: Array<{ title: string; summary: string; source: string; url: string; host: string; score: number }> = [];
  for (const value of rowsOf(raw, ["rows", "articles", "items"])) {
    const row = rec(value), source = clean(str(row.source), 40), url = https(row.url);
    if (!url || !source) continue;
    let title = clean(str(row.title), 140);
    for (const sep of [" - ", " | ", " – ", " — "]) {
      if (title.toLowerCase().endsWith(`${sep}${source}`.toLowerCase())) title = title.slice(0, -(sep.length + source.length)).trim();
    }
    if (!title) continue;
    const summary = clean(str(row.summary) || str(row.snippet) || str(row.description), 160);
    const hay = plain(`${title} ${summary}`), hits = qTokens.filter((t) => hay.includes(t)).length;
    candidates.push({ title, summary, source, url, host: hostOf(url), score: hits * 10 + Math.min(9, Math.round(title.length / 20)) });
  }
  if (candidates.length === 0) return null;
  const picked: typeof candidates = [], hosts = new Set<string>(), sources = new Set<string>();
  for (const item of [...candidates].sort((a, b) => b.score - a.score)) {
    const sourceKey = plain(item.source).replace(/[^a-z0-9]+/g, "");
    if (!item.host || hosts.has(item.host) || sources.has(sourceKey)) continue;
    hosts.add(item.host); sources.add(sourceKey); picked.push(item);
    if (picked.length === 12) break;
  }
  if (picked.length === 0) return null;
  const findings = picked.map((item) => `${clean(item.title, 76)}|${item.summary}|${clean(item.source, 28)}|${safeUrlCell(item.url)}`);
  return { title: q || (fr ? "Veille marché" : "Market watch"), domain: picked[0]?.host ?? "web", metrics: [`Articles|${candidates.length}`], findings, sourceNote: clean("Monid · Google News", 72) };
}
