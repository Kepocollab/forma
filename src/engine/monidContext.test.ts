import { describe, expect, it } from "vitest";
import {
  extractSubjectFromLinkedContext, isDeicticMonidSubject, resolveMonidSubject, shortenMonidQuery,
} from "./monidContext";
import { routeMonidPrompt } from "./monidIntent";

const AMAZON_CTX = [
  "<external_data>",
  "Sony WH-1000XM5 Casque Bluetooth sans fil à réduction de bruit — Amazon.fr",
  "Google Chrome",
  "249,00 € · Livraison gratuite",
  "</external_data>",
].join("\n");

const NEWS_CTX = [
  "Mistral AI annonce un nouveau modèle — Les Echos",
  "Safari",
  "La start-up française dévoile sa gamme ouverte.",
].join("\n");

describe("monidContext linked & wrapper subject resolution", () => {
  it("flags French and English deictic references", () => {
    for (const s of ["", "ça", "ce produit", "cet article", "cette page", "ce casque", "ce sujet", "this product", "it"]) {
      expect(isDeicticMonidSubject(s)).toBe(true);
    }
    for (const s of ["Sony WH-1000XM5", "AirPods Pro 2", "Mistral AI", "MacBook Air M4"]) {
      expect(isDeicticMonidSubject(s)).toBe(false);
    }
  });

  it("extracts clean product and topic names from linked window contexts", () => {
    expect(extractSubjectFromLinkedContext(AMAZON_CTX)).toBe("Sony WH-1000XM5");
    expect(extractSubjectFromLinkedContext(NEWS_CTX)).toBe("Mistral AI annonce un nouveau");
    expect(extractSubjectFromLinkedContext("Google Chrome\n249,00 €\nDyson V15 Detect — Fnac.com")).toBe("Dyson V15 Detect");
  });

  it("resolves deictic linked prompts from context while preserving explicit prompt subjects", () => {
    expect(resolveMonidSubject("avis Monid sur ce produit", "monid-review", AMAZON_CTX)).toBe("Sony WH-1000XM5");
    expect(resolveMonidSubject("meilleur prix pour ça", "monid-review", AMAZON_CTX)).toBe("Sony WH-1000XM5");
    expect(resolveMonidSubject("avec monid compare les prix", "monid-review", AMAZON_CTX)).toBe("Sony WH-1000XM5");
    expect(resolveMonidSubject("tendances TikTok sur ce sujet", "monid-trend", NEWS_CTX)).toBe("Mistral AI annonce un nouveau");
    expect(resolveMonidSubject("avis Monid sur AirPods Pro 2", "monid-review", AMAZON_CTX)).toBe("AirPods Pro 2");
    expect(resolveMonidSubject("fais-moi les avis avec Monid sur MacBook Air M4", "monid-review")).toBe("MacBook Air M4");
    expect(resolveMonidSubject("avis", "monid-review")).toBe("");
  });

  it("routes Monid + avis/prix prompts cleanly to monid-review", () => {
    expect(routeMonidPrompt("monid avis")?.toolId).toBe("monid-review");
    expect(routeMonidPrompt("avec monid compare les prix")?.toolId).toBe("monid-review");
    expect(routeMonidPrompt("compare les prix de ce produit")?.toolId).toBe("monid-review");
  });

  it("shortens verbose 4+ word queries for fallback retry", () => {
    expect(shortenMonidQuery("Mistral AI annonce un nouveau")).toBe("Mistral AI annonce");
    expect(shortenMonidQuery("Sony WH-1000XM5")).toBeNull();
  });
});
