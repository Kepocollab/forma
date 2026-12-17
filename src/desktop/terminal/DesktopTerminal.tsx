/**
 * A Terminal on the desktop, running `npm run dev`: the most common place where logs live.
 * Like every desktop window it is linkable (`data-link-window`); as an app it gives the link
 * its whole output and the project files, so the AI can propose real patches.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type JSX, type PointerEvent as ReactPointerEvent } from "react";
import { SquareTerminal, X } from "lucide-react";
import type { DesktopIconItem } from "../DesktopIcons";
import { nextWindowZ } from "../desktopLayout";
import { LINK_ATTR } from "../link/windowTargets";
import { useLinkProvider, type LinkFiles } from "../link/linkProviders";
import type { WinBox } from "../link/linkTypes";
import { listFiles, PRIVATE_FILES, readFile, SERVER_CHECKS, writeFile } from "./projectFs";
import { BANNER, bootLines, clockOf, runTerminal, TERMINAL_COMMAND, TERMINAL_CWD, type TermLine } from "./terminalFeed";
import "@/styles/terminal.css";

/** The project files the link may read and patch; `.env` stays private. */
const FILES: LinkFiles = {
  list: listFiles, read: readFile, write: writeFile, privatePaths: PRIVATE_FILES,
  verify: (path) => path.endsWith("lumen.md") ? SERVER_CHECKS.lumenDate() : path.endsWith("contact.ts") ? SERVER_CHECKS.contactGuard() : null,
};

const MAX_LINES = 120;
const TASKBAR = 48;
const AUTO_SCROLL_EPS = 40;

function firstBox(): WinBox {
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = Math.min(600, vw - 24), h = Math.min(380, vh - TASKBAR - 170);
  const room = vw - w >= 460;
  return { w, h, x: Math.round(room ? Math.max(120, (vw - w - 418) / 2) : (vw - w) / 2), y: Math.round(Math.min(150, Math.max(130, (vh - TASKBAR - h) / 2))) };
}

function TerminalGlyph() { return <span className="wd-term-glyph" aria-hidden="true"><i>&gt;</i>_</span>; }

export interface DesktopTerminalProps { lang: "fr" | "en"; topZ: () => number }

/** The desktop icon and the window. */
export function useDesktopTerminal({ lang, topZ }: DesktopTerminalProps): { icon: DesktopIconItem; element: JSX.Element | null } {
  const [open, setOpen] = useState(false);
  const [z, setZ] = useState(0);
  const zRef = useRef(topZ);
  zRef.current = topZ;
  const raise = useCallback(() => setZ(nextWindowZ(zRef.current())), []);
  const icon = useMemo<DesktopIconItem>(() => ({ id: "terminal", label: "Terminal", icon: <TerminalGlyph />, run: () => { setOpen(true); raise(); } }), [raise]);
  return { icon, element: open ? <TerminalWindow lang={lang} zIndex={z} onFocus={raise} onClose={() => setOpen(false)} /> : null };
}

interface TerminalWindowProps { lang: "fr" | "en"; zIndex: number; onFocus: () => void; onClose: () => void }

function TerminalWindow({ lang, zIndex, onFocus, onClose }: TerminalWindowProps): JSX.Element {
  const fr = lang === "fr";
  const [box, setBox] = useState<WinBox>(firstBox);
  const [lines, setLines] = useState<TermLine[]>(() => bootLines());
  const fresh = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickBottomRef = useRef(true);
  useLinkProvider("terminal", { place: TERMINAL_COMMAND, files: FILES });

  // A smaller screen (rotation, resize): the window shrinks and comes back into view.
  useEffect(() => {
    const fit = () => setBox((b) => {
      const w = Math.min(b.w, window.innerWidth - 24), h = Math.min(b.h, window.innerHeight - TASKBAR - 130);
      const x = Math.min(Math.max(12, b.x), window.innerWidth - w - 12), y = Math.min(b.y, window.innerHeight - TASKBAR - h - 12);
      return w === b.w && h === b.h && x === b.x && y === b.y ? b : { x, y: Math.max(120, y), w, h };
    });
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  useEffect(() => runTerminal((line) => {
    fresh.current = line.id;
    setLines((cur) => [...cur, line].slice(-MAX_LINES));
  }), []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  // Titlebar drag: the window follows the pointer; it never leaves the screen.
  const grab = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const onBarDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest("button")) return;
    onFocus();
    grab.current = { id: e.pointerId, dx: e.clientX - box.x, dy: e.clientY - box.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onBarMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    const x = Math.min(Math.max(e.clientX - g.dx, 80 - box.w), window.innerWidth - 80);
    const y = Math.min(Math.max(e.clientY - g.dy, 8), window.innerHeight - TASKBAR - 40);
    setBox((b) => ({ ...b, x: Math.round(x), y: Math.round(y) }));
  };
  const onBarUp = () => { grab.current = null; };

  const title = `${TERMINAL_COMMAND} — portfolio-site`;
  return (
    <div className="ft-win" data-testid="desktop-terminal" role="dialog" aria-label={`Terminal · ${title}`}
      {...{ [LINK_ATTR]: "terminal" }} data-link-title="Terminal"
      style={{ left: box.x, top: box.y, width: box.w, height: box.h, zIndex } as CSSProperties}
      onPointerDown={onFocus}>
        <div className="ft-bar" onPointerDown={onBarDown} onPointerMove={onBarMove} onPointerUp={onBarUp} onPointerCancel={onBarUp}>
          <span className="ft-tab"><SquareTerminal size={15} strokeWidth={1.8} /><span>{title}</span></span>
          <span className="ft-bar-fill" />
          <button type="button" className="ft-x" onClick={onClose} aria-label={fr ? "Fermer" : "Close"}><X size={15} strokeWidth={1.8} /></button>
        </div>
        <div className="ft-body">
          <div
            ref={scrollRef}
            className="ft-scroll"
            onScroll={(e) => {
              const el = e.currentTarget;
              stickBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= AUTO_SCROLL_EPS;
            }}
          >
            <div className="ft-prompt"><b>{TERMINAL_CWD}</b> $ {TERMINAL_COMMAND}</div>
            {BANNER.map((text, i) => <div key={`b${i}`} className="ft-banner ft-ln" {...(text.includes("ready") ? { "data-strong": "" } : {})}>{text || " "}</div>)}
            {lines.map((l) => (
              <div key={l.id} {...(l.id === fresh.current ? { "data-new": "" } : {})}>
                <div className="ft-ln" data-lv={l.level}><time>{clockOf(l.at)}</time> <b>{l.tag}</b> {l.text}</div>
                {l.more?.map((m, i) => <div key={i} className="ft-ln ft-more">{m}</div>)}
              </div>
            ))}
            <div className="ft-ln"><span className="ft-caret" /></div>
          </div>
        </div>
    </div>
  );
}
