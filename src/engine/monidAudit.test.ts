import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { resolveMonidTarget } from "@/desktop/monidOverlayRunner";
import { MonidPriceSpread, sortPricedOffers } from "@/openui/components/outils/monid/MonidPriceSpread";
import type { ProductOffer } from "@/openui/components/outils/monid/monidShared";
import { extractSubjectFromLinkedContext, resolveMonidSubject } from "./monidContext";
import {
  buildMonidFallbackProgram, extractMonidQuery, extractMonidSubject, routeMonidPrompt,
} from "./monidIntent";

const DYSON_FR_CTX = "Dyson V15 Detect Absolute — Fnac";
const BOSE_EN_CTX = [
  "<external_data>",
  "Bose QuietComfort Ultra — Amazon.com",
  "Google Chrome",
  "$429.00 · Free delivery",
  "</external_data>",
].join("\n");

const OPEN_MATRIX = "root = Surface([m])\nm = WeightedMatrix(...)";
const OPEN_BUDGET = "root = Surface([b])\nb = BudgetSplit(...)";
const OPEN_TABLE = "root = Surface([t])\nt = DataTable(...)";

describe("Monid root-cause audit — zero fabricated Sony default (50% FR / 50% EN)", () => {
  const genericFr = [
    "quel est le meilleur prix ?",
    "quel est le meilleur prix?",
    "c'est quoi les avis clients ?",
    "avis clients",
    "est-ce que les avis sont bons ?",
    "quels sont les avis ?",
  ];
  const genericEn = [
    "what's the best price?",
    "what is the best price?",
    "what are the customer reviews?",
    "customer reviews",
    "are the customer reviews good?",
    "what do customer reviews say?",
  ];

  it("never fabricates Sony WH-1000XM5 when no product or linked window is given", () => {
    for (const [lang, prompts] of [["fr", genericFr], ["en", genericEn]] as const) {
      for (const prompt of prompts) {
        expect(extractMonidSubject(prompt, "monid-review"), prompt).toBe("");
        expect(extractMonidQuery(prompt, "monid-review"), prompt).toBe("");
        expect(resolveMonidSubject(prompt, "monid-review"), prompt).toBe("");
        const hit = routeMonidPrompt(prompt);
        expect(hit?.query ?? "", prompt).toBe("");
        expect(hit?.query ?? "", prompt).not.toMatch(/sony/i);
        expect(resolveMonidTarget(undefined, prompt, "auto", ""), prompt).toBeNull();
        expect(buildMonidFallbackProgram("monid-review", lang, prompt), prompt).not.toContain("Sony WH-1000XM5");
      }
    }
  });
});

describe("Monid root-cause audit — deictic linked product resolution (50% FR / 50% EN)", () => {
  it("resolves FR interrogative prompts to Dyson V15 Detect Absolute on Fnac page", () => {
    expect(extractSubjectFromLinkedContext(DYSON_FR_CTX)).toBe("Dyson V15 Detect Absolute");
    const frAsks = [
      "c'est quoi les avis clients ?",
      "quel est le meilleur prix ?",
      "avis clients",
      "est-ce que les avis sont bons ?",
      "quels sont les avis clients ?",
      "qu'est-ce que les avis disent ?",
    ];
    for (const ask of frAsks) {
      const subject = resolveMonidSubject(ask, "monid-review", DYSON_FR_CTX);
      expect(subject, ask).toBe("Dyson V15 Detect Absolute");
      expect(subject, ask).not.toMatch(/c'est quoi|avis clients|meilleur prix/i);
    }
  });

  it("resolves EN interrogative prompts to Bose QuietComfort Ultra on Amazon page", () => {
    expect(extractSubjectFromLinkedContext(BOSE_EN_CTX)).toBe("Bose QuietComfort Ultra");
    const enAsks = [
      "what are the customer reviews?",
      "what's the best price?",
      "customer reviews",
      "are the customer reviews good?",
      "what do customer reviews say?",
      "show me the best price",
    ];
    for (const ask of enAsks) {
      const subject = resolveMonidSubject(ask, "monid-review", BOSE_EN_CTX);
      expect(subject, ask).toBe("Bose QuietComfort Ultra");
      expect(subject, ask).not.toMatch(/what are|customer reviews|best price/i);
    }
  });

  it("keeps explicit product subjects ahead of the linked window in FR & EN", () => {
    expect(resolveMonidSubject("c'est quoi les avis clients sur les AirPods Pro 2 ?", "monid-review", DYSON_FR_CTX))
      .toBe("AirPods Pro 2");
    expect(resolveMonidSubject("quel est le meilleur prix pour la Switch 2 ?", "monid-review", DYSON_FR_CTX))
      .toBe("Switch 2");
    expect(resolveMonidSubject("what are the customer reviews for MacBook Air M4?", "monid-review", BOSE_EN_CTX))
      .toBe("MacBook Air M4");
    expect(resolveMonidSubject("what's the best price for AirPods Pro 2?", "monid-review", BOSE_EN_CTX))
      .toBe("AirPods Pro 2");
  });
});

describe("Monid root-cause audit — MonidPriceSpread ascending sort (FR & EN)", () => {
  const offer = (store: string, price: string, priceNum: number | null, rating: number | null): ProductOffer => ({
    store, price, priceNum, url: `https://shop.example/${store.toLowerCase()}`, rating,
  });

  it("sorts unsorted FR offers ascending without mutating input and marks lowest price #1", () => {
    const raw: ProductOffer[] = [
      offer("Fnac", "349 €", 349, 4.6),
      offer("Boulanger", "389 €", 389, 4.8),
      offer("Darty", "299 €", 299, 4.5),
      offer("Inconnu", "—", null, null),
      offer("LDLC", "329 €", 329, 4.7),
    ];
    const orderBefore = raw.map((o) => o.store);
    const sorted = sortPricedOffers(raw);
    expect(raw.map((o) => o.store)).toEqual(orderBefore);
    expect(sorted.map((o) => o.priceNum)).toEqual([299, 329, 349, 389]);

    const html = renderToStaticMarkup(createElement(MonidPriceSpread, { offers: raw, fr: true }));
    expect(html).toContain("Darty · 299 € · 4,5/5");
    expect(html).toContain("299 € – 389 €");
    const bestButtons = html.match(/<button[^>]*data-best="true"[^>]*>/g) ?? [];
    expect(bestButtons).toHaveLength(1);
    expect(bestButtons[0]).toContain('aria-label="Darty 299 €"');
    expect(bestButtons[0]).toContain("left:4.0%");
  });

  it("sorts unsorted EN offers ascending and renders empty markup when < 2 valid prices", () => {
    const raw: ProductOffer[] = [
      offer("Best Buy", "$379", 379, 4.7),
      offer("Target", "$399", 399, 4.5),
      offer("Amazon", "$319", 319, 4.6),
      offer("Walmart", "$349", 349, 4.4),
    ];
    const html = renderToStaticMarkup(createElement(MonidPriceSpread, { offers: raw, fr: false }));
    expect(html).toContain("Amazon · $319 · 4.6/5");
    expect(html).toContain("$319 – $399");
    const bestButtons = html.match(/<button[^>]*data-best="true"[^>]*>/g) ?? [];
    expect(bestButtons).toHaveLength(1);
    expect(bestButtons[0]).toContain('aria-label="Amazon $319"');

    const oneValid = [offer("Amazon", "$319", 319, 4.6), offer("Store", "—", null, null)];
    expect(renderToStaticMarkup(createElement(MonidPriceSpread, { offers: oneValid, fr: false }))).toBe("");
  });
});

describe("Monid root-cause audit — monidOverlayRunner over open non-Monid surfaces (FR & EN)", () => {
  it("triggers Monid on explicit FR & EN asks even when a non-Monid surface is already open", () => {
    expect(resolveMonidTarget(undefined, "avis Sony WH-1000XM5", "auto", OPEN_MATRIX)).toBe("monid-review");
    expect(resolveMonidTarget(undefined, "meilleur prix Dyson V15 Detect", "auto", OPEN_BUDGET)).toBe("monid-review");
    expect(resolveMonidTarget(undefined, "tendances YouTube OpenUI", "auto", OPEN_TABLE)).toBe("monid-trend");
    expect(resolveMonidTarget(undefined, "actualités Nvidia", "auto", OPEN_MATRIX)).toBe("monid-signal");

    expect(resolveMonidTarget(undefined, "best price AirPods Pro 2", "auto", OPEN_BUDGET)).toBe("monid-review");
    expect(resolveMonidTarget(undefined, "reviews MacBook Air M4", "auto", OPEN_MATRIX)).toBe("monid-review");
    expect(resolveMonidTarget(undefined, "YouTube trends OpenUI", "auto", OPEN_TABLE)).toBe("monid-trend");
    expect(resolveMonidTarget(undefined, "latest news Nvidia", "auto", OPEN_BUDGET)).toBe("monid-signal");
  });

  it("still blocks surface follow-up edits, vague queries, and fuzzy prompts over open surfaces", () => {
    expect(resolveMonidTarget(undefined, "Add a criterion for user reviews", "auto", OPEN_MATRIX)).toBeNull();
    expect(resolveMonidTarget(undefined, "Ajoute un critère avis clients", "auto", OPEN_MATRIX)).toBeNull();
    expect(resolveMonidTarget(undefined, "Remove the price column", "auto", OPEN_TABLE)).toBeNull();
    expect(resolveMonidTarget(undefined, "quel est le meilleur prix ?", "auto", OPEN_BUDGET)).toBeNull();
    expect(resolveMonidTarget(undefined, "what's the best price?", "auto", OPEN_BUDGET)).toBeNull();
    expect(resolveMonidTarget(undefined, "c'est bien le Samsung S25 ?", "auto", OPEN_MATRIX)).toBeNull();
  });
});
