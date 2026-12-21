/* G07 · GitHubDiffLens — Loupe Avant/Après réelle (git diff / PR diff) : rideau 120Hz + résumé + lignes. */
import { useCallback, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/outils-git.css";
import "@/styles/outils-github.css";
import { OutilFrame, SmoothHeight, anim, clamp, EASE } from "../cadre";
import { CopyMorphIcon, useCopyFeedback } from "../maison/maisonCopyMorph";
import { GitErrorNotice, PresenceBlock, PresenceSlotX, rovingHostProps } from "../git/gitMotionParts";
import { copyGitSnippet, useGitToolState } from "../git/gitShared";
import { DiffCurtain } from "./DiffCurtain";
import { buildDefaultDiffFiles, useLiveDiffFiles } from "./githubShared";

const schema = z.object({
  title: z.string().default("Ce qui a changé"),
  mode: z.enum(["curtain", "summary", "lines"]).default("curtain"),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});
interface DiffState {
  readonly fileIdx: number;
  readonly mode: "curtain" | "summary" | "lines";
  readonly notes: Readonly<Record<string, string>>;
}
const EN_DIFF_MAP: Readonly<Record<string, string>> = {
  "<h2>Mes derniers travaux</h2>": "<h2>My latest work</h2>",
  "<h2>Étude · Lumen</h2>": "<h2>Lumen case study</h2>",
  "  <h2>Mes derniers travaux et essais</h2>": "  <h2>My latest work and experiments</h2>",
  "  <h2>Étude de cas · Lumen</h2>": "  <h2>Lumen case study</h2>",
};
const localizeEn = (s: string) => EN_DIFF_MAP[s] ?? s;
const isDiffState = (v: unknown): v is DiffState =>
  Boolean(v && typeof v === "object" && typeof (v as DiffState).fileIdx === "number");

function DiffLineNote({ note }: { note: string | undefined }) {
  const [shown, setShown] = useState(note ?? "");
  if (note && note !== shown) setShown(note);
  return (
    <PresenceBlock open={Boolean(note)} delay={280}>
      <div className="gdf-note">{note ?? shown}</div>
    </PresenceBlock>
  );
}

export const GitHubDiffLens = defineComponent({
  name: "GitHubDiffLens",
  description:
    'Readable Git/GitHub visual diff (live local git diff or PR diff, 120Hz curtain, summary, and line margin notes). Pass title, mode ("curtain"|"summary"|"lines"), reactive $state, lang.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const title = props.title.trim() || (fr ? "Ce qui a changé" : "What changed");
    const seedKey = `${title}|${props.mode}|${lang}`;

    const { files: liveFiles, loading, error, refresh } = useLiveDiffFiles(title, lang);
    const isLive = liveFiles !== null;
    const files = isLive ? liveFiles : buildDefaultDiffFiles(lang).map((f) => fr ? f : {
      ...f, before: localizeEn(f.before), after: localizeEn(f.after),
      lines: f.lines.map((l) => ({ ...l, txt: localizeEn(l.txt) })),
    });
    const fallback = useCallback((): DiffState => ({ fileIdx: 0, mode: props.mode, notes: {} }), [props.mode]);
    const [model, commit] = useGitToolState("gh-diff", seedKey, field, readOnly, isDiffState, fallback, true);

    const [curtain, setCurtain] = useState({ pct: 48, seq: 0 });
    const [lastDemo, setLastDemo] = useState("");
    const splitRef = useRef(0.52);
    const handleRef = useRef<HTMLDivElement | null>(null);
    const pctIdleRef = useRef<HTMLSpanElement | null>(null);
    const pctDragRef = useRef<HTMLSpanElement | null>(null);
    const modeRoving = useRovingHighlight(".gt-tab");
    const fileRoving = useRovingHighlight(".gt-tab");
    const linesRoving = useRovingHighlight(".gdf-ln");
    const copyFb = useCopyFeedback(1200);

    const activeIdx = files.length > 0 ? clamp(model.fileIdx, 0, files.length - 1) : 0;
    const file = files[activeIdx] ?? null;
    const fileId = file?.id ?? "empty";
    const demoLabel = loading ? (fr ? "Chargement du diff…" : "Loading diff…") : (fr ? "Démo" : "Demo");
    if (!isLive && demoLabel !== lastDemo) setLastDemo(demoLabel);

    const onCommitPct = useCallback((pct: number, fromDrag: boolean) => {
      setCurtain((prev) => (prev.pct === pct ? prev : { pct, seq: fromDrag ? prev.seq + 1 : prev.seq }));
    }, []);

    const onSignature = useCallback(() => {
      anim(handleRef.current, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 280, easing: EASE.settle });
    }, []);

    const adds = file ? (file.plus ?? file.lines.filter((l) => l.t === "add").length) : 0;
    const dels = file ? (file.minus ?? file.lines.filter((l) => l.t === "del").length) : 0;
    const badgeTxt = !file ? (fr ? "0 fichier" : "0 files")
      : model.mode === "curtain" ? (fr ? `${curtain.pct} % après` : `${curtain.pct}% after`)
        : model.mode === "summary" ? `${files.length} ${fr ? `fichier${files.length > 1 ? "s" : ""}` : `file${files.length > 1 ? "s" : ""}`}`
          : `+${adds} −${dels}`;

    const handleCopyDiff = () => {
      if (!file) return;
      const patch = file.redacted
        ? `${file.fullPath ?? file.label}`
        : file.lines.map((l) => `${l.t === "add" ? "+" : l.t === "del" ? "-" : " "}${l.txt}`).join("\n");
      copyGitSnippet(patch, file.fullPath ?? file.label, fr);
      copyFb.triggerCopy();
    };

    return (
      <OutilFrame
        toolId="gh-diff"
        title={fr ? "Loupe Avant / Après" : "Visual Diff Lens"}
        ink="prussian"
        collapsedLabel={file ? `${file.label} · ${badgeTxt}` : badgeTxt}
        selectedText={file ? `Diff ${file.fullPath ?? file.label} (${model.mode}) : +${adds} −${dels}` : title}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-gh-diff">
          <div className="gt-top">
            <div className="flex flex-col min-w-0 flex-1">
              <h3 className="ttl truncate" data-ink="">{title}</h3>
              <PresenceBlock open={!isLive} innerClassName="pt-0.5">
                <span className="gtm-sub">{!isLive ? demoLabel : lastDemo}</span>
              </PresenceBlock>
            </div>
            <div className="gt-tabs forma-roving-host" {...rovingHostProps(modeRoving)}>
              <RovingPill style={modeRoving.pillStyle} />
              {(["summary", "lines", "curtain"] as const).map((m) => (
                <button key={m} type="button" className="gt-tab" aria-pressed={model.mode === m} onClick={() => commit({ ...model, mode: m })}>
                  {m === "summary" ? (fr ? "Résumé" : "Summary") : m === "lines" ? (fr ? "Lignes" : "Lines") : (fr ? "Rideau" : "Curtain")}
                </button>
              ))}
            </div>
          </div>

          <div className="gdf-bar">
            <div className="flex items-center min-w-0 flex-1">
              <PresenceSlotX open={files.length > 0}>
                <div className="gt-tabs forma-roving-host" {...rovingHostProps(fileRoving)}>
                  <RovingPill style={fileRoving.pillStyle} />
                  {files.map((f, i) => (
                    <button key={f.id} type="button" className="gt-tab" title={f.fullPath ?? f.label} aria-pressed={i === activeIdx} onClick={() => commit({ ...model, fileIdx: i })}>
                      <span>{f.label}</span>
                      {f.plus !== undefined ? <span className="num text-[12px]">+{f.plus} −{f.minus ?? 0}</span> : null}
                    </button>
                  ))}
                </div>
              </PresenceSlotX>
              <PresenceSlotX open={files.length === 0}>
                <span className="gt-meta">{fr ? "Copie de travail propre" : "Clean working tree"}</span>
              </PresenceSlotX>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="gt-badge is-ink num" data-role="pctBadge">
                <span ref={pctIdleRef}><LiquidValue key={curtain.seq} text={badgeTxt} /></span>
                <span ref={pctDragRef} hidden aria-hidden="true" />
              </span>
              <button type="button" className="chip" disabled={loading} aria-busy={loading} onClick={refresh}>
                {loading ? (fr ? "Actualisation…" : "Refreshing…") : (fr ? "Actualiser" : "Refresh")}
              </button>
              <button
                type="button"
                className="chip"
                disabled={!file}
                data-copied={copyFb.copied ? "true" : undefined}
                aria-label={fr ? "Copier le diff" : "Copy diff"}
                onClick={handleCopyDiff}
              >
                <CopyMorphIcon />
                <span>{fr ? "Copier" : "Copy"}</span>
              </button>
            </div>
          </div>

          <div>
            <SmoothHeight swapKey={`${model.mode}-${fileId}`}>
              <div data-sk="struct">
                {!file ? (
                  <div className="gcm-empty">{fr ? "Aucune modification locale détectée." : "No local changes detected."}</div>
                ) : file.redacted ? (
                  <div className="gdf-sum"><div className="gdf-sum-row">
                    <span className="text-[12.5px] font-medium truncate">{file.fullPath ?? file.label}</span>
                    <span className="gt-badge is-warn">{fr ? "Fichier sensible masqué" : "Sensitive file redacted"}</span>
                  </div></div>
                ) : model.mode === "summary" ? (
                  <div className="gdf-sum max-h-[240px] overflow-y-auto">
                    {(isLive ? files : [file]).flatMap((item) => item.summaries).map((s) => (
                      <div key={s.title} className="gdf-sum-row">
                        <span className="text-[12.5px] font-medium truncate">{s.title}</span>
                        <span className="gt-badge is-ok num">{s.stat}</span>
                      </div>
                    ))}
                  </div>
                ) : model.mode === "lines" ? (
                  <div className="gdf-lines forma-roving-host max-h-[240px] overflow-y-auto" {...rovingHostProps(linesRoving)}>
                    <RovingPill style={linesRoving.pillStyle} />
                    {file.lines.map((l, li) => {
                      const key = `${file.id}-${li}`;
                      const hasNote = Boolean(model.notes[key]);
                      const toggleNote = () => {
                        const nextNotes = { ...model.notes };
                        if (nextNotes[key]) delete nextNotes[key];
                        else nextNotes[key] = fr ? "Note locale de relecture." : "Local review note.";
                        commit({ ...model, notes: nextNotes });
                      };
                      return (
                        <div key={key}>
                          <div className={`gdf-ln${l.t === "add" ? " is-add" : l.t === "del" ? " is-del" : ""}`}>
                            <span className="gdf-sig">{l.t === "add" ? "+" : l.t === "del" ? "−" : " "}</span>
                            <span className="truncate">{l.txt}</span>
                            {l.t !== "ctx" ? <button type="button" className="gdf-nbtn" aria-pressed={hasNote} onClick={toggleNote}>{hasNote ? "✓" : "+ Note"}</button> : <span />}
                          </div>
                          <DiffLineNote note={model.notes[key]} />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <DiffCurtain
                    file={file}
                    fr={fr}
                    splitPct={curtain.pct}
                    splitRef={splitRef}
                    onCommitPct={onCommitPct}
                    pctIdleRef={pctIdleRef}
                    pctDragRef={pctDragRef}
                    handleOutRef={handleRef}
                  />
                )}
              </div>
            </SmoothHeight>
            <GitErrorNotice error={error} />
          </div>
        </div>
      </OutilFrame>
    );
  },
});
