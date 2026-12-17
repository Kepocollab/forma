/* G03 · GitBranchSwitch — Schéma ferroviaire des branches réelles (lecture seule + git switch copiable). */
import { useCallback, useMemo, useRef } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { fetchGitBranches } from "@/engine/gitBridgeClient";
import { useFormaHost } from "@/openui/hostContext";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/outils-git.css";
import { OutilFrame, SmoothHeight, anim, EASE } from "../cadre";
import { copyGitCommand, quoteGitPath, useGitToolState, useLiveGit } from "./gitShared";

const schema = z.object({
  repo: z.string().default("portfolio-site"),
  activeBranch: z.string().default("etude-lumen"),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).default("fr"),
});

interface BranchPickState {
  readonly selected: string;
}

interface BranchEntry {
  readonly name: string;
  readonly current: boolean;
  readonly sha: string;
  readonly when: string;
  readonly subject: string;
}

const isBranchState = (v: unknown): v is BranchPickState =>
  Boolean(v && typeof v === "object" && typeof (v as BranchPickState).selected === "string");

export const GitBranchSwitch = defineComponent({
  name: "GitBranchSwitch",
  description:
    'Read-only Git branch graph & inspector with copyable git switch command. Pass repo, activeBranch, reactive $state, lang.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang === "en" ? "en" : "fr";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const repo = props.repo.trim() || "portfolio-site";
    const featureLabel = props.activeBranch.trim().replace(/^feature\//, "") || "etude-lumen";
    const seedKey = `${repo}|${featureLabel}|${lang}`;

    const { live, loading, refresh } = useLiveGit(fetchGitBranches);
    const fallback = useCallback((): BranchPickState => ({ selected: featureLabel }), [featureLabel]);
    const [model, commit] = useGitToolState("git-branches", seedKey, field, readOnly, isBranchState, fallback, true);

    const pinRef = useRef<SVGGElement | null>(null);
    const roving = useRovingHighlight(".gt-tab");

    const isLive = Boolean(live && live.branches.length > 0);
    const activeRepo = live?.repoName || repo;

    const branches: readonly BranchEntry[] = useMemo(() => {
      const raw: readonly BranchEntry[] = live && live.branches.length > 0
        ? live.branches.slice(0, 6)
        : [
            { name: "main", current: featureLabel === "main", sha: "2f8a19c", when: fr ? "Il y a 3 j" : "3d ago", subject: fr ? "Version officielle" : "Production release" },
            { name: featureLabel === "main" ? "dev" : featureLabel, current: featureLabel !== "main", sha: "a41c9e2", when: fr ? "Hier · 18:42" : "Yesterday", subject: fr ? "Branche de travail" : "Working branch" },
            { name: "mode-sombre", current: false, sha: "9b1e40d", when: fr ? "Il y a 12 j" : "12d ago", subject: fr ? "Contraste Charcoal" : "Charcoal contrast" },
          ];
      const seen = new Set<string>();
      return raw.filter((b) => {
        if (seen.has(b.name)) return false;
        seen.add(b.name);
        return true;
      });
    }, [live, featureLabel, fr]);

    const headBranch = branches.find((b) => b.current) ?? branches[0]!;
    const selected = branches.find((b) => b.name === model.selected) ?? headBranch;
    const selectedIdx = Math.max(0, branches.findIndex((b) => b.name === selected.name));

    const slots = [
      { x: 252, y: 34, trackY: 34 },
      { x: 316, y: 78, trackY: 78 },
      { x: 224, y: 114, trackY: 114 },
    ] as const;
    const pinPos = slots[selectedIdx] ?? { x: 336, y: 114 };

    const selectBranch = (name: string) => {
      if (readOnly) return;
      commit({ selected: name });
    };

    const onSignature = useCallback(() => {
      anim(pinRef.current, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 300, easing: EASE.settle });
    }, []);

    const switchCmd = `git switch ${quoteGitPath(selected.name)}`;

    return (
      <OutilFrame
        toolId="git-branches"
        title={fr ? "Plan d’Aiguillage" : "Branch Switch"}
        ink="prussian"
        collapsedLabel={`${activeRepo} · ${headBranch.name}`}
        selectedText={switchCmd}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-git-branches">
          <div className="gt-top">
            <h3 className="ttl" data-ink="">{fr ? "Branches" : "Branches"} · {activeRepo}</h3>
            <span className="gt-badge is-ink gt-mono" data-role="aheadBadge">
              HEAD: {headBranch.name}
            </span>
          </div>

          <div className="gbr-box" data-no-drag="">
            <svg className="gbr-svg" viewBox="0 0 436 134" aria-label={fr ? "Schéma des branches" : "Branch graph"}>
              <path className={`gbr-track ${branches[0]?.current ? "is-active" : "is-main"}`} d="M 24 34 H 410" data-sk="struct" />
              {branches[1] ? (
                <path className={`gbr-track ${branches[1].current ? "is-active" : ""}`} d="M 136 34 C 166 34, 172 78, 204 78 H 350" data-sk="struct" />
              ) : null}
              {branches[2] ? (
                <path className={`gbr-track ${branches[2].current ? "is-active" : "is-paused"}`} d="M 70 34 C 100 34, 106 114, 138 114 H 286" data-sk="struct" />
              ) : null}

              {branches.slice(0, 3).map((b, i) => {
                const pos = slots[i]!;
                const active = b.name === selected.name;
                return (
                  <g key={b.name} onClick={() => selectBranch(b.name)}>
                    <circle className={`gbr-dot${active || b.current ? " is-active" : ""}`} cx={pos.x} cy={pos.y} r={active ? 6 : 5} />
                    <text
                      className={b.current ? "gbr-name" : "gbr-sub"}
                      x={i === 0 ? 24 : i === 1 ? 204 : 138}
                      y={pos.y - 14}
                      fill={b.current ? "var(--prussian)" : undefined}
                    >
                      {b.name.slice(0, 26)}{b.current ? " (HEAD)" : ""}
                    </text>
                  </g>
                );
              })}

              <g ref={pinRef} className="gbr-pin" style={{ transform: `translate3d(${pinPos.x}px, ${pinPos.y}px, 0)` }}>
                <rect x="-36" y="-31" width="72" height="22" rx="11" fill="var(--fg)" />
                <text x="0" y="-16" fill="var(--paper)" fontSize="11.5" fontWeight="600" textAnchor="middle">
                  {selected.current ? "HEAD" : (fr ? "Inspectée" : "Selected")}
                </text>
              </g>
            </svg>
          </div>

          <div
            className="gt-tabs forma-roving-host flex-wrap"
            ref={roving.containerRef}
            onPointerMove={roving.onPointerMove}
            onPointerLeave={roving.onPointerLeave}
            onFocusCapture={roving.onFocusCapture}
            onBlurCapture={roving.onBlurCapture}
          >
            <RovingPill style={roving.pillStyle} />
            {branches.map((b) => (
              <button
                key={b.name}
                type="button"
                className="gt-tab"
                aria-pressed={selected.name === b.name}
                onClick={() => selectBranch(b.name)}
              >
                {b.name}{b.current ? " *" : ""}
              </button>
            ))}
          </div>

          <SmoothHeight swapKey={selected.name}>
            <div className="gtm-snap" data-ink="">
              <div className="min-w-0">
                <p className="gtm-title truncate">{selected.name}</p>
                <div className="gtm-sub truncate">{selected.when} · {selected.subject}</div>
              </div>
              <span className="gt-badge gt-mono">{selected.sha.slice(0, 7)}</span>
            </div>
          </SmoothHeight>

          <div className="gbr-foot" data-ink="">
            <span className="gtm-sub">
              {isLive ? (fr ? "Live · lecture seule" : "Live · read-only") : (fr ? "Démo · lecture seule" : "Demo · read-only")}
            </span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="chip" disabled={loading} onClick={refresh}>
                {fr ? "Actualiser" : "Refresh"}
              </button>
              <button type="button" className="btn-primary" onClick={() => copyGitCommand(switchCmd, fr)}>
                {fr ? `Copier git switch ${selected.name}` : `Copy git switch ${selected.name}`}
              </button>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
