import { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX, type MouseEvent as ReactMouseEvent, type RefObject } from "react";
import type { NotebookPaper } from "@/engine/notebookIntent";
import { buildNotebookPreview } from "@/storage/creationPreview";
import { CREATION_SAVED_EVENT, saveCreation } from "@/storage/savedCreations";
import { OUTIL_SCALE_STEPS, OutilContextMenu, type OutilScale } from "../outils/cadre/OutilContextMenu";
import { EASE, clamp, emitOutilToast, prefersReduced } from "../outils/cadre/outilKit";
import { parseStarterLines, serializeNotebookState, type NotebookState } from "./notebookModel";

type FlyInk = "amber" | "prussian" | "terra" | "forest" | "verm";
interface FlyOptions { readonly title?: string; readonly ink?: FlyInk; }
const INK_VARS: Record<FlyInk, string> = {
  amber: "var(--ink-amber)", prussian: "var(--ink-steel)", terra: "var(--ink-iris)",
  forest: "var(--ink-teal)", verm: "var(--ink-coral)",
};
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
function findCreationsTarget(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-creations-target="active"]')
    ?? document.querySelector<HTMLElement>('[data-creations-target]:not([data-hidden="true"])');
}
function pulseCreationsTarget(target: HTMLElement | null, reduced: boolean): void {
  if (!target || reduced) return;
  target.classList.add("is-receiving");
  window.setTimeout(() => target.classList.remove("is-receiving"), 440);
  if (typeof target.animate !== "function") return;
  target.animate(
    [{ transform: "scale(1)" }, { transform: "translate3d(0, -5px, 0) scale(1.1)", offset: 0.45 },
      { transform: "translate3d(0, 1px, 0) scale(0.97)", offset: 0.78 }, { transform: "scale(1)" }],
    { duration: 400, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  );
}
function createFlyGhost(rect: DOMRect, opts?: FlyOptions): HTMLDivElement {
  const inkVar = INK_VARS[opts?.ink ?? "amber"];
  const w = Math.min(rect.width, 280), h = Math.min(rect.height, 210);
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const ghost = document.createElement("div");
  ghost.className = "sf-fly-ghost";
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.cssText = [
    "position:fixed", `left:${(cx - w / 2).toFixed(1)}px`, `top:${(cy - h / 2).toFixed(1)}px`,
    `width:${w.toFixed(1)}px`, `height:${h.toFixed(1)}px`, "pointer-events:none", "z-index:2147483000",
    "border-radius:14px", "overflow:hidden", "display:grid", "align-content:center", "gap:8px",
    "padding:16px", "box-sizing:border-box", "background:var(--sf-card-bg, var(--paper, var(--surface)))",
    "border:1px solid var(--line-strong)", `border-top:3px solid ${inkVar}`,
    "box-shadow:var(--shadow-z3)", "opacity:0", "transform-origin:center", "will-change:transform,opacity",
  ].join(";");
  const titleText = opts?.title?.trim();
  if (titleText) {
    const title = ghost.appendChild(document.createElement("span"));
    title.textContent = titleText;
    title.style.cssText = "display:block;font-size:12px;font-weight:600;color:var(--sf-card-ink, var(--fg));font-family:var(--font-sans);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
  }
  for (const widthPct of [76, 96, 58]) {
    const line = ghost.appendChild(document.createElement("span"));
    line.style.cssText = `display:block;height:3px;border-radius:999px;width:${widthPct}%;background:var(--line-strong);opacity:0.55;`;
  }
  return ghost;
}
/** Sends a compact card ghost along a smooth GPU arc toward the Creations folder and pulses the target. */
export function animateFlyToCreationsFolder(sourceEl: HTMLElement | null, opts?: FlyOptions): void {
  if (typeof window === "undefined") return;
  const reduced = prefersReduced();
  const target = typeof document !== "undefined" ? findCreationsTarget() : null;
  const pulseTarget = () => pulseCreationsTarget(target, reduced);
  if (reduced || !sourceEl || typeof document === "undefined") { pulseTarget(); return; }
  const rect = sourceEl.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) { pulseTarget(); return; }
  const recoil = sourceEl.querySelector<HTMLElement>(".nb-board-wrap, .obj") ?? sourceEl;
  if ((recoil !== sourceEl || !sourceEl.style.transform) && typeof recoil.animate === "function") {
    recoil.animate(
      [{ transform: "scale(1)" }, { transform: "scale(0.97)", offset: 0.4 }, { transform: "scale(1)" }],
      { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }
  const targetRect = target ? target.getBoundingClientRect() : null;
  const hasTarget = Boolean(targetRect && targetRect.width > 0 && targetRect.height > 0);
  const tx = hasTarget && targetRect ? targetRect.left + targetRect.width / 2 : 48;
  const ty = hasTarget && targetRect ? targetRect.top + targetRect.height / 2 : window.innerHeight - 48;
  const dx = tx - (rect.left + rect.width / 2);
  const dy = ty - (rect.top + rect.height / 2);
  const lift = Math.max(24, Math.min(96, Math.abs(dx) * 0.18 + 40));
  const ghost = createFlyGhost(rect, opts);
  document.body.appendChild(ghost);
  let done = false;
  let fallback = 0;
  const cleanup = () => {
    if (done) return;
    done = true; window.clearTimeout(fallback); ghost.remove();
  };
  fallback = window.setTimeout(cleanup, 880);
  const anim = typeof ghost.animate === "function"
    ? ghost.animate(
        [
          { transform: "translate3d(0, 0, 0) scale(0.96) rotate(0deg)", opacity: 0.25 },
          { transform: "translate3d(0, -14px, 0) scale(1.04) rotate(-1.5deg)", opacity: 0.98, offset: 0.16 },
          { transform: `translate3d(${(dx * 0.42).toFixed(1)}px, ${(dy * 0.34 - lift).toFixed(1)}px, 0) scale(0.76) rotate(-3deg)`, opacity: 0.95, offset: 0.54 },
          { transform: `translate3d(${(dx * 0.86).toFixed(1)}px, ${(dy * 0.8 - lift * 0.25).toFixed(1)}px, 0) scale(0.32) rotate(1.5deg)`, opacity: 0.72, offset: 0.86 },
          { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(0.14) rotate(0deg)`, opacity: 0 },
        ],
        { duration: 760, easing: "cubic-bezier(0.25, 0.1, 0.25, 1)", fill: "both" },
      )
    : null;
  if (anim) anim.onfinish = cleanup; else cleanup();
  window.setTimeout(pulseTarget, 600);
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
  const safePaper = paper === "grid" ? "grid" : "lined";
  const lines = starterLines.map((line) => line.trim()).filter((line) => line.length > 0).slice(0, 16);
  return `$notebook = ""\nnb = NotebookBoard(${JSON.stringify(title || "Note")}, ${JSON.stringify(safePaper)}, ${JSON.stringify(lines)}, $notebook, ${JSON.stringify(lang)})\nroot = Surface([nb])`;
}
/** Saves a torn loose sheet as a 1-page notebook creation and animates it toward the folder. */
export function saveLooseSheetCreation(title: string, previewLines: readonly string[], sheetEl: HTMLElement | null): void {
  const safeTitle = title || "Note";
  const nb: NotebookState = {
    paperStyle: "lined",
    activeIdx: 0,
    pages: [{ id: "page-1", title: safeTitle, rows: parseStarterLines(previewLines), freeText: "", paperStyle: "lined" }],
  };
  const result = saveCreation({
    kind: "notebook", title: safeTitle, ink: "amber",
    code: buildNotebookProgramCode(title, "lined", "fr", notebookStarterLines(nb)),
    state: { $notebook: serializeNotebookState(nb) }, preview: buildNotebookPreview(nb),
  });
  animateFlyToCreationsFolder(sheetEl, { title: safeTitle, ink: "amber" });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CREATION_SAVED_EVENT, { detail: result }));
  }
}
/** Right-click menu for NotebookBoard: GPU zoom FLIP, copy/paste, save to Creations and close. */
export function useNotebookSaveMenu(opts: {
  nb: NotebookState; boxRef: RefObject<HTMLDivElement | null>; wrapRef: RefObject<HTMLDivElement | null>;
  lang: "fr" | "en"; workspaceId?: string; onAppendText: (text: string) => void; onCloseNotebook: () => void;
}): { scale: OutilScale; onContextMenu: (e: ReactMouseEvent<HTMLElement>) => void; menu: JSX.Element } {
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
    savedIdRef.current = res.item.id;
    animateFlyToCreationsFolder(opts.boxRef.current, { title, ink: "amber" });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(CREATION_SAVED_EVENT, { detail: res }));
    }
  }, [opts.nb, opts.lang, opts.boxRef]);
  const handleCopy = useCallback(() => {
    if (!copyText) return;
    void writeClipboard(copyText);
    emitOutilToast("Copié.");
  }, [copyText]);
  const handlePaste = useCallback(() => {
    void readClipboard(true).then((txt) => { if (txt.trim()) opts.onAppendText(txt); });
  }, [opts.onAppendText]);
  return {
    scale,
    onContextMenu,
    menu: (
      <OutilContextMenu open={menu.open} x={menu.x} y={menu.y} scale={scale}
        hasSelection={copyText.length > 0} canPaste={menu.canPaste}
        label={opts.lang === "fr" ? "Actions du carnet" : "Notebook actions"}
        onGrow={() => applyScaleIdx(scaleIdx + 1)} onShrink={() => applyScaleIdx(scaleIdx - 1)}
        onCopy={handleCopy} onPaste={handlePaste}
        onSave={handleSave} onCloseWidget={opts.onCloseNotebook}
        onClose={() => setMenu((prev) => ({ ...prev, open: false }))} />
    ),
  };
}
