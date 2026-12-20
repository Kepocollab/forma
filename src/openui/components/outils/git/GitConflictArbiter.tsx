/* G05 · GitConflictArbiter — Inspecteur lecture seule de conflits + copie de l'extrait retenu. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { fetchGitConflicts } from "@/engine/gitBridgeClient";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/outils-git.css";
import { OutilFrame, SmoothHeight, anim, clamp, EASE } from "../cadre";
import { CopyMorphIcon, useCopyFeedback } from "../maison/maisonCopyMorph";
import { GitErrorNotice, PresenceBlock, PresenceSlotX, rovingHostProps } from "./gitMotionParts";
import { buildDefaultConflicts, copyGitCommand, copyGitSnippet, useLiveGit, type ConflictChunk } from "./gitShared";

const schema = z.object({
  branch: z.string().default("etude-lumen"),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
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
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    useStateField("state", props.state);
    const branch = props.branch.trim() || "etude-lumen";

    const { live, loading, error, refresh } = useLiveGit(fetchGitConflicts);
    const [choices, setChoices] = useState<Record<string, Choice>>({});
    const [cur, setCur] = useState(0);
    const [lastSnippet, setLastSnippet] = useState("");
    const [lastChunk, setLastChunk] = useState<ConflictChunk | null>(null);
    const prevRef = useRef<HTMLDivElement | null>(null);
    const roving = useRovingHighlight(".gt-tab");
    const copyFb = useCopyFeedback(1200);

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

    const hasConflicts = !(isLive && chunks.length === 0);
    const idx = clamp(cur, 0, Math.max(0, chunks.length - 1));
    const chunk = hasConflicts ? (chunks[idx] ?? null) : null;
    const solved = chunks.filter((c) => c.choice !== null).length;
    const badgeTxt = hasConflicts
      ? (fr ? `${solved} / ${chunks.length} comparés` : `${solved} / ${chunks.length} compared`)
      : "0";
    const chosenSnippet = chunk?.choice ? chunk[chunk.choice] : "";
    if (chunk && chunk !== lastChunk) setLastChunk(chunk);
    if (chosenSnippet && chosenSnippet !== lastSnippet) setLastSnippet(chosenSnippet);
    const shownChunk = chunk ?? lastChunk;

    const resetCopy = copyFb.resetCopy;
    useEffect(() => { resetCopy(); }, [hasConflicts, chunk?.id, resetCopy]);

    const onSignature = useCallback(() => {
      anim(prevRef.current, [{ transform: "translateY(4px)", opacity: 0.65 }, { transform: "none", opacity: 1 }], { duration: 260, easing: EASE.settle });
    }, []);

    const pickChoice = (pick: Choice) => {
      if (readOnly || !chunk) return;
      setChoices((prev) => ({ ...prev, [chunk.id]: pick }));
    };

    const heading = !hasConflicts
      ? (fr ? "Conflits de fusion" : "Merge conflicts")
      : (fr ? `${chunks.length} zone${chunks.length > 1 ? "s" : ""} en conflit` : `${chunks.length} conflict hunk${chunks.length > 1 ? "s" : ""}`);

    const collapsedLabel = !hasConflicts
      ? (fr ? `${activeBranch} · 0 conflit` : `${activeBranch} · 0 conflicts`)
      : badgeTxt;

    const handleCopy = () => {
      if (!hasConflicts) { copyGitCommand("git status", fr); copyFb.triggerCopy(); return; }
      if (chunk && chosenSnippet) { copyGitSnippet(chosenSnippet, chunk.file, fr); copyFb.triggerCopy(); }
    };

    return (
      <OutilFrame
        toolId="git-conflit"
        title={fr ? "Arbitre de Conflit" : "Conflict Arbiter"}
        ink="verm"
        collapsedLabel={collapsedLabel}
        selectedText={!hasConflicts ? "git status" : (chosenSnippet || chunk?.file || "")}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-git-conflit">
          <div className="gt-top">
            <h3 className="ttl" data-ink="">{heading}</h3>
            <span
              className={`gt-badge num ${!hasConflicts || solved === chunks.length ? "is-ok" : "is-err"}`}
              data-role="progressBadge"
            >
              <LiquidValue text={badgeTxt} />
            </span>
          </div>

          <div className="flex flex-col">
            <PresenceBlock open={hasConflicts} innerClassName="pb-3">
              <div className="gt-tabs forma-roving-host" {...rovingHostProps(roving)}>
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
            </PresenceBlock>

            <PresenceBlock open={!hasConflicts}>
              <div ref={!hasConflicts ? prevRef : undefined} className="gcf-prev" data-ink="">
                <span className="sec">{fr ? `Aucun conflit actif sur ${activeBranch}` : `No active merge conflicts on ${activeBranch}`}</span>
              </div>
            </PresenceBlock>

            <PresenceBlock open={hasConflicts}>
              {shownChunk ? (
                <SmoothHeight swapKey={`${shownChunk.id}-${shownChunk.choice ?? "open"}`}>
                  <div className="flex flex-col gap-2.5">
                    <div className="gcf-grid">
                      <button type="button" className="gcf-side" data-sk="struct" aria-pressed={shownChunk.choice === "mine"} onClick={() => pickChoice("mine")}>
                        <span className="sec">{fr ? `Locale (${activeBranch})` : `Yours (${activeBranch})`}</span>
                        <pre className="gcf-code">{shownChunk.mine}</pre>
                      </button>
                      <button type="button" className="gcf-side" data-sk="struct" aria-pressed={shownChunk.choice === "theirs"} onClick={() => pickChoice("theirs")}>
                        <span className="sec">{fr ? "Entrante" : "Incoming"}</span>
                        <pre className="gcf-code">{shownChunk.theirs}</pre>
                      </button>
                    </div>

                    <div ref={hasConflicts ? prevRef : undefined} className={`gcf-prev${shownChunk.choice ? "" : " is-open"}`} data-ink="">
                      <span className="sec">
                        {shownChunk.choice
                          ? (fr ? `Extrait retenu · ${shownChunk.file}` : `Chosen snippet · ${shownChunk.file}`)
                          : (fr ? `Compare ci-dessus (${shownChunk.file})` : `Compare above (${shownChunk.file})`)}
                      </span>
                      <PresenceBlock open={Boolean(shownChunk.choice)} innerClassName="pt-1">
                        <pre className="gcf-code">{chosenSnippet || lastSnippet}</pre>
                      </PresenceBlock>
                    </div>
                  </div>
                </SmoothHeight>
              ) : null}
            </PresenceBlock>

            <GitErrorNotice error={error} />
          </div>

          <div className="gcf-foot">
            <PresenceSlotX open={!isLive}>
              <span className="gtm-sub">{fr ? "Démo" : "Demo"}</span>
            </PresenceSlotX>
            <div className="flex flex-wrap items-center gap-y-2 ml-auto">
              <button type="button" className="chip mr-2" disabled={loading} aria-busy={loading} onClick={refresh}>
                {loading ? (fr ? "Actualisation…" : "Refreshing…") : (fr ? "Actualiser" : "Refresh")}
              </button>
              <PresenceSlotX open={hasConflicts}>
                <button type="button" className="chip mr-2" aria-pressed={chunk?.choice === "both"} onClick={() => pickChoice("both")}>
                  {fr ? "Combiner" : "Keep both"}
                </button>
              </PresenceSlotX>
              <button
                type="button"
                className="btn-primary"
                disabled={hasConflicts && !chunk?.choice}
                data-copied={copyFb.copied ? "true" : undefined}
                onClick={handleCopy}
              >
                {!hasConflicts || chunk?.choice ? <CopyMorphIcon /> : null}
                <span>{!hasConflicts ? (fr ? "Copier git status" : "Copy git status") : (fr ? "Copier l’extrait" : "Copy snippet")}</span>
              </button>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
