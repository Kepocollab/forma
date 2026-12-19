import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveMonidTarget } from "./monidOverlayRunner";
import { routeMonidPrompt } from "@/engine/monidIntent";

const readRepoFile = (relPath: string): string => readFileSync(resolve(process.cwd(), relPath), "utf8");

describe("v102 audit fixes — NotebookBoard, overlay sizing/streaming & Monid guards", () => {
  it("never routes rich comparisons or follow-ups on open non-Monid surfaces to Monid", () => {
    expect(resolveMonidTarget(undefined, "Compare Notion vs Linear", "rich")).toBeNull();
    expect(
      resolveMonidTarget(
        undefined,
        "Add a criterion for user reviews",
        "auto",
        "root = Surface([m])\nm = WeightedMatrix(...)",
      ),
    ).toBeNull();
    expect(
      resolveMonidTarget(
        undefined,
        "Monid avis Sony WH-1000XM5",
        "auto",
        "root = Surface([m])\nm = WeightedMatrix(...)",
      ),
    ).toBe("monid-review");
    expect(resolveMonidTarget("monid-trend", "Compare Notion vs Linear", "rich")).toBe("monid-trend");
    expect(resolveMonidTarget(undefined, "Avis Sony WH-1000XM5", "auto", "root = Surface([m])\nm = MonidReviewGauge(...)")).toBe("monid-review");
  });

  it("blocks A-vs-B comparison prompts from Monid unless explicit monid or price comparison", () => {
    expect(routeMonidPrompt("Compare YouTube vs TikTok")).toBeNull();
    expect(routeMonidPrompt("Compare Sony WH-1000XM5 vs Bose QC Ultra reviews")).toBeNull();
    expect(routeMonidPrompt("Compare Notion versus Linear")).toBeNull();
    expect(routeMonidPrompt("comparatif Notion et Linear")).toBeNull();
    expect(routeMonidPrompt("comparatif prix Sony WH-1000XM5")?.toolId).toBe("monid-review");
    expect(routeMonidPrompt("compare les prix Sony WH-1000XM5 vs Bose")?.toolId).toBe("monid-review");
    expect(routeMonidPrompt("monid compare YouTube vs TikTok")?.toolId).toBe("monid-trend");
    expect(routeMonidPrompt("Top YouTube trends AI")?.toolId).toBe("monid-trend");
    expect(routeMonidPrompt("Avis Sony WH-1000XM5")?.toolId).toBe("monid-review");
  });

  it("tracks lastPropsSigRef in NotebookBoard for empty $state rehydration without clearing JSON edits", () => {
    const src = readRepoFile("src/openui/components/notebook/NotebookBoard.tsx");
    expect(src).toContain("const lastPropsSigRef = useRef(JSON.stringify([props.title, props.paperStyle, props.lines]))");
    expect(src).toContain('hydrateNotebookState("", props.title, props.paperStyle as NotebookPaper, props.lines)');
    expect(src).toContain('if (typeof raw === "string" && raw.trim().startsWith("{"))');
    expect(src).toContain("if (raw === lastSerializedRef.current) return;");
  });

  it("caps rich overlay height above the taskbar and requires a renderable surface for notebook streaming", () => {
    const src = readRepoFile("src/desktop/DesktopOpenUiOverlay.tsx");
    expect(src).toContain("sm:max-h-[calc(100dvh-132px)]");
    expect(src).not.toContain("sm:max-h-[calc(100dvh-72px)]");
    expect(src).toContain('notebookOnly ? (hasProgramComponent(partial, "NotebookBoard") && hasRenderableSurface(partial))');
    expect(src).toContain("resolveMonidTarget(activeTargetTool, activePrompt, activeMode, activeSurfaceCode)");
  });
});
