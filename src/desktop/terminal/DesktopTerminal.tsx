/**
 * A Terminal on the desktop, running `npm run dev`: the most common place where logs live.
 * Like every desktop window it is linkable (`data-link-window`); as an app it gives the link
 * its whole output and the project files, so the AI can propose real patches.
 */
import {
  useCallback, useEffect, useMemo, useRef, useState,
  type ClipboardEvent, type CSSProperties, type FormEvent, type JSX, type PointerEvent as ReactPointerEvent,
} from "react";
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
  const present = usePanelPresence(open, 190);
  const raise = useCallback(() => setZ(nextWindowZ(zRef.current())), []);
  const icon = useMemo<DesktopIconItem>(() => ({ id: "terminal", label: "Terminal", icon: <TerminalGlyph />, run: () => { setOpen(true); raise(); } }), [raise]);
  return { icon, element: present ? <TerminalWindow lang={lang} zIndex={z} closing={!open} onFocus={raise} onClose={() => setOpen(false)} /> : null };
}

interface TerminalWindowProps { lang: "fr" | "en"; zIndex: number; closing: boolean; onFocus: () => void; onClose: () => void }

function TerminalWindow({ lang, zIndex, closing, onFocus, onClose }: TerminalWindowProps): JSX.Element {
  const fr = lang === "fr";
  const [box, setBox] = useState<WinBox>(firstBox);
  const [lines, setLines] = useState<TermLine[]>(() => bootLines());
  const [showBanner, setShowBanner] = useState(true);
  const [lastCmd, setLastCmd] = useState(TERMINAL_COMMAND);
  const [draft, setDraft] = useState("");
  const linesRef = useRef<TermLine[]>(lines);
  linesRef.current = lines;
  const showBannerRef = useRef(showBanner);
  showBannerRef.current = showBanner;
  const lastCmdRef = useRef(lastCmd);
  lastCmdRef.current = lastCmd;
  const fresh = useRef<string | null>(null);
  const winRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const stickBottomRef = useRef(true);
  useLinkProvider("terminal", {
    place: TERMINAL_CWD,
    read: () => formatTerminalRead(linesRef.current, {
      banner: showBannerRef.current ? BANNER : [],
      cwd: TERMINAL_CWD,
      command: lastCmdRef.current,
    }),
    files: FILES,
  });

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

  // Titlebar drag: GPU translate3d on move (zero log re-render), commit box once on release.
  const grab = useRef<{ id: number; sx: number; sy: number; bx: number; by: number; x: number; y: number } | null>(null);
  const onBarDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest("button")) return;
    onFocus();
    grab.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, bx: box.x, by: box.y, x: box.x, y: box.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onBarMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = grab.current, el = winRef.current;
    if (!g || g.id !== e.pointerId || !el) return;
    const x = Math.round(Math.min(Math.max(g.bx + (e.clientX - g.sx), 80 - box.w), window.innerWidth - 80));
    const y = Math.round(Math.min(Math.max(g.by + (e.clientY - g.sy), 8), window.innerHeight - TASKBAR - 40));
    g.x = x; g.y = y;
    el.style.transform = `translate3d(${x - g.bx}px, ${y - g.by}px, 0)`;
  };
  const onBarUp = () => {
    const g = grab.current, el = winRef.current;
    if (!g) return;
    grab.current = null;
    if (el) el.style.transform = "";
    if (g.x !== g.bx || g.y !== g.by) setBox((b) => ({ ...b, x: g.x, y: g.y }));
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = executeTerminalInput(draft, { cwd: TERMINAL_CWD });
    setDraft("");
    stickBottomRef.current = true;
    if (res.clear) {
      setShowBanner(false);
      setLines([]);
      fresh.current = null;
      return;
    }
    if (res.restartDev) setShowBanner(true);
    if (res.commandLabel) setLastCmd(res.commandLabel);
    if (res.lines.length) {
      fresh.current = res.lines[res.lines.length - 1]?.id ?? null;
      setLines((cur) => [...cur, ...res.lines].slice(-MAX_LINES));
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text");
    if (!/[\r\n]/.test(pasted)) return;
    e.preventDefault();
    const combined = draft ? `${draft}${pasted}` : pasted;
    const added = linesFromRawOutput(combined);
    setDraft("");
    if (!added.length) return;
    stickBottomRef.current = true;
    fresh.current = added[added.length - 1]?.id ?? null;
    setLines((cur) => [...cur, ...added].slice(-MAX_LINES));
  };

  const title = `${lastCmd} — ${TERMINAL_PROJECT}`;
  return (
    <div ref={winRef} className="ft-win" data-testid="desktop-terminal" data-closing={closing ? "true" : undefined} role="dialog" aria-label={`Terminal · ${title}`}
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
              <div key={l.id} {...(l.id === fresh.current ? { "data-new": "" } : {})}>
                <div className={l.tag === "$" ? "ft-ln ft-prompt" : "ft-ln"} data-lv={l.level}>
                  {l.tag === "$" ? <><b>$</b> {l.text}</> : l.tag ? <><time>{clockOf(l.at)}</time> <b>{l.tag}</b> {l.text}</> : l.text}
                </div>
                {l.more?.map((m, i) => <div key={i} className="ft-ln ft-more">{m}</div>)}
              </div>
            ))}
            <form className="ft-input-row" onSubmit={onSubmit}>
              <label className="ft-input-prompt" htmlFor="ft-cmd-input">user@forma <b>~/project</b> $</label>
              <input
                id="ft-cmd-input"
                ref={inputRef}
                data-testid="terminal-input"
                className="ft-input"
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={onPaste}
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="off"
                aria-label={fr ? "Commande terminal ou log à coller" : "Terminal command or log to paste"}
                placeholder={fr ? "commande ou coller un log…" : "command or paste a log…"}
              />
            </form>
          </div>
        </div>
    </div>
  );
}
