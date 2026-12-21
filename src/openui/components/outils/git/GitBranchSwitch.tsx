/* G03 · GitBranchSwitch — Schéma ferroviaire des branches réelles (lecture seule + git switch copiable). */
import { useCallback, useEffect, useId, useMemo, useRef } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { fetchGitBranches } from "@/engine/gitBridgeClient";
import { useFormaHost } from "@/openui/hostContext";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/outils-git.css";
import { OutilFrame, SmoothHeight, anim, EASE } from "../cadre";
import { CopyMorphIcon, useCopyFeedback } from "../maison/maisonCopyMorph";
import { GitErrorNotice, PresenceSlotX, rovingHostProps } from "./gitMotionParts";
import { copyGitCommand, quoteGitPath, useGitToolState, useLiveGit } from "./gitShared";

const schema = z.object({
  repo: z.string().default("portfolio-site"),
  activeBranch: z.string().default("etude-lumen"),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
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
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const repo = props.repo.trim() || "portfolio-site";
    const featureLabel = props.activeBranch.trim().replace(/^feature\//, "") || "etude-lumen";
    const seedKey = `${repo}|${featureLabel}|${lang}`;

    const { live, loading, error, refresh } = useLiveGit(fetchGitBranches);
    const fallback = useCallback((): BranchPickState => ({ selected: featureLabel }), [featureLabel]);
    const [model, commit] = useGitToolState("git-branches", seedKey, field, readOnly, isBranchState, fallback, true);

    const clipPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, "");
    const pinRef = useRef<SVGGElement | null>(null);
    const roving = useRovingHighlight(".gt-tab");
    const copyFb = useCopyFeedback(1200);

    const isLive = Boolean(live && live.branches.length > 0);
    const activeRepo = live?.repoName || repo;

    const branches: readonly BranchEntry[] = useMemo(() => {
      const raw: readonly BranchEntry[] = live && live.branches.length > 0
        ? live.branches.slice(0, 6)
        : [
            { name: "main", current: featureLabel === "main", sha: "2f8a19c", when: fr ? "Il y a 3 j" : "3d ago", subject: fr ? "Version officielle" : "Production release" },
            { name: featureLabel === "main" ? "dev" : featureLabel, current: featureLabel !== "main", sha: "a41c9e2", when: fr ? "Hier · 18:42" : "Yesterday", subject: fr ? "Branche de travail" : "Working branch" },
            { name: fr ? "mode-sombre" : "dark-mode", current: false, sha: "9b1e40d", when: fr ? "Il y a 12 j" : "12d ago", subject: fr ? "Contraste Charcoal" : "Charcoal contrast" },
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
      { x: 316, y: 32, labelX: 24, maxW: 278, maxChars: 34 },
      { x: 340, y: 76, labelX: 108, maxW: 218, maxChars: 26 },
      { x: 286, y: 118, labelX: 84, maxW: 188, maxChars: 22 },
    ] as const;
    const pinPos = slots[selectedIdx] ?? slots[2];
    const pillW = selected.current ? 56 : (fr ? 78 : 74);

    const selectBranch = (name: string) => {
      if (readOnly) return;
      commit({ selected: name });
    };

    const onSignature = useCallback(() => {
      anim(pinRef.current, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 300, easing: EASE.settle });
    }, []);

    const switchCmd = `git switch ${quoteGitPath(selected.name)}`;
    const resetCopy = copyFb.resetCopy;
    useEffect(() => { resetCopy(); }, [selected.name, resetCopy]);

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
            <svg className="gbr-svg" viewBox="0 0 436 140" data-has-sel={selectedIdx < 3 ? "true" : undefined} aria-label={fr ? "Schéma des branches" : "Branch graph"}>
              <defs>
                {slots.map((s, i) => (
                  <clipPath key={i} id={`${clipPrefix}-br-${i}`}>
                    <rect x={s.labelX} y={s.y - 26} width={s.maxW} height="22" />
                  </clipPath>
                ))}
              </defs>
              <path className={`gbr-track ${branches[0]?.current ? "is-active" : "is-main"}${branches[0]?.name === selected.name ? " is-selected" : ""}`} d="M 24 32 H 316" data-sk="struct" />
              {branches[1] ? (
                <path className={`gbr-track ${branches[1].current ? "is-active" : ""}${branches[1].name === selected.name ? " is-selected" : ""}`} d="M 54 32 C 80 32, 82 76, 108 76 H 340" data-sk="struct" />
              ) : null}
              {branches[2] ? (
                <path className={`gbr-track ${branches[2].current ? "is-active" : "is-paused"}${branches[2].name === selected.name ? " is-selected" : ""}`} d="M 36 32 C 56 32, 60 118, 84 118 H 286" data-sk="struct" />
              ) : null}

              {branches.slice(0, 3).map((b, i) => {
                const pos = slots[i]!;
                const active = b.name === selected.name;
                const label = b.name.length > pos.maxChars ? `${b.name.slice(0, pos.maxChars - 1)}…` : b.name;
                return (
                  <g
                    key={b.name}
                    className="gbr-node"
                    tabIndex={0}
                    role="button"
                    aria-label={b.name}
                    aria-pressed={active}
                    onClick={() => selectBranch(b.name)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectBranch(b.name); }
                    }}
                  >
                    <circle cx={pos.x} cy={pos.y} r="22" fill="transparent" aria-hidden="true" style={{ cursor: "pointer" }} />
                    <circle className={`gbr-dot${active || b.current ? " is-active" : ""}${active ? " is-sel" : ""}`} cx={pos.x} cy={pos.y} r="5" />
                    <g clipPath={`url(#${clipPrefix}-br-${i})`}>
                      <text
                        className={active || b.current ? "gbr-name" : "gbr-sub"}
                        x={pos.labelX}
                        y={pos.y - 13}
                        fill={active || b.current ? "var(--prussian)" : undefined}
                      >
                        {label}{b.current && !active ? " *" : ""}
                      </text>
                    </g>
                  </g>
                );
              })}

              <g ref={pinRef} className="gbr-pin" style={{ transform: `translate3d(${pinPos.x}px, ${pinPos.y}px, 0)` }}>
                <rect x="12" y="-11" width={pillW} height="22" rx="11" fill="var(--fg)" />
                <text x={12 + pillW / 2} y="4" fill="var(--paper)" fontSize="12" fontWeight="600" textAnchor="middle">
                  {selected.current ? "HEAD" : (fr ? "Inspectée" : "Selected")}
                </text>
              </g>
            </svg>
          </div>

          <div className="gt-tabs forma-roving-host flex-wrap" {...rovingHostProps(roving)}>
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

          <div>
            <SmoothHeight swapKey={selected.name}>
              <div className="gtm-snap" data-ink="">
                <div className="min-w-0">
                  <p className="gtm-title truncate">{selected.name}</p>
                  <div className="gtm-sub truncate">{selected.when} · {selected.subject}</div>
                </div>
                <span className="gt-badge gt-mono">{selected.sha.slice(0, 7)}</span>
              </div>
            </SmoothHeight>
            <GitErrorNotice error={error} />
          </div>

          <div className="gbr-foot" data-ink="">
            <PresenceSlotX open={!isLive}>
              <span className="gtm-sub">{fr ? "Démo" : "Demo"}</span>
            </PresenceSlotX>
            <div className="flex flex-wrap gap-2 ml-auto">
              <button type="button" className="chip" disabled={loading} aria-busy={loading} onClick={refresh}>
                {loading ? (fr ? "Actualisation…" : "Refreshing…") : (fr ? "Actualiser" : "Refresh")}
              </button>
              <button
                type="button"
                className="btn-primary"
                data-copied={copyFb.copied ? "true" : undefined}
                onClick={() => { copyGitCommand(switchCmd, fr); copyFb.triggerCopy(); }}
              >
                <CopyMorphIcon />
                <span>{fr ? `Copier git switch ${selected.name}` : `Copy git switch ${selected.name}`}</span>
              </button>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
