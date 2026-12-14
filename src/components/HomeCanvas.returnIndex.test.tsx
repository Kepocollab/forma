import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { clearTabDrafts, setVolatileTabDraft } from "@/engine/tabDraft";
import type { HomePreview } from "@/engine/homePreview";
import { SampleBanner } from "./studio/SampleBanner";
import { HomeCanvas } from "./HomeCanvas";

const recovered: HomePreview = {
  id: "printing", title: "Impression", kind: "other", tool: "review", primary: "2 cartes",
  review: { front: "Support ?", back: "Tissu" },
  reviewTarget: { id: "review", field: "$review", key: "support", question: "Support ?", answer: "Tissu" },
  onReview: () => true, run: { phase: "done", lang: "fr" },
};

const room: HomePreview = {
  id: "room", title: "Atelier", tool: "room", primary: "1/6 en place",
  secondary: "Sélection : Œuvre 1", chart: { type: "spatial", aspect: 1.4, marks: [] },
};

const show = (cards: HomePreview[], lang: "fr" | "en" = "fr") =>
  render(<HomeCanvas lang={lang} onSubmitPrompt={() => {}} onSelectRecent={() => {}} recentWorkspaces={cards} />);

describe("return index separates new intent from resumable work", () => {
  it("labels the existing B draft as a new request without relabeling A or making the label ornamental", () => {
    setVolatileTabDraft("home", "prompt", "Prépare ma sortie photo de vendredi.");
    try {
      const html = show([recovered]);
      const label = html.match(/<label[^>]*for="([^"]+)"[^>]*>Nouvelle demande<\/label>/);
      expect(label?.[1]).toBeTruthy();
      const field = html.match(/<textarea[^>]*data-testid="forma-home-input"[^>]*>/)?.[0];
      expect(field).toContain('id="' + label?.[1] + '"');
      expect(html.indexOf("Prépare ma sortie photo de vendredi.")).toBeLessThan(html.indexOf("forma-home-recent-printing"));
      expect(html).toContain("Impression");
      expect(html).toContain("2 cartes");
      expect(show([recovered], "en")).toContain(">New request</label>");
      expect(show([])).not.toContain(">Nouvelle demande</label>");
    } finally {
      clearTabDrafts("home");
    }
  });

  it("names the featured card's actual gesture once and does not stamp every completed space as newly ready", () => {
    const old = Array.from({ length: 11 }, (_, index) => ({
      ...recovered, id: "old-" + index, title: "Ancienne révision " + index, run: undefined,
    }));
    const html = show([recovered, ...old]);
    expect(html.match(/>Retourner la carte<\/span>/g)).toHaveLength(1);
    expect(html.match(/data-testid="home-review-card"/g)).toHaveLength(12);
    expect(html).not.toMatch(/>Prêt à utiliser</u);
    expect(html).not.toContain(">Tissu</span>");
  });

  it("describes a room preview uniformly by its tool kind, not moving an object from the index", () => {
    const another = { ...room, id: "second-room", title: "Salle du haut" };
    const html = show([room, another]);
    expect(html.match(/>Plan de salle<\/span>/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Ouvrir Atelier"');
    expect(html).toContain("1/6 en place");
    expect(html).not.toMatch(/>Déplacer/);
  });

  it("does not present a live, failed, or interrupted request as an available object", () => {
    const html = show([
      { ...recovered, id: "running", run: { phase: "streaming", lang: "fr" } },
      { ...recovered, id: "failed", run: { phase: "error", lang: "fr" } },
      { ...recovered, id: "interrupted", run: { phase: "interrupted", lang: "fr" } },
    ]);
    expect(html).toContain("En cours");
    expect(html).toContain(">La demande a échoué</strong>");
    expect(html).toContain(">Demande interrompue</strong>");
    expect(html).not.toContain("home-review-card");
    expect(html).not.toContain(">Prêt à utiliser<");
  });

  it("keeps the sample notice inside the living briefing, never on the clean home", () => {
    const banner = <SampleBanner lang="fr" onClear={() => {}} />;
    const living = render(<HomeCanvas lang="fr" onSubmitPrompt={() => {}} onSelectRecent={() => {}}
      recentWorkspaces={[recovered]} todaySlot={banner} />);
    expect(living).toContain('data-testid="clear-sample-morning"');
    expect(living).toContain("Effacer et partir de zéro");
    const clean = render(<HomeCanvas lang="fr" onSubmitPrompt={() => {}} onSelectRecent={() => {}}
      todaySlot={banner} />);
    expect(clean).not.toContain('data-testid="clear-sample-morning"');
    expect(clean).toContain("forma-home-input");
  });
});
