import type { CSSProperties } from "react";

export type BlueprintArchetype = "plan" | "matrix" | "budget" | "media" | "map" | "spatial" | "cockpit";

const CODE_MARKERS: ReadonlyArray<readonly [RegExp, BlueprintArchetype]> = [
  [/ProjectPlan\s*\(/, "plan"],
  [/WeightedMatrix\s*\(/, "matrix"],
  [/BudgetSplit\s*\(/, "budget"],
  [/MediaBoard\s*\(/, "media"],
  [/PlaceBoard\s*\(/, "map"],
  [/SpatialBoard\s*\(/, "spatial"],
  [/SectionGrid\s*\(/, "cockpit"],
];

const PROMPT_MARKERS: ReadonlyArray<readonly [RegExp, BlueprintArchetype]> = [
  [/lancement|launch|roadmap|planning|planifie|jalon|milestone|schedule|timeline|étapes|etapes/i, "plan"],
  [/compar|matrice|matrix|shortlist|devis|\bvs\b|alternative|choix final/i, "matrix"],
  [/budget|dépense|depense|répartition|repartition|spending|expense|allocation|coût|cout/i, "budget"],
  [/photo|galerie|gallery|moodboard|vidéo|video|média|media|shooting|image/i, "media"],
  [/carte|voyage|villes|cities|itinerary|itinéraire|trajet|route|trip|travel|map/i, "map"],
  [/salon|pièce|piece|plan de salle|canapé|canape|mobilier|furniture|floor ?plan|aménagement|amenagement/i, "spatial"],
];

/** Picks the silhouette the stream is about to fill: partial OpenUI wins over prose. */
export function inferBlueprintArchetype(prompt: string, partialCode = ""): BlueprintArchetype {
  for (const [marker, kind] of CODE_MARKERS) if (marker.test(partialCode)) return kind;
  for (const [marker, kind] of PROMPT_MARKERS) if (marker.test(prompt)) return kind;
  return "cockpit";
}

function Rows({ widths, indent = 0 }: { widths: number[]; indent?: number }) {
  return (
    <div className="forma-ghost-rows">
      {widths.map((width, index) => (
        <span key={index} className="forma-ghost-row" style={indent ? { marginInlineStart: indent } : undefined}>
          <span className="forma-ghost-rail" style={{ inlineSize: `${width}%` }} />
        </span>
      ))}
    </div>
  );
}

function Sliders({ count }: { count: number }) {
  return (
    <div className="forma-ghost-rows">
      {Array.from({ length: count }, (_, index) => <span key={index} className="forma-ghost-slider"><span /></span>)}
    </div>
  );
}

const heroRail = (size: number, width: string): CSSProperties => ({ blockSize: size, inlineSize: width });

function Silhouette({ kind }: { kind: BlueprintArchetype }) {
  if (kind === "plan") return (
    <>
      <div className="forma-ghost-slot" style={{ blockSize: 88 }}>
        <span className="forma-ghost-rail" style={heroRail(22, "38%")} />
        <span className="forma-ghost-rail" style={{ inlineSize: "62%" }} />
      </div>
      <Rows widths={[92, 74, 86, 58]} indent={10} />
    </>
  );
  if (kind === "matrix") return (
    <>
      <div className="forma-ghost-row">
        <span className="forma-ghost-rank">#1</span>
        <span className="forma-ghost-slot" style={{ blockSize: 44, flex: "1 1 auto" }} />
      </div>
      <div className="forma-ghost-cols">
        <Rows widths={[94, 72, 58]} />
        <Rows widths={[86, 64, 48]} />
      </div>
      <Sliders count={2} />
    </>
  );
  if (kind === "budget") return (
    <>
      <div className="forma-ghost-slot" style={{ blockSize: 76 }}>
        <span className="forma-ghost-rail" style={heroRail(24, "34%")} />
        <span className="forma-ghost-rail" style={{ inlineSize: "52%" }} />
      </div>
      <span className="forma-ghost-stack" aria-hidden="true">
        <span style={{ inlineSize: "52%" }} /><span style={{ inlineSize: "30%" }} /><span style={{ inlineSize: "18%" }} />
      </span>
      <Rows widths={[88, 70, 54, 38]} />
    </>
  );
  if (kind === "media") return (
    <div className="forma-ghost-cols" data-cols="3">
      {[0, 1, 2].map((index) => (
        <div key={index} className="forma-ghost-rows">
          <span className="forma-ghost-slot forma-ghost-card" />
          <span className="forma-ghost-rail" style={{ inlineSize: `${78 - index * 14}%` }} />
          <span className="forma-ghost-rail" style={{ inlineSize: "42%" }} />
        </div>
      ))}
    </div>
  );
  if (kind === "map") return (
    <>
      <span className="forma-ghost-slot forma-ghost-plate">
        <span className="forma-ghost-route" /><span className="forma-ghost-route" data-dir="cross" />
        <span className="forma-ghost-stop-pin" />
      </span>
      <Rows widths={[84, 68, 52]} />
    </>
  );
  if (kind === "spatial") return (
    <>
      <span className="forma-ghost-slot forma-ghost-floor">
        <span className="forma-ghost-footprint" style={{ inset: "12% 58% 46% 10%" }} />
        <span className="forma-ghost-footprint" style={{ inset: "52% 50% 12% 14%" }} />
        <span className="forma-ghost-footprint" style={{ inset: "18% 12% 62% 66%" }} />
      </span>
      <Rows widths={[64, 44, 30]} />
    </>
  );
  return (
    <>
      <div className="forma-ghost-row">
        <span className="forma-ghost-slot" style={{ blockSize: 40, flex: "1 1 auto" }} />
        <span className="forma-ghost-rail" style={heroRail(18, "22%")} />
      </div>
      <div className="forma-ghost-cols">
        <span className="forma-ghost-slot" style={{ blockSize: 132 }}>
          <span className="forma-ghost-rail" style={{ inlineSize: "30%" }} />
          <span className="forma-ghost-bars" aria-hidden="true">
            {[36, 58, 46, 72, 52].map((height, index) => <span key={index} style={{ blockSize: `${height}%` }} />)}
          </span>
        </span>
        <div className="forma-ghost-rows">
          <Sliders count={3} />
          <Rows widths={[72, 54]} />
        </div>
      </div>
    </>
  );
}

export interface BlueprintGhostProps { prompt?: string; partialCode?: string; archetype?: BlueprintArchetype }

/** Reserved silhouette of the incoming tool: ink crystallising onto a drafted sheet. */
export function BlueprintGhost({ prompt = "", partialCode = "", archetype }: BlueprintGhostProps) {
  const kind = archetype ?? inferBlueprintArchetype(prompt, partialCode);
  return (
    <div className="forma-blueprint-sheet" data-testid="blueprint-ghost" data-archetype={kind} aria-hidden="true">
      <span className="forma-blueprint-shimmer" />
      <div className="forma-blueprint-silhouette"><Silhouette kind={kind} /></div>
    </div>
  );
}

export interface StreamTailGhostProps { active: boolean; archetype?: BlueprintArchetype; prompt?: string; code?: string }

/** Compact runway under streamed blocks; collapses in 260ms with zero jump. */
export function StreamTailGhost({ active, archetype, prompt = "", code = "" }: StreamTailGhostProps) {
  const kind = archetype ?? inferBlueprintArchetype(prompt, code);
  return (
    <div className="forma-stream-tail" data-open={active ? "true" : "false"} data-archetype={kind} aria-hidden="true">
      <div className="forma-stream-tail-clip">
        <div className="forma-stream-tail-slot">
          <span className="forma-blueprint-shimmer" />
          <span className="forma-ghost-rail" style={heroRail(14, "46%")} />
          <span className="forma-ghost-rail" style={{ inlineSize: "72%" }} />
          <span className="forma-ghost-rail" style={{ inlineSize: "58%" }} />
        </div>
      </div>
    </div>
  );
}
