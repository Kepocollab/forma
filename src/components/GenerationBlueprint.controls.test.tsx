import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GenerationBlueprint } from "./GenerationBlueprint";
import { RunNotice } from "./RunNotice";
import { SurfaceErrorBoundary } from "./SurfaceErrorBoundary";
import { ExportMenu } from "./ExportMenu";
import { TopBar, type TopBarProps } from "./TopBar";
import { WorkspaceMenu } from "./studio/WorkspaceMenu";
import { popupPosition } from "./studio/Popup";
import { readFileSync } from "node:fs";

const header: TopBarProps = {
  lang:"fr", theme:"light", onToggleTheme() {}, inspectorOpen:false, onToggleInspector() {},
  isStreaming:false, onReset() {}, canReset:false, mode:"live", liveAvailable:true,
};
const actions = { onBackup() {}, onExport() {} };

describe("Control is retained throughout a run", () => {
  it("offers a folded request, but never repeats hidden text by default or in repair", () => {
    const prompt = "Une demande très longue ".repeat(12) + "\nchoix confidentiel";
    const view = (phase: string, value: string) => render(
      <GenerationBlueprint phase={phase} prompt={value} isStreaming lang="fr" />);
    for (const text of [prompt, prompt.replace("\n"," "), "Une phrase\nchoix confidentiel"]) {
      expect(view("streaming",text)).toContain("Voir ma demande");
      expect(view("streaming",text)).not.toContain("choix confidentiel");
    }
    expect(view("repair",prompt)).not.toContain("Voir ma demande");
    expect(view("repair","choix confidentiel")).not.toContain("choix confidentiel");
    expect(view("streaming","")).not.toContain("Voir ma demande");
  });

  it("does not claim a save when stopped or discard the current surface on a render failure", () => {
    const stopped = render(<RunNotice prompt="test" stopped lang="fr" canKeep={false}
      onRelaunch={() => {}} onKeep={() => {}} onEdit={() => {}}/>);
    expect(stopped).toContain("Génération arrêtée");
    expect(stopped).toContain("Modifier la demande");
    expect(stopped).not.toContain("Garder ce résultat");
    const boundary = new SurfaceErrorBoundary({lang:"fr",children:"outil"});
    boundary.state = SurfaceErrorBoundary.getDerivedStateFromError();
    const alert = render(boundary.render());
    expect(alert).toContain("Réessayer");
    expect(alert).not.toContain("intact");
  });

  it("says what is still available in this space without mounting a private prompt or promising a save", () => {
    const body = render(<RunNotice prompt="CONFIDENTIEL\nphrase pour ici" failed failure="offline" lang="fr"
      canKeep={false} onRelaunch={() => {}} onKeep={() => {}} onEdit={() => {}}/>);
    expect(body).toContain("Ta demande est toujours là");
    expect(body).not.toMatch(/CONFIDENTIEL|phrase pour ici|enregistrée|sauvegardée|Ouvrir hors ligne/);
    const privateBody = render(<RunNotice prompt="CONFIDENTIEL\nnom de fichier" failed failure="offline" lang="fr"
      canKeep={false} onRelaunch={() => {}} onKeep={() => {}}/>);
    expect(privateBody).not.toMatch(/CONFIDENTIEL|nom de fichier|toujours là|Modifier la demande|Ouvrir hors ligne/);
  });

  it("labels an incomplete result separately from a preserved previous version", () => {
    const view = (preserved: boolean) => render(
      <RunNotice lang="fr" prompt="test" canKeep failed preserved={preserved}
        onRelaunch={() => {}} onKeep={() => {}} />);
    expect(view(false)).toContain("résultat affiché est partiel");
    expect(view(true)).toContain("version précédente est toujours affichée");
    expect(view(true)).not.toContain("Garder ce résultat");
  });

  it("explains promotion_blocked with reset time and exposes local + API key recovery without repeating private prompt", () => {
    const thesysMsg = "You've used today's free-model requests. They reset at 00:00 UTC (in 5h 10m); see console.thesys.dev/limits.";
    const en = render(
      <RunNotice
        prompt="CONFIDENTIEL\nplan my secret launch"
        failed
        failure={thesysMsg}
        failureType="promotion_blocked"
        lang="en"
        canKeep={false}
        onRelaunch={() => {}}
        onKeep={() => {}}
        onEdit={() => {}}
        onConnectKey={() => {}}
        onBuildLocal={() => {}}
      />,
    );
    expect(en).toContain("Daily free AI limit reached (resets at 00:00 UTC (in 5h 10m))");
    expect(en).toContain('data-testid="build-local-fallback"');
    expect(en).toContain('data-testid="connect-api-key-fallback"');
    expect(en.match(/fs-accent-action/g)?.length).toBe(1);
    expect(en).not.toMatch(/CONFIDENTIEL|plan my secret launch/);

    const fr = render(
      <RunNotice
        prompt="CONFIDENTIEL\nmon lancement privé"
        failed
        failure={thesysMsg}
        failureType="promotion_blocked"
        lang="fr"
        canKeep={false}
        onRelaunch={() => {}}
        onKeep={() => {}}
        onEdit={() => {}}
        onConnectKey={() => {}}
        onBuildLocal={() => {}}
      />,
    );
    expect(fr).toContain("Quota quotidien gratuit de l’IA atteint (réinitialisation à 00:00 UTC (in 5h 10m))");
    expect(fr).toContain("Générer en local");
    expect(fr).toContain("Connecter une clé API");
    expect(fr).not.toMatch(/CONFIDENTIEL|mon lancement privé|Ouvrir hors ligne/);

    const balance = render(
      <RunNotice prompt="test" failed failure="Credits exhausted" failureType="insufficient_balance" lang="en"
        canKeep={false} onRelaunch={() => {}} onKeep={() => {}} onConnectKey={() => {}} onBuildLocal={() => {}} />,
    );
    expect(balance).toContain("AI provider credits are exhausted");

    const limited = render(
      <RunNotice prompt="test" failed failure="Too many requests" failureType="rate_limited" lang="en"
        canKeep={false} onRelaunch={() => {}} onKeep={() => {}} onConnectKey={() => {}} onBuildLocal={() => {}} />,
    );
    expect(limited).toContain("The AI rate limit was reached");
  });

  it("leaves header chrome flat and keeps slider/dock transitions GPU-safe", () => {
    for (const name of ["affect", "capsule", "glass", "motion", "studio"]) {
      const css = readFileSync(new URL("../styles/" + name + ".css",import.meta.url), "utf8");
      expect(css, name).not.toMatch(/transition:[^;{}]*\b(?:left|top)\s+\d/);
    }
    const styles = readFileSync(new URL("../styles/studio.css",import.meta.url), "utf8");
    expect(styles, "studio").toContain("fs-space-name");
    expect(styles).not.toMatch(/\.fs-title\b/); // Storyboard owns this name.
  });

  it("keeps the normal menu free of technical choices and distinguishes inference from storage", () => {
    const page = (page:"main"|"advanced"|"settings") => render(
      <WorkspaceMenu header={header} page={page} go={() => {}} close={() => {}} status="saved" />);
    expect(page("main")).not.toContain("Inspecter OpenUI");
    expect(page("main")).toContain("Avancé");
    expect(page("advanced")).toContain("Inspecter OpenUI");
    expect(page("settings")).toMatch(/fournisseur ia/i);
    expect(page("settings")).not.toMatch(/Travailler hors ligne|Reprendre avec l’IA|Enregistré localement|connection-scope|forma-offline-setting/);
    expect(render(<TopBar {...header} showHome />)).not.toContain("space-undo");
  });

  it("states which exports really include the note and prevents restricted exports", () => {
    const full = render(<ExportMenu lang="fr" {...actions} noteInBrief hasNote/>);
    expect(full).toContain("note incluse");
    expect(full).toContain("ce lien");
    expect(full).toContain("en clair");
    const limited = render(<ExportMenu lang="fr" {...actions} summaryOnly hasNote noteInBrief={false}/>);
    expect(limited).not.toContain("Copier le lien");
    expect(limited).not.toContain(".openui");
    expect(limited).toContain("sans la note");
    expect(limited).toContain("brouillons");
  });

  it("keeps the menu on screen at 320px and removes the animated width from the dock", () => {
    const position = popupPosition({right:319,left:300,top:600,bottom:635} as DOMRect,
      { width:292, height:310 }, { width:320, height:660 }, "end");
    expect(position.left + 292).toBeLessThanOrEqual(310);
    expect(position.up).toBe(true);
    const css = readFileSync(new URL("../styles/capsule.css",import.meta.url), "utf8");
    expect(css).not.toMatch(/transition:\s*width\b/);
    expect(css).toContain("prefers-reduced-motion: no-preference");
  });
});
