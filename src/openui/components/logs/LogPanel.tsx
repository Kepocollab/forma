/* The log well: lines are traced in by a pencil caret, the tail is followed like a terminal. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type JSX, type ReactNode } from "react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { stampOf, type LogLang, type LogLevel } from "@/logs/logSources";
import { LiquidTime } from "@/openui/components/outils/temps/LiquidTime";
import { LOG_COPY } from "./logStreamCopy";
import "@/styles/logs.css";

export interface PanelLine {
  readonly id: string;
  readonly at: number;
  readonly level: LogLevel;
  readonly tag: string;
  readonly text: string;
  readonly detail?: string;
  /** Overrides the default "14:32 / hier 14:32" stamp. */
  readonly stamp?: string;
}

export interface LogPanelProps {
  title: string;
  sub: string;
  lines: readonly PanelLine[];
  lang: LogLang;
  startOnErrors?: boolean;
  /** Rendered between the head and the well (e.g. a "not linked" notice). */
  notice?: ReactNode;
  /** Rendered at the end of the head row (e.g. a detach button). */
  aside?: ReactNode;
  variant?: "page" | "docked";
  testId?: string;
}

type Filter = "all" | "err";
const BATCH_STEP = 34;   // ms between two traced lines when a list opens
const BATCH_MAX = 26;    // only the last lines on screen are traced; older ones are already there
const PILL_BASE_W = 72;  // fixed CSS width of .fl-pill; scaled purely on GPU via scaleX
const traceMs = (text: string) => Math.max(220, Math.min(520, text.length * 6));
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function renderLiquidNumbers(text: string): ReactNode {
  const parts = text.split(/(\d+)/);
  if (parts.length <= 1) return text;
  return parts.map((part, i) =>
    /^\d+$/.test(part)
      ? <LiquidTime key={i} text={part} running={false} done={false} />
      : part || null,
  );
}

function usePanelPresence(open: boolean, exitMs = 180): { mounted: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (open) { setMounted(true); setClosing(false); return; }
    if (!mounted) return;
    if (reducedMotion()) { setMounted(false); setClosing(false); return; }
    setClosing(true);
    const id = window.setTimeout(() => { setMounted(false); setClosing(false); }, exitMs);
    return () => window.clearTimeout(id);
  }, [open, mounted, exitMs]);
  return { mounted, closing };
}

export function LogPanel({ title, sub, lines, lang, startOnErrors = false, notice, aside, variant = "page", testId = "log-stream" }: LogPanelProps): JSX.Element {
  const t = LOG_COPY[lang];
  const [filter, setFilter] = useState<Filter>(startOnErrors ? "err" : "all");
  const [listKey, setListKey] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const lastPendingRef = useRef(0);
  if (pending > 0) lastPendingRef.current = pending;
  const jumpPresence = usePanelPresence(pending > 0, 180);
  const jumpCount = pending > 0 ? pending : lastPendingRef.current;
  const visible = useMemo(() => (filter === "err" ? lines.filter((l) => l.level === "err") : lines), [lines, filter]);

  // Which lines are new to the eye: traced once, then left alone.
  const seen = useRef<Set<string>>(new Set());
  const batch = useRef(true);
  const enter = new Map<string, number>();
  const fresh = visible.filter((l) => !seen.current.has(l.id));
  const skipped = Math.max(0, fresh.length - BATCH_MAX);
  fresh.forEach((l, i) => {
    if (!batch.current) enter.set(l.id, 0);
    else if (i >= skipped) enter.set(l.id, (i - skipped) * BATCH_STEP);
  });
  useEffect(() => {
    for (const l of visible) seen.current.add(l.id);
    batch.current = false;
  });

  // Follow the tail like a terminal; when the person scrolled up, count instead of jumping.
  const well = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const roving = useRovingHighlight(".fl-row:not(:disabled)");
  const atBottom = useRef(true);
  const prev = useRef({ count: 0, height: 0, key: -1 });
  useLayoutEffect(() => {
    const el = well.current, ol = list.current;
    if (!el || !ol) return;
    const p = prev.current;
    if (p.key !== listKey) el.scrollTop = el.scrollHeight;
    else if (visible.length > p.count) {
      if (atBottom.current) {
        const grow = el.scrollHeight - p.height;
        el.scrollTop = el.scrollHeight;
        if (grow > 0 && !reducedMotion()) {
          ol.animate([{ transform: `translateY(${grow}px)` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(.22,1,.36,1)" });
        }
      } else setPending((n) => n + visible.length - p.count);
    }
    prev.current = { count: visible.length, height: el.scrollHeight, key: listKey };
  }, [visible.length, listKey]);

  const onScroll = () => {
    const el = well.current; if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    el.toggleAttribute("data-scrolled", el.scrollTop > 4);
    if (atBottom.current && pending) setPending(0);
  };
  const jump = () => {
    const el = well.current; if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: reducedMotion() ? "auto" : "smooth" });
    setPending(0);
  };
  const choose = (next: Filter) => {
    if (next === filter) return;
    roving.clear();
    seen.current = new Set(); batch.current = true;
    setFilter(next); setListKey((k) => k + 1); setOpenId(null); setPending(0);
  };

  const errors = lines.filter((l) => l.level === "err").length;
  const warnings = lines.filter((l) => l.level === "warn").length;

  // The selected chip's paper glides under it via GPU translate3d + scaleX (zero width write).
  const chips = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const btn = chips.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
      const el = pill.current;
      if (!btn || !el || btn.offsetWidth <= 0) return;
      el.style.transform = `translate3d(${btn.offsetLeft}px, 0, 0) scaleX(${(btn.offsetWidth / PILL_BASE_W).toFixed(4)})`;
      el.setAttribute("data-placed", "");
    };
    place();
    const raf = requestAnimationFrame(() => pill.current?.setAttribute("data-ready", ""));
    const ro = typeof ResizeObserver === "function" && chips.current ? new ResizeObserver(place) : null;
    if (ro && chips.current) ro.observe(chips.current);
    addEventListener("resize", place);
    void document.fonts?.ready.then(place);
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); removeEventListener("resize", place); };
  }, [filter, errors, lang]);
  const options: Array<[Filter, string]> = [["all", t.all], ["err", t.errors]];
  const subLabel = lang === "en" ? sub.replace(/\b0 line\b/g, "0 lines") : sub;
  const errLabel = lang === "en" ? `${errors} ${errors === 1 ? "error" : "errors"}` : t.err(errors);
  const warnLabel = lang === "en" ? `${warnings} ${warnings === 1 ? "warning" : "warnings"}` : t.warn(warnings);
  const jumpLabel = lang === "en" ? `${jumpCount} new ${jumpCount === 1 ? "line" : "lines"}` : t.jump(jumpCount);

  return (
    <section className="fl-stream" data-variant={variant} data-testid={testId} aria-label={title}>
      <header className="fl-head">
        <div className="fl-heading">
          <h2 className="fl-title">{title}</h2>
          <span className="fl-sub">{renderLiquidNumbers(subLabel)}</span>
        </div>
        <div className="fl-filters" ref={chips} role="group" aria-label={t.filters}>
          <span className="fl-pill" ref={pill} aria-hidden="true" />
          {options.map(([id, label]) => (
            <button key={id} type="button" className="fl-chip" aria-pressed={filter === id} onClick={() => choose(id)}>
              {label}{id === "err" && errors > 0 ? <small><LiquidTime text={String(errors)} running={false} done={false} /></small> : null}
            </button>
          ))}
        </div>
        {aside}
      </header>
      {notice}
      <div className="fl-frame">
        <div className="fl-well" ref={well} role="log" aria-live="polite" onScroll={onScroll}>
          {visible.length === 0 ? <p className="fl-empty">{filter === "err" ? t.emptyErr : t.empty}</p> : null}
          <div
            className="fl-lines-host forma-roving-host"
            ref={roving.containerRef}
            onPointerMove={roving.onPointerMove}
            onPointerLeave={roving.onPointerLeave}
            onFocusCapture={roving.onFocusCapture}
            onBlurCapture={roving.onBlurCapture}
          >
            <RovingPill style={roving.pillStyle} className="fl-roving" />
            <ol className="fl-lines" key={listKey} ref={list}>
              {visible.map((l) => {
                const delay = enter.get(l.id);
                const open = openId === l.id;
                const style = { "--d": `${delay ?? 0}ms`, "--dur": `${traceMs(l.text)}ms` } as CSSProperties;
                return (
                  <li key={l.id} className="fl-ln" data-lv={l.level} style={style}
                    {...(delay !== undefined ? { "data-enter": batch.current ? "batch" : "live" } : {})} {...(open ? { "data-open": "" } : {})}>
                    <button type="button" className="fl-row" aria-expanded={l.detail ? open : undefined} disabled={!l.detail}
                      title={l.detail ? t.open : undefined} onClick={() => setOpenId(open ? null : l.id)}>
                      <time className="fl-time" dateTime={new Date(l.at).toISOString()}>{l.stamp ?? stampOf(l.at, lang)}</time>
                      <b className="fl-tag">{l.tag}</b>
                      <span className="fl-cell"><span className="fl-txtwrap"><span className="fl-txt">{l.text}</span></span></span>
                      {l.detail ? (
                        <svg className="fl-chev" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                          <path d="M4.5 2.5L8 6L4.5 9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      ) : null}
                    </button>
                    {l.detail ? <div className="fl-more" aria-hidden={!open}><div><p>{l.detail}</p></div></div> : null}
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
        {jumpPresence.mounted ? (
          <button type="button" className="fl-jump" data-closing={jumpPresence.closing ? "true" : undefined} onClick={jump}>
            ↓ {renderLiquidNumbers(jumpLabel)}
          </button>
        ) : null}
      </div>
      <footer className="fl-foot">
        <span className={errors ? "fl-has-err" : undefined}>{renderLiquidNumbers(errLabel)}</span>
        <span>{renderLiquidNumbers(warnLabel)}</span>
        <span>{t.read(stampOf(Date.now(), lang))}</span>
      </footer>
    </section>
  );
}
