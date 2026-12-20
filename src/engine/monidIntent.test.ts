import { createParser } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import {
  buildMonidReviewProgram, buildMonidSignalProgram, buildMonidTrendProgram, extractMonidPlatform,
  extractMonidQuery, extractMonidSubject, routeMonidPrompt, type MonidToolId,
} from "./monidIntent";
import {
  normalizeNewsSignal, normalizeShoppingReview, normalizeTikTokTrends, normalizeXTrends, normalizeYouTubeTrends,
} from "./monidNormalize";

const schema = formaLibrary.toJSONSchema();
function expectValidProgram(code: string): void {
  const result = createParser(schema, "Surface").parse(code);
  expect(result.meta.errors, JSON.stringify(result.meta.errors)).toEqual([]);
  expect(result.meta.unresolved).toEqual([]);
  expect(result.meta.orphaned).toEqual([]);
  expect(result.root?.typeName).toBe("Surface");
}

const TREND_CASES: ReadonlyArray<readonly [string, MonidToolId]> = [
  ["Qu'est-ce qui buzz en ce moment sur TikTok ?", "monid-trend"],
  ["Qu'est ce qui tourne sur YouTube gaming ?", "monid-trend"],
  ["tendances du moment sur les réseaux", "monid-trend"],
  ["c'est quoi la hype IA sur TikTok", "monid-trend"],
  ["top tiktok cette semaine", "monid-trend"],
  ["tendance youtube gaming", "monid-trend"],
  ["ce qui fait parler sur X", "monid-trend"],
  ["tendances sur Twitter", "monid-trend"],
  ["quoi de neuf sur les réseaux", "monid-trend"],
  ["monid tendances TikTok", "monid-trend"],
  ["montre moi les trends YouTube", "monid-trend"],
  ["les vidéos qui buzzent sur TikTok", "monid-trend"],
  ["what's trending on YouTube right now", "monid-trend"],
  ["viral videos this week", "monid-trend"],
  ["what's viral on X today", "monid-trend"],
];

const REVIEW_CASES: ReadonlyArray<readonly [string, MonidToolId]> = [
  ["avis sur Sony WH-1000XM5", "monid-review"],
  ["ça vaut le coup les AirPods Pro 2 ?", "monid-review"],
  ["t'en penses quoi du MacBook Air M4", "monid-review"],
  ["je veux acheter un Dyson V15, bon plan ?", "monid-review"],
  ["meilleur prix pour la Switch 2", "monid-review"],
  ["où acheter moins cher le Sony WH-1000XM5", "monid-review"],
  ["j'hésite sur le clavier Keychron Q1", "monid-review"],
  ["c'est bien le Samsung S25 ?", "monid-review"],
  ["est-ce que l'iPhone 16 vaut son prix", "monid-review"],
  ["scrap les avis sur la Dyson V15", "monid-review"],
  ["review Sony WH-1000XM5", "monid-review"],
  ["review the MacBook Air M4", "monid-review"],
  ["is there a good deal on the Sony WH-1000XM5 ?", "monid-review"],
  ["promo on the iPhone 16", "monid-review"],
  ["review the Dyson V15", "monid-review"],
];

const SIGNAL_CASES: ReadonlyArray<readonly [string, MonidToolId]> = [
  ["fais moi un point sur le marché des GPU", "monid-signal"],
  ["quoi de neuf sur Nvidia ?", "monid-signal"],
  ["actualités IA cette semaine", "monid-signal"],
  ["actu Apple", "monid-signal"],
  ["dernières news sur Mistral", "monid-signal"],
  ["veille marché semi-conducteurs", "monid-signal"],
  ["veille concurrentielle sur OpenAI", "monid-signal"],
  ["cherche des infos récentes sur Nvidia", "monid-signal"],
  ["que disent les médias sur Mistral ?", "monid-signal"],
  ["latest news on Nvidia", "monid-signal"],
  ["market news about GPUs", "monid-signal"],
  ["latest news on AI chips", "monid-signal"],
];

const NEGATIVE_CASES: readonly string[] = [
  "minuteur 10 minutes", "liste de courses pour ce soir", "recette de crêpes pour 4",
  "addition du resto à partager", "prix au kilo des tomates", "budget enveloppes de la semaine",
  "git status", "github pr", "gmail inbox", "drive", "calendar", "carnet de notes",
  "bonjour", "quoi de neuf", "compare appart A et B", "note cette idée dans mon carnet",
  "timer pomodoro 25 min", "abonnements Netflix", "corvée de vaisselle", "agenda de demain",
];

describe("Monid prompt router — 42 fuzzy/explicit positives, 20 strict negatives", () => {
  it.each([...TREND_CASES, ...REVIEW_CASES, ...SIGNAL_CASES])("routes %s -> %s", (prompt, expected) => {
    expect(routeMonidPrompt(prompt)?.toolId).toBe(expected);
  });

  it.each(NEGATIVE_CASES)("rejects local/workspace/note prompt %s", (prompt) => {
    expect(routeMonidPrompt(prompt)).toBeNull();
  });

  it("extracts the right platform and keeps queries clean", () => {
    expect(routeMonidPrompt("tendances sur Twitter")?.platform).toBe("X");
    expect(routeMonidPrompt("tendance youtube gaming")?.platform).toBe("YouTube");
    expect(routeMonidPrompt("top tiktok")?.platform).toBe("TikTok");
    expect(routeMonidPrompt("t'en penses quoi du MacBook Air M4")?.query).toContain("MacBook Air M4");
    expect(extractMonidPlatform("top x")).toBe("X");
    expect(extractMonidPlatform("tendances x")).toBe("X");
    expect(extractMonidPlatform("what's trending on x")).toBe("X");
  });

  it("handles red-team router positives, negatives and NFC/bare-trigger subject extraction", () => {
    const pos: ReadonlyArray<readonly [string, MonidToolId]> = [
      ["Bonjour, meilleur prix Sony WH-1000XM5", "monid-review"], ["Avis Redmi Note 13", "monid-review"],
      ["prix iPhone 16", "monid-review"], ["je veux acheter un MacBook Air M4", "monid-review"],
      ["meilleur prix frigo Samsung", "monid-review"], ["tendances TikTok recettes", "monid-trend"],
      ["news GitHub Copilot", "monid-signal"], ["top x", "monid-trend"],
    ];
    for (const [p, id] of pos) expect(routeMonidPrompt(p)?.toolId).toBe(id);
    for (const p of [
      "à mon avis il pleut", "avis d'imposition", "code review", "pull request review",
      "review my resume", "how to deal with stress", "je dois acheter du pain",
      "recommande-moi un film", "en mode veille", "c'est bien merci", "fais-moi un point sur mes tâches",
    ]) expect(routeMonidPrompt(p)).toBeNull();
    expect(extractMonidSubject("Sony WH-1000XM5 avis", "monid-review")).toBe("Sony WH-1000XM5");
    expect(extractMonidSubject("Bonjour, meilleur prix Sony WH-1000XM5", "monid-review")).toBe("Sony WH-1000XM5");
    expect(extractMonidSubject("avis", "monid-review")).toBe("");
    expect(extractMonidQuery("Meilleur prix cafe\u0301", "monid-review")).toBe("Café");
  });
});

const SHOP_RAW = {
  output: {
    shopping_results: [
      { title: "Casque Sony WH-1000XM5", extracted_price: 209, price: "209,00 €", source: "Darty", product_link: "https://www.darty.com/x", rating: 4.6, reviews: 24000, thumbnail: "https://cdn.example.com/xm5.jpg" },
      { title: "Sony WH-1000XM5 – Casque Bluetooth", extracted_price: 249, price: "249,00 €", source: "Fnac", link: "https://www.fnac.com/x", rating: 4.5, reviews: 1800 },
      { title: "Casque Sony WH-1000XM5 sans fil", extracted_price: 259, price: "259,00 €", source: "Boulanger", product_link: "https://www.boulanger.com/x", rating: 4.7, reviews: 900 },
      { title: "Coque silicone Sony WH-1000XM5", extracted_price: 8, source: "AliExpress", product_link: "https://www.aliexpress.com/x", rating: 4.9, reviews: 5000 },
      { title: "Earpads coussinets Sony WH-1000XM5", extracted_price: 12, source: "Amazon", product_link: "https://www.amazon.fr/x", rating: 4.2, reviews: 800 },
      { title: "Sony WH-1000XM5 reconditionné", extracted_price: 159, source: "Back Market", product_link: "https://www.backmarket.fr/x", rating: 4.4, reviews: 12000 },
      { title: "Casque Sony WH-1000XM5", extracted_price: 219, source: "Darty", product_link: "https://www.darty.com/y", rating: 4.6, reviews: 24000 },
    ],
  },
};
const REDDIT_RAW = { output: { posts: [{ title: "Sony WH-1000XM5 review", text: "Great noise cancelling", url: "https://www.reddit.com/r/headphones/x", subreddit: "headphones" }] } };

describe("normalizeShoppingReview anti-garbage filter", () => {
  it("drops accessories, refurbished and €8 outliers; keeps Darty/Fnac/Boulanger cheapest-first", () => {
    const result = normalizeShoppingReview(SHOP_RAW, "Sony WH-1000XM5", "fr", REDDIT_RAW);
    expect(result).not.toBeNull();
    expect(result?.offers).toHaveLength(3);
    expect(result?.offers[0]).toContain("Darty|209 €|https://www.darty.com/x");
    expect(result?.offers[1]).toContain("Fnac|249 €");
    expect(result?.offers[2]).toContain("Boulanger|259 €");
    expect(result?.offers.join(" ")).not.toMatch(/AliExpress|Amazon|Back Market|Coque|Earpads/);
    expect(result?.product).toContain("Sony");
    expect(result?.product).toContain("WH-1000XM5");
    expect(result?.score).toBe(92);
    expect(result?.reviews).toBe(24000);
    expect(result?.imageUrl).toBe("https://cdn.example.com/xm5.jpg");
    expect(result?.pros.length).toBeLessThanOrEqual(2);
    expect(result?.cons.length).toBeLessThanOrEqual(2);
    expect(result?.pros[0]).toContain("4,6/5");
  });
});

const TIKTOK_RAW = { output: { items: [
  { id: "7600000000000000001", desc: "Dance challenge | viral; 2026", author: { uniqueId: "creator.one" }, stats: { playCount: 13000000, diggCount: 3800000 }, video: { cover: "https://cdn.tiktok.com/1.jpg" }, challenges: [{ title: "fyp" }, { title: "Dance|Viral;2026~trend" }] },
  { id: "7600000000000000002", desc: "AI design ~ tutorial", author: { uniqueId: "creator.two" }, stats: { playCount: 1900000, diggCount: 405000 }, video: { cover: "https://cdn.tiktok.com/2.jpg" }, challenges: [{ title: "AI Design" }] },
  { id: "7600000000000000003", desc: "Studio setup; tour", author: { uniqueId: "creator.three" }, stats: { playCount: 900000, diggCount: 120000 }, video: { cover: "https://cdn.tiktok.com/3.jpg" }, challenges: [{ title: "Studio Setup" }] },
] } };
const YOUTUBE_RAW = { output: { videos: [
  { id: "aaaaaaaaaaa", url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", title: "AI design | full guide", views: 447840, likes: 7835, thumbnailUrl: "https://i.ytimg.com/vi/aaaaaaaaaaa/hq720.jpg", channel: { name: "Jack Roberts" } },
  { id: "bbbbbbbbbbb", url: "https://www.youtube.com/watch?v=bbbbbbbbbbb", title: "Turn Claude into a design genius...", views: 176343, likes: 1903, thumbnailUrl: "https://i.ytimg.com/vi/bbbbbbbbbbb/hq720.jpg", channel: { name: "UI Collective" } },
  { id: "ccccccccccc", url: "https://www.youtube.com/watch?v=ccccccccccc", title: "AI headphone test ~ 2026", views: 2791, likes: 47, thumbnailUrl: "https://i.ytimg.com/vi/ccccccccccc/hq720.jpg", channel: { name: "InstantUrban" } },
] } };
const X_RAW = { output: { posts: [
  { url: "https://x.com/design_lab/status/1", author: { handle: "design_lab" }, text: "Local agents | replace; chat~walls", likes: 900, views: 42000 },
  { url: "https://x.com/openui_build/status/2", author: { handle: "openui_build" }, text: "OpenUI renders real components; fast", likes: 640, views: 28000 },
  { url: "https://x.com/ui_craft/status/3", author: { handle: "ui_craft" }, text: "Every detail matters ~ craft", likes: 310, views: 11000 },
] } };
const NEWS_RAW = { output: { rows: [
  { title: "Nvidia suspend ses livraisons - BFM", source: "BFM", url: "https://www.bfmtv.com/a", summary: "Nvidia suspend ses puces", published: "Tue, 15 Dec 2026 19:16:53 GMT" },
  { title: "L’action Nvidia chute - Le Figaro", source: "Le Figaro", url: "https://www.lefigaro.fr/b", summary: "Nvidia perd 50 %", published: "Tue, 15 Dec 2026 21:27:25 GMT" },
  { title: "Nvidia encore - Le Figaro", source: "Le Figaro", url: "https://www.lefigaro.fr/c", summary: "Nvidia analyse", published: "Tue, 15 Dec 2026 20:00:00 GMT" },
  { title: "Nvidia analyse - Le Parisien", source: "Le Parisien", url: "https://www.leparisien.fr/d", summary: "Nvidia marchés", published: "Tue, 15 Dec 2026 21:56:20 GMT" },
  { title: "Nvidia fake", source: "Insecure", url: "http://insecure.example/x" },
] } };

describe("trend + news normalisers", () => {
  it("builds 3 sanitized TikTok topics with 7-point curves and 2 real videos each", () => {
    const result = normalizeTikTokTrends(TIKTOK_RAW, "fr", "Dance");
    expect(result).not.toBeNull();
    expect(result?.topics).toHaveLength(3);
    for (const row of result?.topics ?? []) {
      const cells = row.split("|");
      expect(cells).toHaveLength(6);
      expect(cells[0]).toBe("TikTok");
      expect(cells[1]).not.toMatch(/[|;~]/);
      expect(cells[1]?.length).toBeGreaterThan(0);
      expect(cells[3]).toMatch(/^\+\d+%$/);
      expect(cells[4]?.split(",")).toHaveLength(7);
      const videos = cells[5]?.split(";") ?? [];
      expect(videos).toHaveLength(2);
      for (const video of videos) {
        const [url, thumb] = video.split("~");
        expect(url).toMatch(/^https:\/\/www\.tiktok\.com\//);
        expect(thumb).toMatch(/^https:\/\//);
      }
    }
    expect(result?.series[0]?.split("|")[1]?.split(",")).toHaveLength(7);
  });

  it("builds YouTube topics with 3 horizontal videos and X topics with 2 author cards", () => {
    const yt = normalizeYouTubeTrends(YOUTUBE_RAW, "en", "AI design");
    const x = normalizeXTrends(X_RAW, "en", "AI agents");
    expect(yt?.topics).toHaveLength(3);
    expect(x?.topics).toHaveLength(3);
    for (const row of yt?.topics ?? []) {
      const cells = row.split("|");
      expect(cells).toHaveLength(6);
      expect(cells[1]).not.toMatch(/[|;~]/);
      expect(cells[5]?.split(";")).toHaveLength(3);
      expect(cells[5]?.split(";").every((v) => v.split("~")[0]?.startsWith("https://www.youtube.com/"))).toBe(true);
    }
    for (const row of x?.topics ?? []) {
      const cells = row.split("|");
      expect(cells).toHaveLength(6);
      expect(cells[1]).not.toMatch(/[|;~]/);
      const cards = cells[5]?.split(";") ?? [];
      expect(cards).toHaveLength(2);
      for (const card of cards) {
        const [url, author, snippet] = card.split("~");
        expect(url).toMatch(/^https:\/\/x\.com\//);
        expect(author).toMatch(/^@[A-Za-z0-9_]+$/);
        expect(snippet).not.toMatch(/[|;~]/);
      }
    }
  });

  it("dedupes news hosts/publishers, strips duplicated suffixes and keeps only https findings", () => {
    const result = normalizeNewsSignal(NEWS_RAW, "Nvidia", "fr");
    expect(result).not.toBeNull();
    expect(result?.metrics).toEqual(["Articles|4"]);
    expect(result?.findings).toHaveLength(3);
    const hosts = result?.findings.map((row) => new URL(row.split("|")[3] ?? "").hostname);
    expect(new Set(hosts).size).toBe(3);
    expect(hosts).toContain("www.bfmtv.com");
    expect(hosts).toContain("www.lefigaro.fr");
    expect(hosts).toContain("www.leparisien.fr");
    for (const row of result?.findings ?? []) {
      const cells = row.split("|");
      expect(cells).toHaveLength(4);
      expect(cells[0]).not.toMatch(/ - (?:BFM|Le Figaro|Le Parisien)$/);
      expect(cells[1]?.length).toBeGreaterThan(0);
      expect(cells[2]?.length).toBeGreaterThan(0);
      expect(cells[3]).toMatch(/^https:\/\//);
    }
  });
});

describe("generated Monid OpenUI programs", () => {
  it("parse cleanly in FR & EN with formaLibrary", () => {
    const trend = normalizeTikTokTrends(TIKTOK_RAW, "fr");
    const review = normalizeShoppingReview(SHOP_RAW, "Sony WH-1000XM5", "fr", REDDIT_RAW);
    const signal = normalizeNewsSignal(NEWS_RAW, "Nvidia", "fr");
    expect(trend && review && signal).toBeTruthy();
    if (!trend || !review || !signal) return;
    for (const lang of ["fr", "en"] as const) {
      expectValidProgram(buildMonidTrendProgram(trend, lang));
      expectValidProgram(buildMonidReviewProgram(review, lang));
      expectValidProgram(buildMonidSignalProgram(signal, lang));
    }
  });

  it("handles international num() formats, pipe-safe URLs, Galaxy S24+, NaN guards and clean curve cells", () => {
    const intl = normalizeShoppingReview({
      output: { shopping_results: [
        { title: "Samsung Galaxy S24+", price: "$1,299.99", source: "Best Buy", product_link: "https://shop.example/a?x=1|2", rating: 4.8, reviews: "1,450 reviews" },
        { title: "Samsung Galaxy S24+ 256 Go", price: "1.299,99 €", source: "Fnac", product_link: "https://fnac.example/b", rating: 4.7, reviews: 900 },
      ] },
    }, "Galaxy S24+", "en");
    expect(intl?.offers[0]).toContain("$1299.99|https://shop.example/a?x=1%7C2");
    expect(intl?.offers[1]).toContain("Fnac|$1299.99|");
    expect(intl?.reviews).toBe(1450);

    const ytScaled = normalizeYouTubeTrends({ output: { videos: [
      { id: "abcDEF_1234", title: "Big hit", views: "3\u202f201\u202f310 vues" },
      { id: "xyzUVW_5678", title: "Second hit", views: "2.4M" },
    ] } }, "fr");
    expect(ytScaled?.topics[0]).toContain("|3,2 M|");
    expect(ytScaled?.topics[1]).toContain("|2,4 M|");
    const trendCode = buildMonidTrendProgram({ platform: "YouTube", topic: "AI", series: ["YouTube|24,33,100|+42%"], topics: ["One"] }, "en");
    expect(trendCode).toContain("24,33,100");
    expect(trendCode).not.toContain("10042");
    const fullTrend = buildMonidTrendProgram(ytScaled!, "fr");
    expect(fullTrend).toContain("https://www.youtube.com/watch?v=abcDEF_1234");
    const longUrl = `https://news.example/r?p=${"a".repeat(950)}`;
    const revCode = buildMonidReviewProgram({ product: "P", score: Number.NaN, reviews: Number.POSITIVE_INFINITY, pros: [`Good|S|${longUrl}`], cons: [], offers: [`Store|€10|${longUrl}`] }, "en");
    expect(revCode).toContain("MonidReviewGauge(\"P\", 0, 0,");
    expect(revCode).toContain(longUrl);
    expectValidProgram(revCode);
  });
});
