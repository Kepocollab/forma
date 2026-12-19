import { describe, expect, it } from "vitest";
import { normalizeXTrends, normalizeYouTubeTrends } from "../../../../engine/monidNormalize";
import { buildSignalMetrics, buildTrendSeries } from "./monidShared";

describe("buildTrendSeries", () => {
  it("never mixes demo seeds when live YouTube or X entries exist (en)", () => {
    const entries = [
      "YouTube|Live demo video|12k views|+45%|10,20,30,40|https://www.youtube.com/watch?v=abc123def45~https://i.ytimg.com/vi/abc123def45/hqdefault.jpg",
      "X|Live design post|8k views|+30%|12,18,28,38|https://x.com/example/status/123456~@example~Real update",
    ];
    const series = buildTrendSeries(entries, "en");
    expect(series.YouTube.topics).toHaveLength(1);
    expect(series.YouTube.topics[0]?.label).toBe("Live demo video");
    expect(series.YouTube.topics.map((t) => t.label)).not.toContain("OpenUI workshops");
    expect(series.X.topics).toHaveLength(1);
    expect(series.X.topics[0]?.label).toBe("Live design post");
    expect(series.X.topics.map((t) => t.label)).not.toContain("Tool launches");
    expect(series.TikTok.topics).toHaveLength(3);
  });

  it("never mixes demo seeds when live YouTube or X entries exist (fr)", () => {
    const entries = [
      "YouTube|Démo en direct|12 k vues|+45 %|10,20,30,40|https://www.youtube.com/watch?v=abc123def45~https://i.ytimg.com/vi/abc123def45/hqdefault.jpg",
      "X|Post design réel|8 k vues|+30 %|12,18,28,38|https://x.com/example/status/123456~@example~Mise à jour réelle",
    ];
    const series = buildTrendSeries(entries, "fr");
    expect(series.YouTube.topics).toHaveLength(1);
    expect(series.YouTube.topics[0]?.label).toBe("Démo en direct");
    expect(series.YouTube.topics.map((t) => t.label)).not.toContain("Ateliers OpenUI");
    expect(series.X.topics).toHaveLength(1);
    expect(series.X.topics[0]?.label).toBe("Post design réel");
    expect(series.X.topics.map((t) => t.label)).not.toContain("Sorties d’outils");
    expect(series.TikTok.topics).toHaveLength(3);
  });

  it("falls back to 3 DEFAULT_TRENDS seeds per platform with 0 live entries", () => {
    const en = buildTrendSeries([], "en");
    const fr = buildTrendSeries([], "fr");
    expect(en.TikTok.topics).toHaveLength(3);
    expect(en.YouTube.topics).toHaveLength(3);
    expect(en.X.topics).toHaveLength(3);
    expect(fr.TikTok.topics).toHaveLength(3);
    expect(fr.YouTube.topics).toHaveLength(3);
    expect(fr.X.topics).toHaveLength(3);
    expect(en.YouTube.topics[0]?.label).toBe("OpenUI workshops");
    expect(fr.YouTube.topics[0]?.label).toBe("Ateliers OpenUI");
    expect(en.X.topics[2]?.label).toBe("Tool launches");
    expect(fr.X.topics[2]?.label).toBe("Sorties d’outils");
  });

  it("slices live entries to at most 3 per platform", () => {
    const entries = [1, 2, 3, 4].map(
      (n) => `YouTube|Topic ${n}|${n}k views|+${n * 10}%|10,20,30|https://www.youtube.com/watch?v=vid${n}abcdef`,
    );
    const series = buildTrendSeries(entries, "en");
    expect(series.YouTube.topics).toHaveLength(3);
    expect(series.YouTube.topics.map((t) => t.label)).toEqual(["Topic 1", "Topic 2", "Topic 3"]);
  });
});

describe("monidNormalize single-item videosCell", () => {
  it("does not duplicate a single YouTube video in the row cell", () => {
    const result = normalizeYouTubeTrends({
      video_results: [{
        video_id: "ytLive00001",
        title: "Single live video",
        views: 15400,
        thumbnailUrl: "https://i.ytimg.com/vi/ytLive00001/hqdefault.jpg",
      }],
    }, "en", "OpenUI");
    expect(result).not.toBeNull();
    const row = result!.topics[0]!;
    const cell = row.split("|")[5]!;
    expect(cell.split(";")).toHaveLength(1);
    expect(cell).toContain("https://www.youtube.com/watch?v=ytLive00001");
  });

  it("does not duplicate a single X post in the row cell", () => {
    const result = normalizeXTrends({
      posts: [{
        url: "https://x.com/builder/status/987654321",
        author: { handle: "builder" },
        text: "Shipping live UI streams today",
        views: 9200,
        likes: 340,
      }],
    }, "fr", "OpenUI");
    expect(result).not.toBeNull();
    const row = result!.topics[0]!;
    const cell = row.split("|")[5]!;
    expect(cell.split(";")).toHaveLength(1);
    expect(cell).toContain("https://x.com/builder/status/987654321");
  });
});

describe("buildSignalMetrics", () => {
  const demoTerms = ["Search volume", "48.2k", "Volume de recherche", "+26%", "Tracked sources"];

  it("returns only live metric with zero demo seed mixing (en & fr)", () => {
    for (const lang of ["en", "fr"] as const) {
      const metrics = buildSignalMetrics(["Articles|12"], lang);
      expect(metrics).toEqual([{ label: "Articles", value: "12" }]);
      expect(metrics).toHaveLength(1);
      const flat = metrics.flatMap((m) => [m.label, m.value]);
      for (const term of demoTerms) expect(flat).not.toContain(term);
    }
  });

  it("does not fall back to demo seed label or value on partial live rows", () => {
    expect(buildSignalMetrics(["Articles|"], "en")).toEqual([{ label: "Articles", value: "—" }]);
    expect(buildSignalMetrics(["|12"], "fr")).toEqual([{ label: "Repère", value: "12" }]);
  });

  it("falls back to the 3 demo seeds when 0 live metrics are passed (en & fr)", () => {
    expect(buildSignalMetrics([], "en")).toEqual([
      { label: "Search volume", value: "48.2k" },
      { label: "30-day growth", value: "+26%" },
      { label: "Tracked sources", value: "14" },
    ]);
    expect(buildSignalMetrics([], "fr")).toEqual([
      { label: "Volume de recherche", value: "48,2 k" },
      { label: "Croissance 30 j", value: "+26 %" },
      { label: "Sources suivies", value: "14" },
    ]);
  });

  it("slices live metrics to at most 3 entries", () => {
    const raw = ["Articles|12", "Videos|8", "Threads|5", "Podcasts|3"];
    expect(buildSignalMetrics(raw, "en")).toEqual([
      { label: "Articles", value: "12" },
      { label: "Videos", value: "8" },
      { label: "Threads", value: "5" },
    ]);
  });
});
