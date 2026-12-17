/* G05 · GitConflictArbiter — Inspecteur lecture seule de conflits + copie de l'extrait retenu. */
import { useCallback, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { fetchGitConflicts } from "@/engine/gitBridgeClient";
import { useFormaHost } from "@/openui/hostContext";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/outils-git.css";
import { OutilFrame, SmoothHeight, anim, clamp, EASE } from "../cadre";
import { LiquidTime } from "../temps/LiquidTime";
import { buildDefaultConflicts, copyGitCommand, copyGitSnippet, useLiveGit, type ConflictChunk } from "./gitShared";

const schema = z.object({
  branch: z.string().default("etude-lumen"),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).default("fr"),
});

type Choice = "mine" | "theirs" | "both";

export const GitConflictArbiter = defineComponent({
  name: "GitConflictArbiter",
  description:
    'Read-only side-by-side Git merge conflict comparator with copyable resolution snippet. Pass branch, reactive $state, lang.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang === "en" ? "en" : "fr";
    const fr = lang === "fr";
    useStateField("state", props.state);
    const branch = props.branch.trim() || "etude-lumen";

    const { live, loading, refresh } = useLiveGit(fetchGitConflicts);
    const [choices, setChoices] = useState<Record<string, Choice>>({});
    const [cur, setCur] = useState(0);
    const prevRef = useRef<HTMLDivElement | null>(null);
    const roving = useRovingHighlight(".gt-tab");

    const isLive = live !== null;
    const activeBranch = live?.branch || branch;

    const chunks: readonly ConflictChunk[] = useMemo(() => {
      if (live) {
        return live.items.map((item) => ({
          id: item.id,
          file: item.file,
          mine: item.mine,
          theirs: item.theirs,
          both: item.both,
          choice: choices[item.id] ?? null,
        }));
      }
      return buildDefaultConflicts(lang).map((item) => ({
        ...item,
        choice: choices[item.id] ?? null,
      }));
    }, [live, lang, choices]);

    const onSignature = useCallback(() => {
      anim(prevRef.current, [{ transform: "translateY(4px)", opacity: 0.65 }, { transform: "none", opacity: 1 }], { duration: 260, easing: EASE.settle });
    }, []);

    if (isLive && chunks.length === 0) {
      return (
        <OutilFrame
          toolId="git-conflit"
          title={fr ? "Arbitre de Conflit" : "Conflict Arbiter"}
          ink="verm"
          collapsedLabel={fr ? `${activeBranch} · 0 conflit` : `${activeBranch} · 0 conflicts`}
          selectedText="git status"
          onSignature={onSignature}
        >
          <div {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-git-conflit">
            <div className="gt-top">
              <h3 className="ttl" data-ink="">{fr ? "Conflits de fusion" : "Merge conflicts"}</h3>
              <span className="gt-badge is-ok num" data-role="progressBadge">0</span>
            </div>
            <div ref={prevRef} className="gcf-prev" data-ink="">
              <span className="sec">{fr ? `Aucun conflit actif sur ${activeBranch}` : `No active merge conflicts on ${activeBranch}`}</span>
              <div className="gtm-sub">
                {fr ? "Inspection en lecture seule — aucun marqueur de conflit détecté." : "Read-only check — zero conflict markers detected."}
              </div>
            </div>
            <div className="gcf-foot">
              <span className="gtm-sub">{fr ? "Live · lecture seule" : "Live · read-only"}</span>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="chip" disabled={loading} onClick={refresh}>
                  {fr ? "Actualiser" : "Refresh"}
                </button>
                <button type="button" className="btn-primary" onClick={() => copyGitCommand("git status", fr)}>
                  {fr ? "Copier git status" : "Copy git status"}
                </button>
              </div>
            </div>
          </div>
        </OutilFrame>
      );
    }

    const idx = clamp(cur, 0, Math.max(0, chunks.length - 1));
    const chunk = chunks[idx]!;
    const solved = chunks.filter((c) => c.choice !== null).length;
    const badgeTxt = fr ? `${solved} / ${chunks.length} comparés` : `${solved} / ${chunks.length} compared`;

    const pickChoice = (pick: Choice) => {
      if (readOnly) return;
      setChoices((prev) => ({ ...prev, [chunk.id]: pick }));
    };

    const chosenSnippet = chunk.choice ? chunk[chunk.choice] : "";

    return (
      <OutilFrame
        toolId="git-conflit"
        title={fr ? "Arbitre de Conflit" : "Conflict Arbiter"}
        ink="verm"
        collapsedLabel={badgeTxt}
        selectedText={chosenSnippet || chunk.file}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-git-conflit">
          <div className="gt-top">
            <h3 className="ttl" data-ink="">
              {fr ? `${chunks.length} zone${chunks.length > 1 ? "s" : ""} en conflit` : `${chunks.length} conflict hunk${chunks.length > 1 ? "s" : ""}`}
            </h3>
            <span className={`gt-badge num ${solved === chunks.length ? "is-ok" : "is-err"}`} data-role="progressBadge">
              <LiquidTime text={badgeTxt} running={false} done={false} />
            </span>
          </div>

          <div
            className="gt-tabs forma-roving-host"
            ref={roving.containerRef}
            onPointerMove={roving.onPointerMove}
            onPointerLeave={roving.onPointerLeave}
            onFocusCapture={roving.onFocusCapture}
            onBlurCapture={roving.onBlurCapture}
          >
            <RovingPill style={roving.pillStyle} />
            {chunks.map((c, i) => {
              const fname = c.file.split(" · ")[0]?.split("/").pop() ?? c.file;
              return (
                <button key={c.id} type="button" className="gt-tab" aria-pressed={i === idx} onClick={() => setCur(i)}>
                  {i + 1} · {fname}{c.choice ? " ✓" : ""}
                </button>
              );
            })}
          </div>

          <SmoothHeight swapKey={`${chunk.id}-${chunk.choice ?? "open"}`}>
            <div className="flex flex-col gap-2.5">
              <div className="gcf-grid">
                <button type="button" className="gcf-side" data-sk="struct" aria-pressed={chunk.choice === "mine"} onClick={() => pickChoice("mine")}>
                  <span className="sec">{fr ? `Locale (${activeBranch})` : `Yours (${activeBranch})`}</span>
                  <pre className="gcf-code">{chunk.mine}</pre>
                </button>
                <button type="button" className="gcf-side" data-sk="struct" aria-pressed={chunk.choice === "theirs"} onClick={() => pickChoice("theirs")}>
                  <span className="sec">{fr ? "Entrante" : "Incoming"}</span>
                  <pre className="gcf-code">{chunk.theirs}</pre>
                </button>
              </div>

              <div ref={prevRef} className={`gcf-prev${chunk.choice ? "" : " is-open"}`} data-ink="">
                <span className="sec">
                  {chunk.choice
                    ? (fr ? `Extrait retenu · ${chunk.file}` : `Chosen snippet · ${chunk.file}`)
                    : (fr ? `Compare ci-dessus (${chunk.file})` : `Compare above (${chunk.file})`)}
                </span>
                <pre className="gcf-code">
                  {chunk.choice
                    ? chunk[chunk.choice]
                    : (fr ? "Lecture seule — sélectionne une version à copier." : "Read-only — select a side to copy.")}
                </pre>
              </div>
            </div>
          </SmoothHeight>

          <div className="gcf-foot">
            <span className="gtm-sub">
              {isLive ? (fr ? "Live · lecture seule" : "Live · read-only") : (fr ? "Démo · lecture seule" : "Demo · read-only")}
            </span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="chip" disabled={loading} onClick={refresh}>
                {fr ? "Actualiser" : "Refresh"}
              </button>
              <button type="button" className="chip" aria-pressed={chunk.choice === "both"} onClick={() => pickChoice("both")}>
                {fr ? "Combiner" : "Keep both"}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!chunk.choice}
                onClick={() => { if (chosenSnippet) copyGitSnippet(chosenSnippet, chunk.file, fr); }}
              >
                {fr ? "Copier l’extrait" : "Copy snippet"}
              </button>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
