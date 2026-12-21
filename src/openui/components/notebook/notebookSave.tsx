import { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import type { NotebookPaper } from "@/engine/notebookIntent";
import { buildNotebookPreview } from "@/storage/creationPreview";
import { CREATION_SAVED_EVENT, saveCreation } from "@/storage/savedCreations";
import { OUTIL_SCALE_STEPS, OutilContextMenu, type OutilScale } from "../outils/cadre/OutilContextMenu";
import { EASE, clamp, emitOutilToast, prefersReduced } from "../outils/cadre/outilKit";
import { animateFlyToCreationsFolder } from "./creationsFly";
import { parseStarterLines, serializeNotebookState, type NotebookState } from "./notebookModel";

export { animateFlyToCreationsFolder };
let clipboardMirror = "";
async function writeClipboard(text: string): Promise<void> {
  clipboardMirror = text;
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); } catch { /* mirror already updated */ }
  }
}
async function readClipboard(promptIfNeeded = false): Promise<string> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
    try {
      if (!promptIfNeeded && navigator.permissions?.query) {
        const st = await navigator.permissions.query({ name: "clipboard-read" as PermissionName });
        if (st.state !== "granted") return clipboardMirror;
      } else if (!promptIfNeeded) {
        return clipboardMirror;
      }
      const txt = await navigator.clipboard.readText();
      if (txt) return txt;
    } catch { /* fallback to internal mirror */ }
  }
  return clipboardMirror;
}
/** Converts the active notebook page into compact OpenUI starter lines for instant first-frame render. */
export function notebookStarterLines(nb: NotebookState): string[] {
  const page = nb.pages[nb.activeIdx] ?? nb.pages[0];
  if (!page) return [];
  const lines: string[] = [];
  for (const row of page.rows) {
    const text = row.text.trim();
    if (!text) continue;
    if (row.kind === "section") lines.push(text.toUpperCase());
    else if (row.kind === "task") lines.push(`[${row.done ? "x" : " "}] ${text}`);
    else lines.push(`• ${text}`);
  }
  for (const raw of page.freeText.split("\n")) {
    const text = raw.trim();
    if (text) lines.push(text);
  }
  return lines;
}
/** Builds the portable OpenUI Lang program persisted for a notebook creation. */
export function buildNotebookProgramCode(title: string, paper: NotebookPaper, lang: "fr" | "en", starterLines: readonly string[] = []): string {
  const safePaper: NotebookPaper = paper === "grid" || paper === "dotted" || paper === "blank" ? paper : "lined";
  const lines = starterLines.map((line) => line.trim()).filter((line) => line.length > 0).slice(0, 16);
  return `$notebook = ""\nnb = NotebookBoard(${JSON.stringify(title || "Note")}, ${JSON.stringify(safePaper)}, ${JSON.stringify(lines)}, $notebook, ${JSON.stringify(lang)})\nroot = Surface([nb])`;
}
/** Saves a torn loose sheet as a 1-page notebook creation and animates it toward the folder. */
export function saveLooseSheetCreation(title: string, previewLines: readonly string[], sheetEl: HTMLElement | null, lang: "fr" | "en" = "fr"): void {
  const safeTitle = title || "Note";
  const nb: NotebookState = {
    paperStyle: "lined",
    activeIdx: 0,
    pages: [{ id: "page-1", title: safeTitle, rows: parseStarterLines(previewLines), freeText: "", paperStyle: "lined" }],
  };
  const result = saveCreation({
    kind: "notebook", title: safeTitle, ink: "amber",
    code: buildNotebookProgramCode(title, "lined", lang, notebookStarterLines(nb)),
    state: { $notebook: serializeNotebookState(nb) }, preview: buildNotebookPreview(nb),
  });
  if (result.refused) return;
  animateFlyToCreationsFolder(sheetEl, { title: safeTitle, ink: "amber" });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CREATION_SAVED_EVENT, { detail: result }));
  }
}
/** Handles viewport-clamped header dragging for NotebookBoard while ignoring controls and action bars. */
export function startNotebookDrag(
  e: ReactPointerEvent<HTMLElement>,
  box: HTMLDivElement | null,
  dragPosRef: { current: { x: number; y: number } },
  closing: boolean,
): void {
  if (e.button !== 0 || closing || !box) return;
  if ((e.target as HTMLElement | null)?.closest("input, textarea, button, [data-no-drag]")) return;
  e.preventDefault();
  const startX = e.clientX, startY = e.clientY;
  const baseX = dragPosRef.current.x, baseY = dragPosRef.current.y;
  const initRect = box.getBoundingClientRect();
  box.dataset.dragging = "true";
  const onMove = (ev: PointerEvent) => {
    const rawDx = ev.clientX - startX, rawDy = ev.clientY - startY;
    const vw = window.innerWidth, vh = window.innerHeight, minVis = Math.min(120, initRect.width * 0.6);
    const dx = Math.max(minVis - initRect.width - initRect.left, Math.min(vw - minVis - initRect.left, rawDx));
    const dy = Math.max(8 - initRect.top, Math.min(Math.max(8, vh - 76) - initRect.top, rawDy));
    const nx = baseX + dx, ny = baseY + dy;
    dragPosRef.current = { x: nx, y: ny };
    box.style.transform = `translate3d(${nx.toFixed(1)}px, ${ny.toFixed(1)}px, 0)`;
  };
  const onUp = () => {
    delete box.dataset.dragging;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    window.removeEventListener("blur", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  window.addEventListener("blur", onUp);
}

/** Right-click menu for NotebookBoard: GPU zoom FLIP, copy/paste, save to Creations and close. */
export function useNotebookSaveMenu(opts: {
  nb: NotebookState; boxRef: RefObject<HTMLDivElement | null>; wrapRef: RefObject<HTMLDivElement | null>;
  lang: "fr" | "en"; workspaceId?: string; onAppendText: (text: string) => void; onCloseNotebook: () => void;
}): { scale: OutilScale; expanded: boolean; toggleExpand: () => void; inspectCode: () => void; save: () => void; onContextMenu: (e: ReactMouseEvent<HTMLElement>) => void; menu: JSX.Element } {
  const [menu, setMenu] = useState({ open: false, x: 0, y: 0, canPaste: false });
  const [scaleIdx, setScaleIdx] = useState(2);
  const scale: OutilScale = OUTIL_SCALE_STEPS[scaleIdx] ?? 1;
  const prevBoxRef = useRef<{ w: number; h: number } | null>(null);
  const flipAnimRef = useRef<Animation | null>(null);
  const savedIdRef = useRef<string | undefined>(opts.workspaceId?.startsWith("creation-") ? opts.workspaceId.slice("creation-".length) : undefined);
  useEffect(() => {
    const wid = opts.workspaceId;
    savedIdRef.current = wid?.startsWith("creation-") ? wid.slice("creation-".length) : undefined;
  }, [opts.workspaceId]);
  useEffect(() => () => { flipAnimRef.current?.cancel(); flipAnimRef.current = null; }, []);
  useLayoutEffect(() => {
    const wrapEl = opts.wrapRef.current, prev = prevBoxRef.current;
    prevBoxRef.current = null;
    if (!wrapEl || !prev || prefersReduced() || typeof wrapEl.animate !== "function") return;
    const next = wrapEl.getBoundingClientRect();
    if (next.width <= 0 || next.height <= 0) return;
    flipAnimRef.current?.cancel();
    flipAnimRef.current = wrapEl.animate(
      [{ transform: `scale(${clamp(prev.w / next.width, 0.5, 1.8).toFixed(4)}, ${clamp(prev.h / next.height, 0.5, 1.8).toFixed(4)})` }, { transform: "scale(1, 1)" }],
      { duration: 240, easing: EASE.morph },
    );
  }, [scaleIdx, opts.wrapRef]);
  const onContextMenu = useCallback((e: ReactMouseEvent<HTMLElement>) => {
    if (typeof window !== "undefined" && window.getSelection?.()?.toString().trim()) return;
    const target = e.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      if (target.selectionStart !== target.selectionEnd) return;
    }
    e.preventDefault();
    e.stopPropagation();
    setMenu({ open: true, x: e.clientX, y: e.clientY, canPaste: Boolean(clipboardMirror.trim()) });
    void readClipboard().then((txt) => {
      const canPaste = Boolean(txt.trim());
      setMenu((prev) => (prev.open && prev.canPaste !== canPaste ? { ...prev, canPaste } : prev));
    });
  }, []);
  const applyScaleIdx = useCallback((nextIdx: number) => {
    const clamped = clamp(nextIdx, 0, OUTIL_SCALE_STEPS.length - 1);
    if (clamped === scaleIdx) return;
    const rect = opts.wrapRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) prevBoxRef.current = { w: rect.width, h: rect.height };
    setScaleIdx(clamped);
  }, [scaleIdx, opts.wrapRef]);
  const activePage = opts.nb.pages[opts.nb.activeIdx] ?? opts.nb.pages[0];
  const copyText = activePage
    ? [activePage.title.trim(), ...notebookStarterLines(opts.nb)].filter((line) => line.length > 0).join("\n")
    : "";
  const handleSave = useCallback(() => {
    const nb = opts.nb;
    const active = nb.pages[nb.activeIdx] ?? nb.pages[0];
    const title = active?.title.trim() || nb.pages[0]?.title.trim() || "Note";
    const paper = active?.paperStyle ?? nb.paperStyle;
    const res = saveCreation({
      id: savedIdRef.current, kind: "notebook", title, ink: "amber",
      code: buildNotebookProgramCode(title, paper, opts.lang, notebookStarterLines(nb)),
      state: { $notebook: serializeNotebookState(nb) }, preview: buildNotebookPreview(nb),
    });
    if (res.refused) return;
    savedIdRef.current = res.item.id;
    animateFlyToCreationsFolder(opts.boxRef.current, { title, ink: "amber" });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(CREATION_SAVED_EVENT, { detail: res }));
    }
  }, [opts.nb, opts.lang, opts.boxRef]);
  const handleCopy = useCallback(() => {
    if (!copyText) return;
    void writeClipboard(copyText);
    emitOutilToast(opts.lang === "fr" ? "Copié." : "Copied.");
  }, [copyText, opts.lang]);
  const handlePaste = useCallback(() => {
    void readClipboard(true).then((txt) => { if (txt.trim()) opts.onAppendText(txt); });
  }, [opts.onAppendText]);
  const toggleExpand = useCallback(() => applyScaleIdx(scaleIdx >= 3 ? 2 : 3), [applyScaleIdx, scaleIdx]);
  const inspectCode = useCallback(() => {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("forma:openui-code", { detail: { toggle: true } }));
  }, []);
  return {
    scale,
    expanded: scale > 1.05,
    toggleExpand,
    inspectCode,
    save: handleSave,
    onContextMenu,
    menu: (
      <OutilContextMenu open={menu.open} x={menu.x} y={menu.y} scale={scale} lang={opts.lang}
        hasSelection={copyText.length > 0} canPaste={menu.canPaste}
        label={opts.lang === "fr" ? "Actions du carnet" : "Notebook actions"}
        onGrow={() => applyScaleIdx(scaleIdx + 1)} onShrink={() => applyScaleIdx(scaleIdx - 1)}
        onCopy={handleCopy} onPaste={handlePaste}
        onInspectCode={inspectCode}
        onSave={handleSave} onCloseWidget={opts.onCloseNotebook}
        onClose={() => setMenu((prev) => ({ ...prev, open: false }))} />
    ),
  };
}
