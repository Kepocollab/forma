/* G02 · GitTimeMachine — Règle d'horloger 0ms pointer-capture (lecture seule + git show copiable). */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { fetchGitLog } from "@/engine/gitBridgeClient";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import "@/styles/outils-git.css";
import { OutilFrame, SmoothHeight, anim, clamp, EASE, prefersReduced } from "../cadre";
import { CopyMorphIcon, useCopyFeedback } from "../maison/maisonCopyMorph";
import { GitErrorNotice, PresenceSlotX } from "./gitMotionParts";
import { buildDefaultTimeStops, copyGitCommand, useGitToolState, useLiveGit } from "./gitShared";

const schema = z.object({
  repo: z.string().default("portfolio-site"),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

interface TimeMachineState { readonly idx: number; }
interface TimelineStop {
  readonly id: string; readonly sha: string; readonly tick: string; readonly when: string;
  readonly title: string; readonly author: string; readonly files: number; readonly plus: number; readonly minus: number;
}

const isTmState = (v: unknown): v is TimeMachineState =>
  Boolean(v && typeof v === "object" && typeof (v as TimeMachineState).idx === "number");

export const GitTimeMachine = defineComponent({
  name: "GitTimeMachine",
  description:
    'Interactive read-only Git history time-ruler with 0ms magnetic scrubber and copyable git show command. Pass repo, reactive $state, lang.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const repo = props.repo.trim() || "portfolio-site";
    const seedKey = `${repo}|${lang}`;

    const { live, loading, error, refresh } = useLiveGit(fetchGitLog);
    const copyFb = useCopyFeedback(1200);
    const fallback = useCallback((): TimeMachineState => ({ idx: 3 }), []);
    const [model, commit] = useGitToolState("git-temps", seedKey, field, readOnly, isTmState, fallback, true);

    const stops: readonly TimelineStop[] = useMemo(() => {
      if (live && live.entries.length > 0) {
        return [...live.entries.slice(0, 5)].reverse().map((e) => ({
          id: e.shortSha,
          sha: e.sha,
          tick: e.shortSha,
          when: e.when,
          title: e.subject,
          author: e.author,
          files: e.files,
          plus: e.plus,
          minus: e.minus,
        }));
      }
      return buildDefaultTimeStops(lang).map((s) => ({
        id: s.id,
        sha: s.id,
        tick: s.tick,
        when: s.when,
        title: s.title,
        author: s.detail,
        files: s.files,
        plus: s.plus,
        minus: s.minus,
      }));
    }, [live, lang]);

    const xs = useMemo(
      () => (stops.length <= 1 ? [218] : stops.map((_, i) => Math.round(44 + (i * (392 - 44)) / (stops.length - 1)))),
      [stops.length],
    );

    const activeIdx = clamp(model.idx, 0, Math.max(0, stops.length - 1));
    const active = stops[activeIdx]!;
    const activeRepo = live?.repoName || repo;
    const isLive = Boolean(live && live.entries.length > 0);

    const rulerRef = useRef<HTMLDivElement | null>(null);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const needleRef = useRef<SVGGElement | null>(null);
    const fillRef = useRef<SVGLineElement | null>(null);
    const curXRef = useRef<number>(xs[activeIdx] ?? 218);
    const dragRef = useRef<{ rect: DOMRect; pid: number } | null>(null);
    const rafRef = useRef<number>(0);

    const paintNeedle = useCallback((x: number) => {
      curXRef.current = x;
      needleRef.current?.setAttribute("transform", `translate(${x.toFixed(1)}, 34)`);
      fillRef.current?.setAttribute("x2", x.toFixed(1));
    }, []);

    const glideTo = useCallback((targetX: number) => {
      cancelAnimationFrame(rafRef.current);
      if (prefersReduced()) { paintNeedle(targetX); return; }
      let last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
        last = now;
        const alpha = 1 - Math.exp(-dt * 18);
        const next = curXRef.current + (targetX - curXRef.current) * alpha;
        if (Math.abs(targetX - next) <= 0.25) { paintNeedle(targetX); rafRef.current = 0; return; }
        paintNeedle(next);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    }, [paintNeedle]);

    useEffect(() => {
      if (!dragRef.current) glideTo(xs[activeIdx] ?? 218);
      return () => cancelAnimationFrame(rafRef.current);
    }, [activeIdx, xs, glideTo]);

    const nearestStop = (sx: number): number => {
      let best = 0;
      let bestD = Infinity;
      xs.forEach((x, i) => {
        const d = Math.abs(x - sx);
        if (d < bestD) { bestD = d; best = i; }
      });
      return best;
    };

    const xFromClient = (clientX: number, rect: DOMRect) =>
      clamp(((clientX - rect.left) / Math.max(1, rect.width)) * 436, xs[0] ?? 44, xs[xs.length - 1] ?? 392);

    const endDrag = useCallback((el?: HTMLElement | null) => {
      if (!dragRef.current) return;
      const pid = dragRef.current.pid;
      dragRef.current = null;
      try { (el ?? rulerRef.current)?.releasePointerCapture(pid); } catch { /* ignore */ }
      glideTo(xs[activeIdx] ?? 218);
    }, [glideTo, xs, activeIdx]);

    useEffect(() => {
      const onEnd = () => endDrag();
      window.addEventListener("blur", onEnd);
      window.addEventListener("pointerup", onEnd);
      window.addEventListener("pointercancel", onEnd);
      return () => {
        window.removeEventListener("blur", onEnd);
        window.removeEventListener("pointerup", onEnd);
        window.removeEventListener("pointercancel", onEnd);
      };
    }, [endDrag]);

    const onSignature = useCallback(() => {
      anim(needleRef.current, [{ opacity: 0.4 }, { opacity: 1 }], { duration: 260, easing: EASE.settle });
    }, []);

    const showCmd = active.sha === "now" ? "git diff" : `git show ${active.sha}`;

    return (
      <OutilFrame
        toolId="git-temps"
        title={fr ? "Machine à Temps" : "Git Time Machine"}
        ink="amber"
        collapsedLabel={`${activeRepo} · ${active.id === "now" ? (fr ? "Maintenant" : "Now") : active.id}`}
        selectedText={showCmd}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-git-temps">
          <div className="gt-top">
            <h3 className="ttl" data-ink="">{fr ? "Historique" : "History"} · {activeRepo}</h3>
            <span className="gt-badge is-ink gt-mono" data-role="hashBadge">
              {active.id === "now" ? (fr ? "Brouillon" : "Draft") : active.id}
            </span>
          </div>

          <div
            ref={rulerRef}
            className="gtm-ruler"
            data-no-drag=""
            role="slider"
            tabIndex={0}
            aria-label={fr ? "Curseur d’historique Git" : "Git history scrubber"}
            aria-valuemin={0}
            aria-valuemax={Math.max(0, stops.length - 1)}
            aria-valuenow={activeIdx}
            aria-valuetext={`${active.tick} · ${active.title}`}
            onKeyDown={(e) => {
              if (readOnly) return;
              if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); commit({ idx: clamp(activeIdx - 1, 0, stops.length - 1) }); }
              else if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); commit({ idx: clamp(activeIdx + 1, 0, stops.length - 1) }); }
              else if (e.key === "Home") { e.preventDefault(); commit({ idx: 0 }); }
              else if (e.key === "End") { e.preventDefault(); commit({ idx: stops.length - 1 }); }
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              const svg = svgRef.current;
              if (!svg || readOnly) return;
              const rect = svg.getBoundingClientRect();
              dragRef.current = { rect, pid: e.pointerId };
              try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
              const sx = xFromClient(e.clientX, rect);
              paintNeedle(sx);
              const nextIdx = nearestStop(sx);
              if (nextIdx !== activeIdx) commit({ idx: nextIdx });
            }}
            onPointerMove={(e) => {
              if (!dragRef.current) return;
              const sx = xFromClient(e.clientX, dragRef.current.rect);
              paintNeedle(sx);
              const nextIdx = nearestStop(sx);
              if (nextIdx !== activeIdx) commit({ idx: nextIdx });
            }}
            onPointerUp={(e) => endDrag(e.currentTarget)}
            onPointerCancel={(e) => endDrag(e.currentTarget)}
          >
            <svg ref={svgRef} className="gtm-svg" viewBox="0 0 436 74" aria-label={fr ? "Frise des commits" : "Commit timeline"}>
              <line className="gtm-rail" x1={xs[0] ?? 44} y1="34" x2={xs[xs.length - 1] ?? 392} y2="34" data-sk="struct" />
              <line ref={fillRef} className="gtm-fill" x1={xs[0] ?? 44} y1="34" x2={curXRef.current.toFixed(1)} y2="34" />
              {stops.map((st, i) => {
                const x = xs[i] ?? 44;
                const on = i === activeIdx;
                return (
                  <g key={st.id}>
                    <circle cx={x} cy="34" r="22" fill="transparent" aria-hidden="true" style={{ cursor: "pointer" }} />
                    <circle className={`gtm-node${on ? " is-on" : ""}`} cx={x} cy="34" r="6" aria-hidden="true" />
                    <text className={`gtm-lbl${on ? " is-on" : ""}`} x={x} y="62">{st.tick}</text>
                  </g>
                );
              })}
              <g ref={needleRef} className="gtm-needle" transform={`translate(${curXRef.current.toFixed(1)}, 34)`}>
                <path d="M0 -26 L5.5 -17 L-5.5 -17 Z" fill="var(--amber)" />
                <circle cx="0" cy="0" r="10" fill="none" stroke="var(--amber)" strokeWidth="2" />
              </g>
            </svg>
          </div>

          <div>
            <SmoothHeight swapKey={active.id}>
              <div className="gtm-snap" data-ink="">
                <div>
                  <p className="gtm-title">{active.title}</p>
                  <div className="gtm-sub">
                    {active.when} · <LiquidValue text={String(active.files)} /> {fr ? `fichier${active.files > 1 ? "s" : ""}` : `file${active.files > 1 ? "s" : ""}`}
                  </div>
                  <div className="gtm-sub">{active.author}</div>
                </div>
                <div className="gtm-stats num">
                  <span className="gt-plus"><LiquidValue text={`+${active.plus}`} /></span>
                  <span className="gt-minus"><LiquidValue text={`−${active.minus}`} /></span>
                </div>
              </div>
            </SmoothHeight>
            <GitErrorNotice error={error} />
          </div>

          <div className="gtm-foot">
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
                onClick={() => { copyGitCommand(showCmd, fr); copyFb.triggerCopy(); }}
              >
                <CopyMorphIcon />
                <span>
                  {active.sha === "now"
                    ? (fr ? "Copier git diff" : "Copy git diff")
                    : (fr ? `Copier git show ${active.id}` : `Copy git show ${active.id}`)}
                </span>
              </button>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
