/* G07 · GitHubDiffLens — Loupe Avant/Après réelle (git diff / PR diff) : rideau 120Hz + résumé + lignes. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { usePanelPresence } from "@/components/studio/Popup";
import "@/styles/outils-git.css";
import "@/styles/outils-github.css";
import { OutilFrame, SmoothHeight, anim, clamp, EASE } from "../cadre";
import { LiquidTime } from "../temps/LiquidTime";
import { useGitToolState } from "../git/gitShared";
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
const rovingProps = (r: ReturnType<typeof useRovingHighlight>) => ({
  ref: r.containerRef, onPointerMove: r.onPointerMove, onPointerLeave: r.onPointerLeave,
  onFocusCapture: r.onFocusCapture, onBlurCapture: r.onBlurCapture,
});

function DiffLineNote({ note }: { note: string | undefined }) {
  const open = Boolean(note);
  const [shown, setShown] = useState(note ?? "");
  if (note && note !== shown) setShown(note);
  const present = usePanelPresence(open, 280);
  return (
    <div className="forma-liquid-expand" data-open={open ? "true" : "false"} aria-hidden={!open} inert={!open}>
      <div className="forma-liquid-inner">
        {present ? <div className="gdf-note">{note ?? shown}</div> : null}
      </div>
    </div>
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

    const { files: liveFiles, loading, refresh } = useLiveDiffFiles(title, lang);
    const isLive = liveFiles !== null;
    const files = isLive ? liveFiles : buildDefaultDiffFiles(lang).map((f) => fr ? f : {
      ...f, before: localizeEn(f.before), after: localizeEn(f.after),
      lines: f.lines.map((l) => ({ ...l, txt: localizeEn(l.txt) })),
    });
    const fallback = useCallback((): DiffState => ({ fileIdx: 0, mode: props.mode, notes: {} }), [props.mode]);
    const [model, commit] = useGitToolState("gh-diff", seedKey, field, readOnly, isDiffState, fallback, true);

    const [splitPct, setSplitPct] = useState(48);
    const splitRef = useRef(0.52);
    const curtRef = useRef<HTMLDivElement | null>(null);
    const afterRef = useRef<HTMLDivElement | null>(null);
    const handleRef = useRef<HTMLDivElement | null>(null);
    const dragRef = useRef<{ rect: DOMRect; pid: number } | null>(null);
    const rafRef = useRef(0);
    const pendingURef = useRef<number | null>(null);
    const modeRoving = useRovingHighlight(".gt-tab");
    const fileRoving = useRovingHighlight(".gt-tab");

    const activeIdx = files.length > 0 ? clamp(model.fileIdx, 0, files.length - 1) : 0;
    const file = files[activeIdx] ?? null;

    const paintCurtain = useCallback((u: number, wPx?: number) => {
      const s = clamp(u, 0.08, 0.92);
      splitRef.current = s;
      const w = wPx || curtRef.current?.clientWidth || 432;
      const hx = clamp(s * w - 1, 16, Math.max(16, w - 18));
      const clipPct = clamp(((hx + 1) / Math.max(1, w)) * 100, 0, 100);
      if (afterRef.current) afterRef.current.style.clipPath = `inset(0 0 0 ${clipPct.toFixed(2)}%)`;
      if (handleRef.current) handleRef.current.style.transform = `translate3d(${hx.toFixed(1)}px, 0, 0)`;
      const nextPct = Math.round((1 - s) * 100);
      setSplitPct((prev) => (prev === nextPct ? prev : nextPct));
    }, []);

    const scheduleCurtain = useCallback((u: number) => {
      pendingURef.current = u;
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        if (pendingURef.current === null) return;
        const next = pendingURef.current;
        pendingURef.current = null;
        paintCurtain(next);
      });
    }, [paintCurtain]);

    useLayoutEffect(() => { if (model.mode === "curtain" && file) paintCurtain(splitRef.current); }, [model.mode, activeIdx, file, paintCurtain]);

    const endDrag = useCallback((el?: HTMLElement | null) => {
      if (!dragRef.current) return;
      const pid = dragRef.current.pid;
      dragRef.current = null;
      try { el?.releasePointerCapture(pid); } catch { /* ignore */ }
    }, []);

    const fileId = file?.id ?? "empty";
    useEffect(() => {
      const onWinEnd = () => endDrag();
      let roRaf = 0;
      const syncSize = () => {
        if (roRaf) return;
        roRaf = requestAnimationFrame(() => { roRaf = 0; if (model.mode === "curtain") paintCurtain(splitRef.current); });
      };
      const el = curtRef.current;
      const ro = typeof ResizeObserver === "function" && el ? new ResizeObserver(syncSize) : null;
      if (el) ro?.observe(el);
      window.addEventListener("pointerup", onWinEnd);
      window.addEventListener("pointercancel", onWinEnd);
      window.addEventListener("blur", onWinEnd);
      window.addEventListener("resize", syncSize);
      return () => {
        ro?.disconnect();
        if (roRaf) cancelAnimationFrame(roRaf);
        if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = 0; }
        window.removeEventListener("pointerup", onWinEnd);
        window.removeEventListener("pointercancel", onWinEnd);
        window.removeEventListener("blur", onWinEnd);
        window.removeEventListener("resize", syncSize);
      };
    }, [endDrag, model.mode, fileId, paintCurtain]);

    const onSignature = useCallback(() => {
      anim(handleRef.current, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 280, easing: EASE.settle });
    }, []);

    const adds = file ? (file.plus ?? file.lines.filter((l) => l.t === "add").length) : 0;
    const dels = file ? (file.minus ?? file.lines.filter((l) => l.t === "del").length) : 0;
    const badgeTxt = !file ? (fr ? "0 fichier" : "0 files")
      : model.mode === "curtain" ? (fr ? `${splitPct} % après` : `${splitPct}% after`)
        : model.mode === "summary" ? `${files.length} ${fr ? `fichier${files.length > 1 ? "s" : ""}` : `file${files.length > 1 ? "s" : ""}`}`
          : `+${adds} −${dels}`;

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
            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
              <h3 className="ttl truncate" data-ink="">{title}</h3>
              {!isLive ? <span className="gtm-sub">{loading ? (fr ? "Chargement du diff…" : "Loading diff…") : (fr ? "Démo" : "Demo")}</span> : null}
            </div>
            <div className="gt-tabs forma-roving-host" {...rovingProps(modeRoving)}>
              <RovingPill style={modeRoving.pillStyle} />
              {(["summary", "lines", "curtain"] as const).map((m) => (
                <button key={m} type="button" className="gt-tab" aria-pressed={model.mode === m} onClick={() => commit({ ...model, mode: m })}>
                  {m === "summary" ? (fr ? "Résumé" : "Summary") : m === "lines" ? (fr ? "Lignes" : "Lines") : (fr ? "Rideau" : "Curtain")}
                </button>
              ))}
            </div>
          </div>

          <div className="gdf-bar">
            {files.length > 0 ? (
              <div className="gt-tabs forma-roving-host" {...rovingProps(fileRoving)}>
                <RovingPill style={fileRoving.pillStyle} />
                {files.map((f, i) => (
                  <button key={f.id} type="button" className="gt-tab" title={f.fullPath ?? f.label} aria-pressed={i === activeIdx} onClick={() => commit({ ...model, fileIdx: i })}>
                    <span>{f.label}</span>
                    {f.plus !== undefined ? <span className="num text-[12px] opacity-75">+{f.plus} −{f.minus ?? 0}</span> : null}
                  </button>
                ))}
              </div>
            ) : <span className="gt-meta">{fr ? "Copie de travail propre" : "Clean working tree"}</span>}
            <div className="flex items-center gap-1.5">
              <span className="gt-badge is-ink num" data-role="pctBadge"><LiquidTime text={badgeTxt} running={false} done={false} /></span>
              <button type="button" className="chip" disabled={loading} onClick={refresh}>{fr ? "Actualiser" : "Refresh"}</button>
            </div>
          </div>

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
                <div className="gdf-lines max-h-[240px] overflow-y-auto">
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
                          {l.t !== "ctx" ? <button type="button" className="gdf-nbtn" onClick={toggleNote}>{hasNote ? "✓" : "+ Note"}</button> : <span />}
                        </div>
                        <DiffLineNote note={model.notes[key]} />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div
                  ref={curtRef} className="gdf-curt" data-no-drag="" tabIndex={0} role="slider"
                  aria-label={fr ? "Rideau avant après" : "Before and after curtain"}
                  aria-valuemin={8} aria-valuemax={92} aria-valuenow={splitPct}
                  onKeyDown={(e) => {
                    const step = e.shiftKey ? 0.1 : 0.04;
                    const next = e.key === "ArrowLeft" ? splitRef.current - step : e.key === "ArrowRight" ? splitRef.current + step : e.key === "Home" ? 0.08 : e.key === "End" ? 0.92 : null;
                    if (next !== null) { e.preventDefault(); e.stopPropagation(); paintCurtain(next); }
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    dragRef.current = { rect, pid: e.pointerId };
                    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
                    paintCurtain((e.clientX - rect.left) / Math.max(1, rect.width));
                  }}
                  onPointerMove={(e) => {
                    if (!dragRef.current) return;
                    const r = dragRef.current.rect;
                    scheduleCurtain((e.clientX - r.left) / Math.max(1, r.width));
                  }}
                  onPointerUp={(e) => endDrag(e.currentTarget)}
                  onPointerCancel={(e) => endDrag(e.currentTarget)}
                >
                  <div className="gdf-pane gdf-before">
                    <div className="gdf-ptop"><span className="sec" style={{ color: "var(--verm)" }}>{fr ? "Avant" : "Before"}</span><span className="text-[12px] text-[var(--fg-muted)] truncate">{file.beforeNote}</span></div>
                    <div className="gdf-pcard">
                      <strong className="text-[13px] truncate">{file.beforeTitle}</strong>
                      <pre className="gdf-pcode">{file.before}</pre>
                      <span className="gdf-ppill is-old">{fr ? "Avant modif" : "Before edit"}</span>
                    </div>
                  </div>
                  <div ref={afterRef} className="gdf-pane gdf-after">
                    <div className="gdf-ptop"><span className="text-[12px] text-[var(--fg-muted)] truncate">{file.afterNote}</span><span className="sec" style={{ color: "var(--forest)" }}>{fr ? "Après" : "After"}</span></div>
                    <div className="gdf-pcard">
                      <strong className="text-[13px] truncate" style={{ color: "var(--forest)" }}>{file.afterTitle}</strong>
                      <pre className="gdf-pcode">{file.after}</pre>
                      <span className="gdf-ppill is-new">{fr ? "Après modif ✓" : "After edit ✓"}</span>
                    </div>
                  </div>
                  <div ref={handleRef} className="gdf-handle" />
                </div>
              )}
            </div>
          </SmoothHeight>
        </div>
      </OutilFrame>
    );
  },
});
