/* G02 · GitTimeMachine — Règle d'horloger 0ms pointer-capture (lecture seule + git show copiable). */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { fetchGitLog } from "@/engine/gitBridgeClient";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-git.css";
import { OutilFrame, SmoothHeight, anim, clamp, EASE, prefersReduced } from "../cadre";
import { LiquidTime } from "../temps/LiquidTime";
import { buildDefaultTimeStops, copyGitCommand, useGitToolState, useLiveGit } from "./gitShared";

const schema = z.object({
  repo: z.string().default("portfolio-site"),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).default("fr"),
});

interface TimeMachineState {
  readonly idx: number;
}

interface TimelineStop {
  readonly id: string;
  readonly sha: string;
  readonly tick: string;
  readonly when: string;
  readonly title: string;
  readonly author: string;
  readonly files: number;
  readonly plus: number;
  readonly minus: number;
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
    const lang = props.lang === "en" ? "en" : "fr";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const repo = props.repo.trim() || "portfolio-site";
    const seedKey = `${repo}|${lang}`;

    const { live, loading, refresh } = useLiveGit(fetchGitLog);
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
      () => (stops.length <= 1 ? [218] : stops.map((_, i) => Math.round(34 + (i * (402 - 34)) / (stops.length - 1)))),
      [stops.length],
    );

    const activeIdx = clamp(model.idx, 0, Math.max(0, stops.length - 1));
    const active = stops[activeIdx]!;
    const activeRepo = live?.repoName || repo;
    const isLive = Boolean(live && live.entries.length > 0);

    const svgRef = useRef<SVGSVGElement | null>(null);
    const needleRef = useRef<SVGGElement | null>(null);
    const fillRef = useRef<SVGLineElement | null>(null);
    const curXRef = useRef<number>(xs[activeIdx] ?? 218);
    const dragRef = useRef<{ rect: DOMRect; pid: number } | null>(null);
    const rafRef = useRef<number>(0);

    const paintNeedle = useCallback((x: number) => {
      curXRef.current = x;
      needleRef.current?.setAttribute("transform", `translate(${x.toFixed(1)}, 28)`);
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
      clamp(((clientX - rect.left) / Math.max(1, rect.width)) * 436, xs[0] ?? 34, xs[xs.length - 1] ?? 402);

    const endDrag = useCallback((el?: HTMLElement | null) => {
      if (!dragRef.current) return;
      const pid = dragRef.current.pid;
      dragRef.current = null;
      try { el?.releasePointerCapture(pid); } catch { /* ignore */ }
      glideTo(xs[activeIdx] ?? 218);
    }, [glideTo, xs, activeIdx]);

    useEffect(() => {
      const onBlur = () => endDrag();
      window.addEventListener("blur", onBlur);
      return () => window.removeEventListener("blur", onBlur);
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
            className="gtm-ruler"
            data-no-drag=""
            role="slider"
            aria-label={fr ? "Curseur d’historique Git" : "Git history scrubber"}
            aria-valuemin={0}
            aria-valuemax={Math.max(0, stops.length - 1)}
            aria-valuenow={activeIdx}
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
            <svg ref={svgRef} className="gtm-svg" viewBox="0 0 436 70" aria-label={fr ? "Frise des commits" : "Commit timeline"}>
              <line className="gtm-rail" x1={xs[0] ?? 34} y1="28" x2={xs[xs.length - 1] ?? 402} y2="28" data-sk="struct" />
              <line ref={fillRef} className="gtm-fill" x1={xs[0] ?? 34} y1="28" x2={curXRef.current.toFixed(1)} y2="28" />
              {stops.map((st, i) => {
                const x = xs[i] ?? 34;
                const on = i === activeIdx;
                return (
                  <g key={st.id}>
                    <line className="gtm-tick" x1={x} y1="14" x2={x} y2="21" />
                    <circle
                      className={`gtm-node${on ? " is-on" : ""}`}
                      cx={x} cy="28" r="6"
                      tabIndex={0} role="button" aria-label={`${st.when} : ${st.title}`}
                      onKeyDown={(e) => {
                        if (e.key === "ArrowLeft") { e.preventDefault(); commit({ idx: clamp(activeIdx - 1, 0, stops.length - 1) }); }
                        if (e.key === "ArrowRight") { e.preventDefault(); commit({ idx: clamp(activeIdx + 1, 0, stops.length - 1) }); }
                        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); commit({ idx: i }); }
                      }}
                    />
                    <text className={`gtm-lbl${on ? " is-on" : ""}`} x={x} y="56">{st.tick}</text>
                  </g>
                );
              })}
              <g ref={needleRef} className="gtm-needle" transform={`translate(${curXRef.current.toFixed(1)}, 28)`}>
                <path d="M0 -22 L5.5 -13 L-5.5 -13 Z" fill="var(--amber)" />
                <circle cx="0" cy="0" r="10" fill="none" stroke="var(--amber)" strokeWidth="2" />
              </g>
            </svg>
          </div>

          <SmoothHeight swapKey={active.id}>
            <div className="gtm-snap" data-ink="">
              <div>
                <p className="gtm-title">{active.title}</p>
                <div className="gtm-sub">
                  {active.when} · {active.files} {fr ? `fichier${active.files > 1 ? "s" : ""}` : `file${active.files > 1 ? "s" : ""}`}
                </div>
                <div className="gtm-sub">{active.author}</div>
              </div>
              <div className="gtm-stats num">
                <span className="gt-plus"><LiquidTime text={`+${active.plus}`} running={false} done={false} /></span>
                <span className="gt-minus"><LiquidTime text={`−${active.minus}`} running={false} done={false} /></span>
              </div>
            </div>
          </SmoothHeight>

          <div className="gtm-foot">
            <span className="gtm-sub">
              {isLive ? (fr ? "Live · lecture seule" : "Live · read-only") : (fr ? "Démo · lecture seule" : "Demo · read-only")}
            </span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="chip" disabled={loading} onClick={refresh}>
                {fr ? "Actualiser" : "Refresh"}
              </button>
              <button type="button" className="btn-primary" onClick={() => copyGitCommand(showCmd, fr)}>
                {active.sha === "now"
                  ? (fr ? "Copier git diff" : "Copy git diff")
                  : (fr ? `Copier git show ${active.id}` : `Copy git show ${active.id}`)}
              </button>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
