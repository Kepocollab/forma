/* Forma × Monid · MonidTrendPulse (Full Signal) — courbe volume réelle 120 Hz, compteurs plateformes, +N signaux & chaînage. */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import "@/styles/outils-monid.css";
import "@/styles/outils-monid-full.css";
import { OutilFrame } from "../cadre/OutilFrame";
import { clamp, prefersReduced } from "../cadre/outilKit";
import { LiquidTime } from "../temps/LiquidTime";
import { MonidPlatformLogo } from "./MonidBrandIcons";
import { MonidTrendList } from "./MonidTrendList";
import { MONID_PLATFORMS, buildSmoothAreaPath, buildTrendSeries, parseJsonObject, sampleCurvePoint, type MonidLang, type MonidPlatform } from "./monidShared";

const W = 408, H = 104, PAD_X = 6, PAD_Y = 12;

const schema = z.object({
  topic: z.string().default("IA & Design"),
  platform: z.enum(["TikTok", "YouTube", "X"]).default("TikTok"),
  entries: z.array(z.string()).default([]),
  sourceNote: z.string().default(""),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

const isPlatform = (value: unknown): value is MonidPlatform => value === "TikTok" || value === "YouTube" || value === "X";
const formatPct = (raw: string, fr: boolean): string => (fr ? raw.replace(/\s*%/g, "\u202f%") : raw.replace(/\s*%/g, "%"));
const signedPct = (raw: string): string => (raw.startsWith("+") || raw.startsWith("-") ? raw : `+${raw}`);

export const MonidTrendPulse = defineComponent({
  name: "MonidTrendPulse",
  description:
    'Monid full-signal pulse curve: TikTok / YouTube / X real volume-driven wave with 120 Hz morph, live scrub, platform counts, Top 3 expandable previews, +N full signals drawer, and 1-click plan chaining.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const lang: MonidLang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const seriesMap = useMemo(() => buildTrendSeries(props.entries, lang), [props.entries, lang]);
    const savedInit = useRef(parseJsonObject(field.value)).current;
    const [platform, setPlatform] = useState<MonidPlatform>(() => {
      const savedPlatform = savedInit?.platform;
      if (!isPlatform(savedPlatform)) return props.platform;
      const contains = props.entries.some((entry) => entry.split("|")[0]?.trim().toLowerCase() === savedPlatform.toLowerCase());
      return props.entries.length === 0 || contains ? savedPlatform : props.platform;
    });
    const fallbackHeadline = props.topic.trim() || (fr ? "IA & Design" : "AI & Design");
    const savedTopic = typeof savedInit?.topic === "string" && savedInit.topic.trim() ? savedInit.topic.trim() : null;
    const [headline, setHeadline] = useState(savedTopic ?? fallbackHeadline);
    const headlineBeforeEditRef = useRef(savedTopic ?? fallbackHeadline);
    const editCanceledRef = useRef(false);
    const [scrubValue, setScrubValue] = useState<number | null>(null);
    const scrubValueRef = useRef<number | null>(null);
    const [scrubbing, setScrubbing] = useState(false);
    const roving = useRovingHighlight(".mnd-seg-btn");
    const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
    const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
    const gradId = `mnd-grad-${uid}`;
    const rectRef = useRef<DOMRect | null>(null);
    const hairRef = useRef<SVGLineElement | null>(null), nodeRef = useRef<SVGCircleElement | null>(null);

    const stopScrub = useCallback(() => {
      rectRef.current = null; scrubValueRef.current = null; setScrubValue(null); setScrubbing(false);
    }, []);
    const persistState = useCallback((nextPlatform: MonidPlatform, nextTopic: string) => {
      const trimmed = nextTopic.trim();
      field.setValue(JSON.stringify({ platform: nextPlatform, ...(trimmed ? { topic: trimmed } : {}) }));
    }, [field]);
    const syncRef = useRef({ platform: props.platform, topic: fallbackHeadline, key: props.entries.join("\u0001") });
    useEffect(() => {
      const key = props.entries.join("\u0001"), prev = syncRef.current;
      if (prev.platform === props.platform && prev.topic === fallbackHeadline && prev.key === key) return;
      syncRef.current = { platform: props.platform, topic: fallbackHeadline, key };
      if (prev.topic !== fallbackHeadline) setHeadline(fallbackHeadline);
      if (prev.platform !== props.platform || prev.key !== key) { setPlatform(props.platform); setExpandedIdx(null); stopScrub(); }
    }, [props.platform, fallbackHeadline, props.entries, stopScrub]);
    useEffect(() => { window.addEventListener("blur", stopScrub); return () => window.removeEventListener("blur", stopScrub); }, [stopScrub]);

    const series = seriesMap[platform];
    const expanded = expandedIdx !== null && expandedIdx < series.topics.length ? expandedIdx : null;
    const activeTopic = expanded !== null ? series.topics[expanded] : undefined;
    const targetPoints = activeTopic?.curve ?? series.points;
    const targetKey = targetPoints.join(",");
    const deltaText = formatPct(signedPct(activeTopic?.growth || series.delta || "+0 %"), fr);
    const readoutText = scrubbing && scrubValue !== null ? String(scrubValue) : deltaText;

    const choosePlatform = useCallback((next: MonidPlatform) => {
      if (next === platform) return;
      setPlatform(next); setExpandedIdx(null); stopScrub(); persistState(next, headline);
    }, [platform, headline, persistState, stopScrub]);
    const toggleTrend = useCallback((index: number) => { stopScrub(); setExpandedIdx((prev) => (prev === index ? null : index)); }, [stopScrub]);

    const [initialPath] = useState(() => buildSmoothAreaPath(targetPoints, W, H, PAD_X, PAD_Y));
    const initialTip = initialPath.coords[initialPath.coords.length - 1] ?? { x: W - PAD_X, y: H / 2 };
    const lineRef = useRef<SVGPathElement | null>(null), areaRef = useRef<SVGPathElement | null>(null), tipRef = useRef<SVGCircleElement | null>(null);
    const currentRef = useRef<number[]>(targetPoints.slice()), targetRef = useRef<number[]>(targetPoints.slice());
    const rafRef = useRef(0);
    const paintCurve = useCallback(() => {
      const path = buildSmoothAreaPath(currentRef.current, W, H, PAD_X, PAD_Y);
      lineRef.current?.setAttribute("d", path.line); areaRef.current?.setAttribute("d", path.area);
      const tip = path.coords[path.coords.length - 1];
      if (tip) { tipRef.current?.setAttribute("cx", tip.x.toFixed(1)); tipRef.current?.setAttribute("cy", tip.y.toFixed(1)); }
    }, []);
    const animateTo = useCallback((next: readonly number[]) => {
      const cur = currentRef.current;
      const from = cur.length === next.length ? cur.slice() : next.map((_, i) => sampleCurvePoint(cur, next.length <= 1 ? 0 : i / (next.length - 1), W, H, PAD_X, PAD_Y).value);
      currentRef.current = from; targetRef.current = next.slice();
      if (from.length === next.length && next.every((v, i) => Math.abs(v - (from[i] ?? 0)) < 0.001)) return;
      if (prefersReduced() || typeof requestAnimationFrame !== "function") {
        if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = 0; }
        currentRef.current = next.slice(); paintCurve(); return;
      }
      if (rafRef.current) return;
      let last = performance.now();
      const step = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
        const k = 1 - Math.exp(-dt * 12), to = targetRef.current, src = currentRef.current, merged: number[] = [];
        let maxDiff = 0;
        for (let i = 0; i < to.length; i++) {
          const a = src[i] ?? src[src.length - 1] ?? to[i] ?? 0, b = to[i] ?? a, v = a + (b - a) * k;
          merged.push(v); maxDiff = Math.max(maxDiff, Math.abs(b - v));
        }
        currentRef.current = merged; paintCurve();
        if (maxDiff < 0.02) { currentRef.current = targetRef.current.slice(); paintCurve(); rafRef.current = 0; return; }
        rafRef.current = requestAnimationFrame(step);
      };
      rafRef.current = requestAnimationFrame(step);
    }, [paintCurve]);
    useEffect(() => { animateTo(targetPoints); }, [targetKey, animateTo]);
    useEffect(() => () => { if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = 0; } }, []);

    const scrubAt = useCallback((clientX: number) => {
      const rect = rectRef.current;
      if (!rect || rect.width <= 0) return;
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      const pt = sampleCurvePoint(currentRef.current, ratio, W, H, PAD_X, PAD_Y);
      const x = (PAD_X + ratio * (W - PAD_X * 2)).toFixed(1);
      hairRef.current?.setAttribute("x1", x); hairRef.current?.setAttribute("x2", x);
      nodeRef.current?.setAttribute("cx", pt.x.toFixed(1)); nodeRef.current?.setAttribute("cy", pt.y.toFixed(1));
      const rounded = Math.round(pt.value);
      if (scrubValueRef.current !== rounded) { scrubValueRef.current = rounded; setScrubValue(rounded); }
    }, []);
    const onEnter = (e: ReactPointerEvent<HTMLDivElement>) => { if (e.pointerType !== "touch") { rectRef.current = e.currentTarget.getBoundingClientRect(); setScrubbing(true); scrubAt(e.clientX); } };
    const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!e.isPrimary) return;
      if (typeof e.currentTarget.setPointerCapture === "function") e.currentTarget.setPointerCapture(e.pointerId);
      rectRef.current = e.currentTarget.getBoundingClientRect(); setScrubbing(true); scrubAt(e.clientX);
    };
    const onMove = (e: ReactPointerEvent<HTMLDivElement>) => { if (rectRef.current) scrubAt(e.clientX); };
    const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
      if (typeof e.currentTarget.hasPointerCapture === "function" && e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      const r = rectRef.current;
      if (e.pointerType !== "mouse" || !r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) stopScrub();
    };

    return (
      <OutilFrame toolId="monid-trend" title={fr ? "Monid · Tendances" : "Monid · Trends"} ink="prussian"
        collapsedLabel={`${platform} · ${deltaText}`} selectedText={`${headline} · ${platform} · ${deltaText}`}>
        <div {...(bindSource ? bindSource() : {})} className="obj mnd-trend" data-testid="outil-monid-trend" data-scrub={scrubbing ? "true" : "false"}>
          <div className="mnd-trend-head">
            <input className="mnd-title" type="text" value={headline} spellCheck={false} aria-label={fr ? "Sujet surveillé" : "Tracked topic"}
              onFocus={() => { editCanceledRef.current = false; headlineBeforeEditRef.current = headline; }}
              onChange={(e) => setHeadline(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                else if (e.key === "Escape") { e.preventDefault(); editCanceledRef.current = true; setHeadline(headlineBeforeEditRef.current); e.currentTarget.blur(); }
              }}
              onBlur={(e) => {
                if (editCanceledRef.current) { editCanceledRef.current = false; return; }
                const next = e.currentTarget.value.trim() || fallbackHeadline;
                setHeadline(next); persistState(platform, next);
              }} />
            <span className="mnd-delta"><LiquidTime text={readoutText} running={false} done={false} /></span>
          </div>

          <div className="mnd-chart-wrap" data-no-drag="" onPointerEnter={onEnter} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={stopScrub} onPointerLeave={stopScrub}>
            <svg className="mnd-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`${headline} · ${platform}`}>
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" style={{ stopColor: "var(--ink, var(--prussian, var(--signal)))" }} stopOpacity="0.24" />
                  <stop offset="100%" style={{ stopColor: "var(--ink, var(--prussian, var(--signal)))" }} stopOpacity="0" />
                </linearGradient>
              </defs>
              <line x1={PAD_X} x2={W - PAD_X} y1={H - 2} y2={H - 2} stroke="var(--line)" strokeWidth="1" />
              <path ref={areaRef} className="mnd-area" d={initialPath.area} style={{ fill: `url(#${gradId})` }} />
              <path ref={lineRef} className="mnd-curve" d={initialPath.line} />
              <circle ref={tipRef} className="mnd-end-dot" cx={initialTip.x} cy={initialTip.y} r="4.2" />
              <g className="mnd-scrub-layer" aria-hidden="true" style={{ opacity: scrubbing ? 1 : 0, visibility: scrubbing ? "visible" : "hidden", pointerEvents: "none" }}>
                <line ref={hairRef} className="mnd-cursor" x1={PAD_X} x2={PAD_X} y1={PAD_Y - 4} y2={H - 2} />
                <circle ref={nodeRef} className="mnd-node" cx={PAD_X} cy={H / 2} r="3.8" />
              </g>
            </svg>
          </div>

          <div className="mnd-seg-wrap">
            <div className="mnd-seg forma-roving-host" ref={roving.containerRef} role="group" aria-label={fr ? "Plateforme" : "Platform"}
              onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave} onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
              <RovingPill style={roving.pillStyle} />
              {MONID_PLATFORMS.map((p) => (
                <button key={p} type="button" className="mnd-seg-btn" aria-label={p} title={p} aria-pressed={platform === p} onClick={() => choosePlatform(p)}>
                  <MonidPlatformLogo platform={p} size={15} />
                  <span className="mnd-seg-cnt"><LiquidValue text={String(seriesMap[p].totalCount)} /></span>
                </button>
              ))}
            </div>
          </div>

          <MonidTrendList uid={uid} topicTitle={headline} platform={platform} topics={series.topics}
            allTopics={series.allTopics} expanded={expanded} onToggle={toggleTrend} lang={lang} />
        </div>
      </OutilFrame>
    );
  },
});
