import { Check, ChevronDown } from "lucide-react";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import type { NotebookPaper } from "@/engine/notebookIntent";
import { FormaHostContext } from "@/openui/hostContext";
import { NotebookDrawStage } from "./NotebookDrawStage";
import { hydrateNotebookState, nextRowId, PAPER_LABELS, PAPER_ORDER, runHingedPageTurn, serializeNotebookState, type NotebookRow, type NotebookState } from "./notebookModel";
import { beginSpiralTear, spawnLooseNotebookSheet } from "./notebookTear";
import { startNotebookDrag, useNotebookSaveMenu } from "./notebookSave";
import { WidgetActionBar } from "../outils/cadre/WidgetActionBar";
import { animateFlyToExplorer, emitSaveNoteToDownloads, formatNotebookMarkdown } from "@/desktop/savedNotes";
import "@/styles/adaptiveNotebook.css";
import "@/styles/notebookBoard.css";

const schema = z.object({
  title: z.string(),
  paperStyle: z.enum(["lined", "grid", "dotted", "blank"]).default("lined"),
  lines: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

const prefersReduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
/** Real OpenUI NotebookBoard: 120Hz avatar draw, spiral tear, drag, and auto-save on close. */
export const NotebookBoard = defineComponent({
  name: "NotebookBoard",
  description:
    'Interactive spiral notebook drawn by Forma’s avatar. Use for direct notebook/notes requests AND ambiguous drafting, brain-dump, meeting-prep, study-notes, or free-writing prompts. Pass title, paperStyle ("lined" | "grid" | "dotted" | "blank"), starter lines (UPPERCASE for section, "[ ] task" for checkbox, "• item" for bullet), $notebook state bound to "", and lang ("fr" | "en").',
  props: schema,
  component: ({ props }) => {
    const field = useStateField("state", props.state);
    const host = useContext(FormaHostContext);
    const wireUid = useId().replace(/:/g, "");
    const lang: "fr" | "en" = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const reduced = prefersReduced();
    const lastSerializedRef = useRef<string>("");
    const lastPropsSigRef = useRef(JSON.stringify([props.title, props.paperStyle, props.lines]));
    const isRestored = Boolean(host?.workspaceId?.startsWith("creation-"));
    const [nb, setNb] = useState<NotebookState>(() =>
      hydrateNotebookState(typeof field.value === "string" ? field.value : "", props.title, props.paperStyle as NotebookPaper, props.lines),
    );
    const [drawing, setDrawing] = useState(() => !reduced && !isRestored && !(typeof field.value === "string" && field.value.trim().startsWith("{")));
    const [closing, setClosing] = useState(false);
    const closingRef = useRef(false);
    const [inkRowId, setInkRowId] = useState<string | null>(null);
    const dragPosRef = useRef({ x: 0, y: 0 });
    const closeNotebook = () => {
      if (closingRef.current) return;
      closingRef.current = true;
      const finishClose = () => {
        const ev = new CustomEvent("forma:outil-close", { detail: { toolId: "notebook", title: props.title }, cancelable: true });
        if (typeof window !== "undefined" && !window.dispatchEvent(ev)) return;
        host?.stop();
      };
      const saved = formatNotebookMarkdown(nb);
      if (saved) {
        emitSaveNoteToDownloads(saved);
        window.setTimeout(finishClose, animateFlyToExplorer(boxRef.current, reduced));
        return;
      }
      if (reduced) { finishClose(); return; }
      setClosing(true);
      window.setTimeout(finishClose, 280);
    };
    const boxRef = useRef<HTMLDivElement | null>(null);
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const shellRef = useRef<HTMLDivElement | null>(null);
    const paperRef = useRef<HTMLDivElement | null>(null);
    const bodyRef = useRef<HTMLDivElement | null>(null);
    const perfRef = useRef<HTMLDivElement | null>(null);
    const underShadowRef = useRef<HTMLDivElement | null>(null);
    const freeRef = useRef<HTMLTextAreaElement | null>(null);
    const wiresRef = useRef<(HTMLDivElement | null)[]>([]);
    const page = nb.pages[nb.activeIdx] ?? nb.pages[0]!;
    const currentPaper: NotebookPaper = page.paperStyle ?? nb.paperStyle;
    const commit = (next: NotebookState) => {
      const ser = serializeNotebookState(next);
      lastSerializedRef.current = ser;
      setNb(next);
      field.setValue(ser);
    };
    useEffect(() => {
      const raw = field.value;
      if (typeof raw === "string" && raw.trim().startsWith("{")) {
        if (raw === lastSerializedRef.current) return;
        lastSerializedRef.current = raw;
        setNb(hydrateNotebookState(raw, props.title, props.paperStyle as NotebookPaper, props.lines));
        setDrawing(false);
        return;
      }
      const sig = JSON.stringify([props.title, props.paperStyle, props.lines]);
      if (sig === lastPropsSigRef.current) return;
      lastPropsSigRef.current = sig;
      setNb(hydrateNotebookState("", props.title, props.paperStyle as NotebookPaper, props.lines));
    }, [field.value, props.title, props.paperStyle, props.lines]);
    const updatePage = (patch: Partial<typeof page>) => {
      const pages = nb.pages.map((p, i) => (i === nb.activeIdx ? { ...p, ...patch } : p));
      commit({ ...nb, pages });
    };
    const onAppendText = (txt: string) => updatePage({ freeText: page.freeText ? `${page.freeText}\n${txt}` : txt });
    const saveMenu = useNotebookSaveMenu({ nb, boxRef, wrapRef, lang, workspaceId: host?.workspaceId, onAppendText, onCloseNotebook: closeNotebook });
    const snapshotPage = () => ({ title: page.title, body: bodyRef.current, paperStyle: currentPaper });
    useLayoutEffect(() => {
      const el = freeRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.max(56, Math.ceil(el.scrollHeight / 28) * 28)}px`;
    }, [page.id, page.freeText, saveMenu.scale]);

    const switchPage = (nextIdx: number, dir: 1 | -1) => {
      const snap = snapshotPage(); const target = Math.max(0, Math.min(nb.pages.length - 1, nextIdx));
      if (target === nb.activeIdx) return;
      commit({ ...nb, activeIdx: target });
      runHingedPageTurn(paperRef.current, snap, dir, reduced);
    };
    const addPage = () => {
      const snap = snapshotPage(); const idx = nb.pages.length;
      const created = { id: `page-${idx + 1}`, title: `Page ${idx + 1}`, rows: [], freeText: "", paperStyle: currentPaper };
      commit({ ...nb, activeIdx: idx, pages: [...nb.pages, created] });
      runHingedPageTurn(paperRef.current, snap, 1, reduced);
    };
    const addRow = (kind: NotebookRow["kind"], afterId?: string) => {
      const id = nextRowId();
      const row: NotebookRow = { id, kind, text: kind === "section" ? (fr ? "NOUVELLE SECTION" : "NEW SECTION") : "" };
      const idx = afterId ? page.rows.findIndex((r) => r.id === afterId) : -1;
      const rows = idx >= 0 ? [...page.rows.slice(0, idx + 1), row, ...page.rows.slice(idx + 1)] : [...page.rows, row];
      setInkRowId(id);
      updatePage({ rows });
      window.setTimeout(() => {
        bodyRef.current?.querySelector<HTMLInputElement>(`[data-row-id="${id}"]`)?.focus();
        if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
      }, 16);
    };
    const removeRow = (id: string) => {
      const idx = page.rows.findIndex((r) => r.id === id);
      if (idx < 0) return;
      const rows = page.rows.filter((r) => r.id !== id);
      const focusTarget = rows[Math.max(0, idx - 1)]?.id ?? null;
      updatePage({ rows });
      window.setTimeout(() => {
        if (focusTarget) {
          const el = bodyRef.current?.querySelector<HTMLInputElement>(`[data-row-id="${focusTarget}"]`);
          if (el) {
            el.focus();
            const end = el.value.length;
            el.setSelectionRange(end, end);
          }
        } else {
          freeRef.current?.focus();
        }
      }, 16);
    };
    const onStartTear = (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      beginSpiralTear(
        e.clientX,
        e.clientY,
        { shell: shellRef.current, paper: paperRef.current, perf: perfRef.current, underShadow: underShadowRef.current, wires: wiresRef.current },
        reduced,
        (cx, cy, dx) => {
          const preview = page.rows.map((r) => `• ${r.text}`).filter((s) => s.length > 2);
          if (page.freeText.trim()) preview.push(page.freeText.trim());
          spawnLooseNotebookSheet(page.title, preview, cx, cy, dx, lang);
          if (nb.pages.length > 1) {
            const remaining = nb.pages.filter((_, i) => i !== nb.activeIdx);
            commit({ ...nb, pages: remaining, activeIdx: Math.min(nb.activeIdx, remaining.length - 1) });
          } else {
            updatePage({ title: fr ? "Nouvelle page" : "New page", rows: [], freeText: "" });
          }
        },
      );
    };
    return (
      <div className="nb-board-stage" data-testid="openui-notebook-board">
        <div ref={boxRef} className="nb-board-box" data-restored={isRestored ? "true" : undefined} style={saveMenu.scale !== 1 ? { zoom: saveMenu.scale } : undefined}>
          {!isRestored ? <NotebookDrawStage boxRef={boxRef} shellRef={shellRef} paperRef={paperRef} wiresRef={wiresRef} active={drawing} reduced={reduced} onComplete={() => setDrawing(false)} /> : null}
          <div ref={wrapRef} className={`nb-board-wrap ${closing ? "is-closing" : ""} ${reduced ? "is-reduced-fade" : ""}`}>
            <article ref={shellRef} className="nb-board-shell" aria-label={page.title || (fr ? "Carnet" : "Notebook")} onContextMenu={saveMenu.onContextMenu}>
              <div className="notebook-cover-rim" aria-hidden="true" />
              <div className="notebook-under-paper" aria-hidden="true">
                <div className="notebook-under-ruling notebook-ruling-layer" data-paper={currentPaper} />
                <div ref={underShadowRef} className="tear-under-shadow" />
              </div>
              <div className="notebook-spine" aria-hidden="true">
                {Array.from({ length: 11 }, (_, i) => (
                  <div key={i} ref={(el) => { wiresRef.current[i] = el; }} className="twin-wire-unit">
                    <svg className="twin-wire-svg" viewBox="0 0 34 22">
                      <defs>
                        <linearGradient id={`nbw-${wireUid}-${i}`} x1="0%" y1="0%" x2="0%" y2="100%">
                          <stop offset="0%" stopColor="#DDD7CE" /><stop offset="32%" stopColor="#9E9689" />
                          <stop offset="75%" stopColor="#585148" /><stop offset="100%" stopColor="#9E9689" />
                        </linearGradient>
                      </defs>
                      <rect className="nb-wire-hole" x="22" y="6" width="8" height="10" rx="2.5" />
                      {[7.2, 11.4].map((y) => (
                        <g key={y}>
                          <path d={`M 2.5 ${y + 2.5} C 1.5 ${y - 2.2}, 25.5 ${y - 2.2}, 26.5 ${y + 1.2}`} fill="none" stroke={`url(#nbw-${wireUid}-${i})`} strokeWidth="2.7" strokeLinecap="round" />
                          <path d={`M 5 ${y + 0.6} C 8 ${y - 1.3}, 21 ${y - 1.3}, 24.5 ${y + 0.4}`} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="0.8" strokeLinecap="round" />
                        </g>
                      ))}
                    </svg>
                  </div>
                ))}
              </div>
              <div ref={paperRef} className="nb-board-paper" data-paper={currentPaper}>
                <div ref={perfRef} className="tear-perf-line" aria-hidden="true" />
                <button type="button" className="nb-tear-corner" title={fr ? "Tirer vers le bas pour arracher la page" : "Pull down to tear out page"}
                  aria-label={fr ? "Arracher cette page" : "Tear out page"} onPointerDown={onStartTear}>
                  <span className="nb-tear-curl" />
                </button>
                <div className="notebook-head" onPointerDown={(e) => startNotebookDrag(e, boxRef.current, dragPosRef, closing)}>
                  <input className="notebook-title" type="text" value={page.title} aria-label={fr ? "Titre de la page" : "Page title"}
                    onChange={(e) => updatePage({ title: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); freeRef.current?.focus(); } }} />
                  <div className="notebook-head-actions">
                    <button type="button" className="notebook-ruling-btn"
                      aria-label={fr ? `Style de papier : ${PAPER_LABELS[lang][currentPaper]}. Changer` : `Paper style: ${PAPER_LABELS[lang][currentPaper]}. Change`}
                      onClick={() => {
                        const snap = snapshotPage();
                        const next = PAPER_ORDER[(PAPER_ORDER.indexOf(currentPaper) + 1) % PAPER_ORDER.length]!;
                        updatePage({ paperStyle: next });
                        runHingedPageTurn(paperRef.current, snap, 1, reduced);
                      }}>
                      <span>{PAPER_LABELS[lang][currentPaper]}</span>
                      <ChevronDown className="notebook-ruling-chev" size={12} strokeWidth={2} aria-hidden="true" />
                    </button>
                    <WidgetActionBar variant="inline" lang={lang} expanded={saveMenu.expanded}
                      closeLabel={fr ? "Fermer le carnet" : "Close notebook"} closeButtonClassName="notebook-close-btn"
                      onInspectCode={saveMenu.inspectCode} onSave={saveMenu.save} onToggleExpand={saveMenu.toggleExpand} onClose={closeNotebook} />
                  </div>
                </div>
                <div ref={bodyRef} className="notebook-sheet-body">
                  <div className="nb-board-content">
                    <div className="notebook-ruling-layer nb-board-ruling-bg" data-paper={currentPaper} aria-hidden="true" />
                    {page.rows.map((row) => (
                      <div key={row.id} className={`nb-item-row ${row.kind === "task" ? "nb-task-row" : ""} ${row.kind === "task" && row.done ? "is-done" : ""} ${inkRowId === row.id ? "ink-write" : ""}`}>
                        {row.kind === "task" && (
                          <button type="button" role="checkbox" aria-checked={Boolean(row.done)}
                            aria-label={row.done ? (fr ? `Marquer non fait : ${row.text || "tâche"}` : `Mark incomplete: ${row.text || "task"}`) : (fr ? `Marquer fait : ${row.text || "tâche"}` : `Mark done: ${row.text || "task"}`)}
                            className={`nb-check ${row.done ? "checked" : ""}`}
                            onClick={() => updatePage({ rows: page.rows.map((r) => r.id === row.id ? { ...r, done: !r.done } : r) })}>
                            {row.done && <Check size={12} strokeWidth={2.5} aria-hidden="true" />}
                          </button>
                        )}
                        {row.kind === "bullet" && <span className="nb-bullet-dot" aria-hidden="true" />}
                        <span className="nb-line-wrap">
                          {row.kind === "task" && <span className="nb-strike-ghost" aria-hidden="true">{row.text}</span>}
                          <input data-row-id={row.id} className={row.kind === "section" ? "nb-sec-title" : "nb-line-input"} value={row.text}
                            aria-label={row.kind === "section" ? (fr ? "Titre de section" : "Section heading") : row.kind === "task" ? (fr ? "Tâche" : "Task") : (fr ? "Note" : "Note")}
                            placeholder={fr ? "Écrire…" : "Write…"}
                            onChange={(e) => updatePage({ rows: page.rows.map((r) => r.id === row.id ? { ...r, text: e.target.value } : r) })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") { e.preventDefault(); addRow(row.kind === "task" ? "task" : "bullet", row.id); }
                              else if ((e.key === "Backspace" || e.key === "Delete") && row.text.length === 0) { e.preventDefault(); removeRow(row.id); }
                            }} />
                        </span>
                        {row.time && <span className="nb-badge">{row.time}</span>}
                      </div>
                    ))}
                    <textarea ref={freeRef} className="nb-board-free" rows={2} value={page.freeText}
                      aria-label={fr ? "Notes libres" : "Freeform notes"}
                      placeholder={fr ? "Écrire librement ici…" : "Write freely here…"}
                      onChange={(e) => {
                        updatePage({ freeText: e.target.value });
                        window.requestAnimationFrame(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight; });
                      }} />
                  </div>
                </div>

                <div className="notebook-footer">
                  <div className="flex items-center gap-1">
                    <button type="button" className="nb-mini-btn" onClick={() => addRow("section")}>+ Section</button>
                    <button type="button" className="nb-mini-btn" onClick={() => addRow("bullet")}>{fr ? "+ Puce" : "+ Bullet"}</button>
                  </div>
                  <div className="nb-page-nav">
                    {nb.activeIdx > 0 && <button type="button" className="nb-mini-btn" aria-label={fr ? "Page précédente" : "Previous page"} onClick={() => switchPage(nb.activeIdx - 1, -1)}>‹</button>}
                    <span>{`Page ${nb.activeIdx + 1}/${nb.pages.length}`}</span>
                    <button type="button" className="nb-mini-btn" aria-label={nb.activeIdx < nb.pages.length - 1 ? (fr ? "Page suivante" : "Next page") : (fr ? "Nouvelle page" : "New page")}
                      onClick={() => (nb.activeIdx < nb.pages.length - 1 ? switchPage(nb.activeIdx + 1, 1) : addPage())}>
                      {nb.activeIdx < nb.pages.length - 1 ? "›" : "+"}
                    </button>
                  </div>
                </div>
              </div>
            </article>
          </div>
        </div>
        {saveMenu.menu}
      </div>
    );
  },
});
