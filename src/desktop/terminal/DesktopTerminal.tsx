/**
 * A Terminal on the desktop, running `npm run dev`: the most common place where logs live.
 * Like every desktop window it is linkable (`data-link-window`); as an app it gives the link
 * its whole output and the project files, so the AI can propose real patches.
 */
import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type ClipboardEvent, type CSSProperties, type FormEvent, type JSX, type PointerEvent as ReactPointerEvent,
} from "react";
import { flushSync } from "react-dom";
import { SquareTerminal, X } from "lucide-react";
import { usePanelPresence } from "@/components/studio/Popup";
import type { DesktopIconItem } from "../DesktopIcons";
import { nextWindowZ } from "../desktopLayout";
import { LINK_ATTR } from "../link/windowTargets";
import { useLinkProvider, type LinkFiles } from "../link/linkProviders";
import type { WinBox } from "../link/linkTypes";
import { listFiles, PRIVATE_FILES, readFile, SERVER_CHECKS, writeFile } from "./projectFs";
import {
  BANNER, bootLines, clockOf, executeTerminalInput, formatTerminalRead, linesFromRawOutput,
  runTerminal, TERMINAL_COMMAND, TERMINAL_CWD, TERMINAL_PROJECT, type TermLine,
} from "./terminalFeed";
import "@/styles/terminal.css";

/** The project files the link may read and patch; `.env` stays private. */
const FILES: LinkFiles = {
  list: listFiles, read: readFile, write: writeFile, privatePaths: PRIVATE_FILES,
  verify: (path) => path === "src/content/lumen.md" ? SERVER_CHECKS.lumenDate() : path === "src/pages/api/contact.ts" ? SERVER_CHECKS.contactGuard() : null,
};

const MAX_LINES = 120;
const TASKBAR = 48;
const AUTO_SCROLL_EPS = 40;
const bottomInset = (): number => (typeof document !== "undefined" && document.documentElement.dataset.shell === "native" ? 0 : TASKBAR);

function clampBox(b: WinBox): WinBox {
  const vw = window.innerWidth, vh = window.innerHeight, inset = bottomInset();
  const minW = Math.min(280, Math.max(120, vw - 24)), minH = Math.min(180, Math.max(100, vh - inset - 24));
  const w = Math.max(minW, Math.min(b.w, Math.max(minW, vw - 24)));
  const h = Math.max(minH, Math.min(b.h, Math.max(minH, vh - inset - 24)));
  const x = Math.min(Math.max(12, b.x), Math.max(12, vw - w - 12));
  const y = Math.min(Math.max(8, b.y), Math.max(8, vh - inset - h - 8));
  return w === b.w && h === b.h && x === b.x && y === b.y ? b : { x, y, w, h };
}

function firstBox(): WinBox {
  const vw = window.innerWidth, vh = window.innerHeight, inset = bottomInset();
  const w = Math.max(Math.min(280, vw - 24), Math.min(600, vw - 24));
  const h = Math.max(Math.min(180, vh - inset - 24), Math.min(380, vh - inset - 170));
  const room = vw - w >= 460;
  return clampBox({ w, h, x: Math.round(room ? Math.max(120, (vw - w - 418) / 2) : (vw - w) / 2), y: Math.round(Math.min(150, Math.max(8, (vh - inset - h) / 2))) });
}

function TerminalGlyph() { return <span className="wd-term-glyph" aria-hidden="true"><i>&gt;</i>_</span>; }

export interface DesktopTerminalProps { lang: "fr" | "en"; topZ: () => number }

/** The desktop icon and the window. */
export function useDesktopTerminal({ lang, topZ }: DesktopTerminalProps): { icon: DesktopIconItem; element: JSX.Element | null } {
  const [open, setOpen] = useState(false);
  const [z, setZ] = useState(0);
  const zRef = useRef(topZ), zValRef = useRef(0);
  zRef.current = topZ;
  const reduced = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const present = usePanelPresence(open, reduced ? 0 : 190);
  const raise = useCallback(() => {
    const floor = zRef.current();
    if (zValRef.current > 0 && zValRef.current >= floor) return;
    const next = nextWindowZ(floor);
    zValRef.current = next; setZ(next);
  }, []);
  const icon = useMemo<DesktopIconItem>(() => ({ id: "terminal", label: "Terminal", icon: <TerminalGlyph />, run: () => { setOpen(true); raise(); } }), [raise]);
  return { icon, element: present ? <TerminalWindow lang={lang} zIndex={z} closing={!open} onFocus={raise} onClose={() => setOpen(false)} /> : null };
}

interface TerminalWindowProps { lang: "fr" | "en"; zIndex: number; closing: boolean; onFocus: () => void; onClose: () => void }

function TerminalWindow({ lang, zIndex, closing, onFocus, onClose }: TerminalWindowProps): JSX.Element {
  const fr = lang === "fr";
  const [box, setBox] = useState<WinBox>(firstBox);
  const [lines, setLines] = useState<TermLine[]>(() => bootLines(undefined, lang));
  const [showBanner, setShowBanner] = useState(true);
  const [lastCmd, setLastCmd] = useState(TERMINAL_COMMAND);
  const [draft, setDraft] = useState("");
  const linesRef = useRef(lines), showBannerRef = useRef(showBanner), lastCmdRef = useRef(lastCmd);
  linesRef.current = lines; showBannerRef.current = showBanner; lastCmdRef.current = lastCmd;
  const freshIdsRef = useRef<Set<string>>(new Set());
  const anchorRef = useRef<{ id: string; top: number } | null>(null);
  const winRef = useRef<HTMLDivElement | null>(null), barRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null), inputRef = useRef<HTMLInputElement | null>(null);
  const stickBottomRef = useRef(true);
  const grab = useRef<{ id: number; sx: number; sy: number; bx: number; by: number; x: number; y: number; bw: number; raf: number } | null>(null);

  useLinkProvider("terminal", {
    place: TERMINAL_CWD,
    read: () => formatTerminalRead(linesRef.current, {
      banner: showBannerRef.current ? BANNER : [],
      cwd: TERMINAL_CWD,
      command: showBannerRef.current ? TERMINAL_COMMAND : lastCmdRef.current,
      lang,
    }),
    files: FILES,
  });

  const appendLines = useCallback((added: readonly TermLine[], forceBottom = false) => {
    if (!added.length) return;
    if (forceBottom) stickBottomRef.current = true;
    const cur = linesRef.current, el = scrollRef.current;
    if (!stickBottomRef.current && el && cur.length + added.length > MAX_LINES) {
      const keep = cur[cur.length + added.length - MAX_LINES];
      const node = keep ? el.querySelector<HTMLElement>(`[data-lid="${keep.id}"]`) : null;
      anchorRef.current = keep && node ? { id: keep.id, top: node.offsetTop } : null;
    } else anchorRef.current = null;
    freshIdsRef.current = new Set(added.map((l) => l.id));
    setLines((prev) => [...prev, ...added].slice(-MAX_LINES));
  }, []);

  // Keep window inside viewport without jumping y to 120 or crushing width/height <= 0.
  useEffect(() => {
    const fit = () => setBox(clampBox);
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  useEffect(() => (closing ? undefined : runTerminal((line) => appendLines([line]), lang)), [closing, appendLines, lang]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (stickBottomRef.current) { el.scrollTop = el.scrollHeight; anchorRef.current = null; return; }
    const a = anchorRef.current;
    if (!a) return;
    anchorRef.current = null;
    const node = el.querySelector<HTMLElement>(`[data-lid="${a.id}"]`);
    if (node) el.scrollTop = Math.max(0, el.scrollTop + (node.offsetTop - a.top));
  }, [lines]);

  // Titlebar drag: GPU translate3d on move, safe pointerId/capture/blur cleanup, 0-frame commit on release.
  const endDrag = useCallback((e?: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    const g = grab.current, el = winRef.current;
    if (!g || (e && e.pointerId !== g.id)) return;
    if (g.raf) window.cancelAnimationFrame(g.raf);
    grab.current = null;
    try { barRef.current?.releasePointerCapture(g.id); } catch { /* already released */ }
    if (!cancelled && (g.x !== g.bx || g.y !== g.by)) {
      const commit = () => setBox((b) => ({ ...b, x: g.x, y: g.y }));
      if (el?.isConnected) flushSync(commit); else commit();
    }
    if (el) { el.style.transform = ""; delete el.dataset.dragging; }
  }, []);

  useEffect(() => {
    const onBlur = () => endDrag();
    window.addEventListener("blur", onBlur);
    return () => { window.removeEventListener("blur", onBlur); if (grab.current?.raf) window.cancelAnimationFrame(grab.current.raf); grab.current = null; };
  }, [endDrag]);

  const onBarDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("button")) return;
    const bw = winRef.current?.offsetWidth || box.w;
    grab.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, bx: box.x, by: box.y, x: box.x, y: box.y, bw, raf: 0 };
    if (winRef.current) winRef.current.dataset.dragging = "true";
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onBarMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId || !winRef.current) return;
    g.x = Math.round(Math.min(Math.max(g.bx + (e.clientX - g.sx), 80 - g.bw), window.innerWidth - 80));
    g.y = Math.round(Math.min(Math.max(g.by + (e.clientY - g.sy), 8), window.innerHeight - bottomInset() - 40));
    if (!g.raf) g.raf = window.requestAnimationFrame(() => { g.raf = 0; const cur = grab.current, el = winRef.current; if (cur && el) el.style.transform = `translate3d(${cur.x - cur.bx}px, ${cur.y - cur.by}px, 0)`; });
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = executeTerminalInput(draft, { cwd: TERMINAL_CWD, lang });
    setDraft("");
    if (res.clear) {
      setShowBanner(false); freshIdsRef.current = new Set(); anchorRef.current = null;
      stickBottomRef.current = true; setLines([]);
      return;
    }
    if (res.restartDev) {
      setShowBanner(true); setLastCmd(TERMINAL_COMMAND); stickBottomRef.current = true;
      freshIdsRef.current = new Set(res.lines.map((l) => l.id)); anchorRef.current = null;
      setLines(res.lines.slice(-MAX_LINES));
      return;
    }
    if (res.commandLabel) setLastCmd(res.commandLabel);
    if (res.lines.length) appendLines(res.lines, true);
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text");
    if (!/[\r\n]/.test(pasted)) return;
    e.preventDefault();
    const added = linesFromRawOutput(draft ? `${draft}${pasted}` : pasted);
    setDraft("");
    appendLines(added, true);
  };

  const title = `${showBanner ? TERMINAL_COMMAND : lastCmd} — ${TERMINAL_PROJECT}`;
  return (
    <div ref={winRef} className="ft-win" data-testid="desktop-terminal" data-closing={closing ? "true" : undefined} role="dialog" aria-label={`Terminal · ${title}`}
      {...{ [LINK_ATTR]: "terminal" }} data-link-title="Terminal"
      style={{ left: box.x, top: box.y, width: box.w, height: box.h, zIndex } as CSSProperties}
      onPointerDown={(e) => { if (!(e.target as Element).closest(".ft-x")) onFocus(); }}>
      <div ref={barRef} className="ft-bar" onPointerDown={onBarDown} onPointerMove={onBarMove} onPointerUp={(e) => endDrag(e, false)} onPointerCancel={(e) => endDrag(e, true)} onLostPointerCapture={(e) => endDrag(e, true)}>
        <span className="ft-tab"><SquareTerminal size={15} strokeWidth={1.8} /><span>{title}</span></span>
        <span className="ft-bar-fill" />
        <button type="button" className="ft-x" onClick={onClose} aria-label={fr ? "Fermer" : "Close"}><X size={15} strokeWidth={1.8} /></button>
      </div>
      <div className="ft-body">
        <div
          ref={scrollRef}
          className="ft-scroll"
          onClick={(e) => {
            if ((e.target as Element).closest("input, button") || window.getSelection()?.toString()) return;
            inputRef.current?.focus({ preventScroll: true });
          }}
          onScroll={(e) => {
            const el = e.currentTarget;
            stickBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= AUTO_SCROLL_EPS;
          }}
        >
          {showBanner && (
            <>
              <div className="ft-prompt"><b>{TERMINAL_CWD}</b> $ {TERMINAL_COMMAND}</div>
              {BANNER.map((text, i) => <div key={`b${i}`} className="ft-banner ft-ln" {...(text.includes("ready") ? { "data-strong": "" } : {})}>{text || " "}</div>)}
            </>
          )}
          {lines.map((l) => (
            <div key={l.id} data-lid={l.id} {...(freshIdsRef.current.has(l.id) ? { "data-new": "" } : {})}>
              <div className={l.tag === "$" ? "ft-ln ft-prompt" : "ft-ln"} data-lv={l.level}>
                {l.tag === "$" ? <><b>$</b> {l.text}</> : l.tag ? <><time>{clockOf(l.at, lang)}</time> <b>{l.tag}</b> {l.text}</> : l.text}
              </div>
              {l.more?.map((m, i) => <div key={i} className="ft-ln ft-more">{m}</div>)}
            </div>
          ))}
          <form className="ft-input-row" onSubmit={onSubmit}>
            <label className="ft-input-prompt" htmlFor="ft-cmd-input">user@trait <b>{TERMINAL_CWD}</b> $</label>
            <input id="ft-cmd-input" ref={inputRef} data-testid="terminal-input" data-private="" className="ft-input forma-field-flat"
              type="text" value={draft} onChange={(e) => setDraft(e.target.value)} onPaste={onPaste}
              spellCheck={false} autoComplete="off" autoCapitalize="off"
              aria-label={fr ? "Commande terminal ou log à coller" : "Terminal command or log to paste"}
              placeholder={fr ? "commande ou coller un log…" : "command or paste a log…"} />
          </form>
        </div>
      </div>
    </div>
  );
}
