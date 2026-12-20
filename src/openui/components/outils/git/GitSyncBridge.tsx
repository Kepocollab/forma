/* G04 · GitSyncBridge — Pont Local ↔ En ligne (lecture seule + git push / pull copiables). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { fetchGitStatus } from "@/engine/gitBridgeClient";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import "@/styles/outils-git.css";
import { OutilFrame, SmoothHeight, clamp, prefersReduced } from "../cadre";
import { CopyMorphIcon, useCopyFeedback } from "../maison/maisonCopyMorph";
import { GitErrorNotice, PresenceSlotX } from "./gitMotionParts";
import { copyGitCommand, sampleSvgPathPoints, useLiveGit, type BridgePacket } from "./gitShared";

const schema = z.object({
  repo: z.string().default("portfolio-site"),
  ahead: z.number().default(2),
  behind: z.number().default(1),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

export const GitSyncBridge = defineComponent({
  name: "GitSyncBridge",
  description:
    'Read-only Local Git <-> Remote bridge showing ahead/behind commits with copyable git push / git pull commands. Pass repo, ahead, behind, reactive $state, lang.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    useStateField("state", props.state);
    const repo = props.repo.trim() || "portfolio-site";
    const aheadFallback = clamp(Math.round(props.ahead), 0, 4);
    const behindFallback = clamp(Math.round(props.behind), 0, 4);

    const { live, loading, error, refresh } = useLiveGit(fetchGitStatus);
    const [busy, setBusy] = useState(false);
    const pullCopy = useCopyFeedback(1200);
    const pushCopy = useCopyFeedback(1200);
    const pushArcRef = useRef<SVGPathElement | null>(null);
    const pullArcRef = useRef<SVGPathElement | null>(null);
    const pushDotRef = useRef<SVGCircleElement | null>(null);
    const pullDotRef = useRef<SVGCircleElement | null>(null);
    const rafRef = useRef(0);

    useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

    const { toPush, toPull, aheadTotal, behindTotal, activeRepo, remoteLabel, isLive } = useMemo(() => {
      if (live) {
        const pushList: BridgePacket[] = live.aheadCommits.slice(0, 4).map((c) => ({
          id: c.sha,
          label: `${c.sha.slice(0, 7)} · ${c.subject}`,
        }));
        const pullList: BridgePacket[] = live.behindCommits.slice(0, 4).map((c) => ({
          id: c.sha,
          label: `${c.sha.slice(0, 7)} · ${c.subject}`,
        }));
        return {
          toPush: pushList,
          toPull: pullList,
          aheadTotal: live.ahead,
          behindTotal: live.behind,
          activeRepo: live.repoName || repo,
          remoteLabel: live.remoteRepo || "origin",
          isLive: true,
        };
      }
      const pushPool: BridgePacket[] = [
        { id: "a41c9e2", label: fr ? "a41c9e2 · Étude Lumen" : "a41c9e2 · Lumen case" },
        { id: "7d02b11", label: fr ? "7d02b11 · Marges mobiles" : "7d02b11 · Mobile grid" },
        { id: "3fe8a50", label: fr ? "3fe8a50 · Moteur Astro" : "3fe8a50 · Astro bump" },
        { id: "c19b7d4", label: fr ? "c19b7d4 · Page contact" : "c19b7d4 · Contact page" },
      ];
      const pullPool: BridgePacket[] = [
        { id: "9b81e04", label: fr ? "9b81e04 · Typo footer" : "9b81e04 · Footer typo" },
        { id: "8c22a10", label: fr ? "8c22a10 · Icône menu" : "8c22a10 · Menu icon" },
        { id: "4d11c08", label: fr ? "4d11c08 · Contraste AA" : "4d11c08 · AA contrast" },
        { id: "2a90f31", label: fr ? "2a90f31 · Test CSV FR" : "2a90f31 · CSV FR test" },
      ];
      return {
        toPush: pushPool.slice(0, aheadFallback),
        toPull: pullPool.slice(0, behindFallback),
        aheadTotal: aheadFallback,
        behindTotal: behindFallback,
        activeRepo: repo,
        remoteLabel: "origin",
        isLive: false,
      };
    }, [live, repo, aheadFallback, behindFallback, fr]);

    const flyParcel = useCallback((pathEl: SVGPathElement | null, dotEl: SVGCircleElement | null, onDone: () => void) => {
      if (!pathEl || !dotEl || prefersReduced() || typeof requestAnimationFrame !== "function") { onDone(); return; }
      const points = sampleSvgPathPoints(pathEl, 32);
      if (points.length < 2) { onDone(); return; }
      cancelAnimationFrame(rafRef.current);
      const t0 = performance.now();
      dotEl.setAttribute("opacity", "1");
      const step = (now: number) => {
        const t = clamp((now - t0) / 480, 0, 1);
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const pos = eased * (points.length - 1);
        const i0 = Math.min(points.length - 1, Math.floor(pos));
        const i1 = Math.min(points.length - 1, i0 + 1);
        const frac = pos - i0;
        const p0 = points[i0]!;
        const p1 = points[i1]!;
        dotEl.setAttribute("cx", (p0.x + (p1.x - p0.x) * frac).toFixed(1));
        dotEl.setAttribute("cy", (p0.y + (p1.y - p0.y) * frac).toFixed(1));
        if (t < 1) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          rafRef.current = 0;
          dotEl.setAttribute("opacity", "0");
          onDone();
        }
      };
      rafRef.current = requestAnimationFrame(step);
    }, []);

    const handlePush = () => {
      if (readOnly || busy) return;
      copyGitCommand("git push", fr);
      pushCopy.triggerCopy();
      setBusy(true);
      flyParcel(pushArcRef.current, pushDotRef.current, () => setBusy(false));
    };

    const handlePull = () => {
      if (readOnly || busy) return;
      copyGitCommand("git pull --ff-only", fr);
      pullCopy.triggerCopy();
      setBusy(true);
      flyParcel(pullArcRef.current, pullDotRef.current, () => setBusy(false));
    };

    const onSignature = useCallback(() => {
      if (aheadTotal > 0) flyParcel(pushArcRef.current, pushDotRef.current, () => undefined);
    }, [flyParcel, aheadTotal]);

    const synced = aheadTotal === 0 && behindTotal === 0;
    const statusLabel = synced
      ? (fr ? "À jour des deux côtés" : "Synced both ways")
      : (fr ? `${aheadTotal} en avance · ${behindTotal} en retard` : `${aheadTotal} ahead · ${behindTotal} behind`);

    return (
      <OutilFrame
        toolId="git-pont"
        title={fr ? "Pont Local ↔ En ligne" : "Local ↔ Remote Bridge"}
        ink="prussian"
        collapsedLabel={`${activeRepo} · ${statusLabel}`}
        selectedText={aheadTotal > 0 ? "git push" : "git pull --ff-only"}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-git-pont">
          <div className="gt-top">
            <h3 className="ttl" data-ink="">{fr ? "Pont" : "Bridge"} · {activeRepo}</h3>
            <span className={`gt-badge num ${synced ? "is-ok" : "is-ink"}`} data-role="syncBadge">
              <LiquidValue text={statusLabel} />
            </span>
          </div>

          <div>
            <SmoothHeight swapKey={`${aheadTotal}-${behindTotal}`}>
              <div className="gbg-grid">
                <div className="gbg-pier" data-sk="struct">
                  <span className="gbg-pname">{fr ? "Ton Mac" : "Local"}</span>
                  <span className="gbg-psub num">HEAD (<LiquidValue text={String(aheadTotal)} />)</span>
                  <div className="gbg-list">
                    {toPush.length
                      ? toPush.map((p) => <div key={p.id} className="gbg-pkt" title={p.label}>{p.label}</div>)
                      : <div className="gbg-pkt is-synced">{fr ? "Rien à envoyer" : "Nothing ahead"}</div>}
                  </div>
                </div>

                <div className="gbg-mid">
                  <span className="gbg-html-lbl">git push →</span>
                  <svg className="gbg-svg" viewBox="0 0 108 74" aria-label={fr ? "Trajets Push et Pull" : "Push and Pull arcs"}>
                    <path ref={pushArcRef} className={`gbg-arc${aheadTotal > 0 ? " is-push" : ""}`} d="M 6 24 Q 54 4 102 24" data-sk="struct" />
                    <path ref={pullArcRef} className={`gbg-arc${behindTotal > 0 ? " is-pull" : ""}`} d="M 102 50 Q 54 70 6 50" data-sk="struct" />
                    <circle ref={pushDotRef} cx="6" cy="24" r="5" fill="var(--prussian)" opacity="0" />
                    <circle ref={pullDotRef} cx="102" cy="50" r="5" fill="var(--amber)" opacity="0" />
                  </svg>
                  <span className="gbg-html-lbl">← git pull</span>
                </div>

                <div className="gbg-pier" data-sk="struct">
                  <span className="gbg-pname">{fr ? "Distant" : "Remote"}</span>
                  <span className="gbg-psub truncate num" title={remoteLabel}>{remoteLabel} (<LiquidValue text={String(behindTotal)} />)</span>
                  <div className="gbg-list">
                    {toPull.length
                      ? toPull.map((p) => <div key={p.id} className="gbg-pkt is-remote" title={p.label}>{p.label}</div>)
                      : <div className="gbg-pkt is-synced">{fr ? "À jour" : "Up to date"}</div>}
                  </div>
                </div>
              </div>
            </SmoothHeight>
            <GitErrorNotice error={error} />
          </div>

          <div className="gbg-foot" data-ink="">
            <PresenceSlotX open={!isLive}>
              <span className="gtm-sub">{fr ? "Démo" : "Demo"}</span>
            </PresenceSlotX>
            <div className="flex flex-wrap gap-2 ml-auto">
              <button type="button" className="chip" disabled={loading || busy} aria-busy={loading} onClick={refresh}>
                {loading ? (fr ? "Actualisation…" : "Refreshing…") : (fr ? "Actualiser" : "Refresh")}
              </button>
              <button type="button" className="chip" disabled={busy} data-copied={pullCopy.copied ? "true" : undefined} onClick={handlePull}>
                <CopyMorphIcon />
                <span>{behindTotal > 0 ? <>git pull (<LiquidValue text={String(behindTotal)} />)</> : "git pull --ff-only"}</span>
              </button>
              <button type="button" className="btn-primary" disabled={busy} data-copied={pushCopy.copied ? "true" : undefined} onClick={handlePush}>
                <CopyMorphIcon />
                <span>{aheadTotal > 0 ? <>git push (<LiquidValue text={String(aheadTotal)} />)</> : "git push"}</span>
              </button>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
