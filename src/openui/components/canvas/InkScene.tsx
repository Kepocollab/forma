/**
 * Live streaming calligraphic SVG board ("Plume + Règle" 4-layer grammar):
 * millimeter drafting well, sanitized path whitelist (0 HTML/script/filters), adaptive stroke queue
 * with pre-sampled living nib dot, 45deg architectural hatching, and bidirectional X-ray callouts.
 */
import "@/styles/traitCanvas.css";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { CanvasInkSchema, canvasInkVar, clampNum, cleanText, isCanvasInk, readElementProps, resolveCanvasInk, sanitizeInkPath, useIsomorphicLayoutEffect, type CanvasInk } from "./canvasKit";
import { createInkSceneAnimator } from "./inkDrawEngine";
import { fitInkViewBox, layoutInkCallouts, type PlacedInkCallout } from "./inkSceneLayout";

const LAYER_VALUES = ["guide", "stroke", "accent", "soft", "wash", "hatch"] as const;
type InkLayer = (typeof LAYER_VALUES)[number];

interface RawPathProps { readonly id?: unknown; readonly d?: unknown; readonly layer?: unknown; readonly ink?: unknown; readonly partId?: unknown; }
interface RawCalloutProps { readonly partId?: unknown; readonly label?: unknown; readonly detail?: unknown; readonly x?: unknown; readonly y?: unknown; readonly num?: unknown; }
interface CleanStroke { readonly id: string; readonly d: string; readonly layer: InkLayer; readonly ink?: CanvasInk; readonly partId?: string; }
const MAX_INK_STROKES = 28, MAX_INK_CALLOUTS = 8;

export const InkPath = defineComponent({
  name: "InkPath",
  description: 'One vector stroke inside InkScene: id, SVG path d (M/L/H/V/C/S/Q/T/A/Z only), optional layer ("guide"|"stroke"|"accent"|"soft"|"wash"|"hatch"), optional ink enum, optional partId.',
  props: z.object({ id: z.string(), d: z.string(), layer: z.enum(LAYER_VALUES).nullable().optional(), ink: CanvasInkSchema.nullable().optional(), partId: z.string().nullable().optional() }),
  component: () => null,
});

export const InkCallout = defineComponent({
  name: "InkCallout",
  description: "Interactive callout coupled to an InkPath partId inside InkScene: partId, short label, concise detail, SVG x, y coordinates, optional num.",
  props: z.object({ partId: z.string(), label: z.string(), detail: z.string(), x: z.number(), y: z.number(), num: z.union([z.number(), z.string()]).nullable().optional() }),
  component: () => null,
});

// Paint washes/hatching FIRST (behind strokes in SVG z-order); animator still reveals them AFTER strokes complete.
const LAYER_ORDER: Readonly<Record<InkLayer, number>> = { wash: 0, hatch: 1, guide: 2, soft: 3, stroke: 4, accent: 5 };
const isLayer = (v: unknown): v is InkLayer => typeof v === "string" && (LAYER_VALUES as readonly string[]).includes(v);

export const InkScene = defineComponent({
  name: "InkScene",
  description:
    'Live stroke-by-stroke calligraphic SVG board (w, h, ink enum, $focus string, strokes: InkPath[], callouts: InkCallout[], optional caption). Streams each path live with a drawing nib and bidirectional X-ray callout hover.',
  props: z.object({
    w: z.number(),
    h: z.number(),
    ink: CanvasInkSchema,
    focus: reactive(z.string()),
    strokes: z.array(InkPath.ref),
    callouts: z.array(InkCallout.ref),
    caption: z.string().nullable().optional(),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const fr = host?.lang === "fr";
    const uid = useId().replace(/:/g, "");
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const focusField = useStateField("focus", props.focus);
    const [hoveredPart, setHoveredPart] = useState<string>("");
    const svgRef = useRef<SVGSVGElement | null>(null);
    const animRef = useRef<ReturnType<typeof createInkSceneAnimator> | null>(null);
    if (!animRef.current) animRef.current = createInkSceneAnimator();

    const w = clampNum(Number(props.w) || 320, 140, 640);
    const h = clampNum(Number(props.h) || 160, 80, 420);
    const ink = resolveCanvasInk(props.ink, "amber");
    const caption = cleanText(props.caption, 140);

    const strokes = useMemo<CleanStroke[]>(() => {
      const raw = readElementProps<RawPathProps>(props.strokes, "InkPath");
      const out: CleanStroke[] = [];
      const seenIds = new Map<string, number>();
      for (let i = 0; i < raw.length && out.length < MAX_INK_STROKES; i += 1) {
        const r = raw[i]!;
        const d = sanitizeInkPath(r.d);
        if (!d) continue;
        const layer: InkLayer = isLayer(r.layer) ? r.layer : "stroke";
        const baseId = cleanText(r.id, 40) || `s${i}`;
        const dup = seenIds.get(baseId) ?? 0;
        seenIds.set(baseId, dup + 1);
        const id = dup === 0 ? baseId : `${baseId}-${dup}`;
        const partId = cleanText(r.partId, 32) || (layer !== "guide" ? baseId : undefined);
        const pathInk = isCanvasInk(r.ink) ? r.ink : undefined;
        out.push({ id, d, layer, ...(pathInk ? { ink: pathInk } : {}), ...(partId ? { partId } : {}) });
      }
      return out.sort((a, b) => LAYER_ORDER[a.layer] - LAYER_ORDER[b.layer]);
    }, [props.strokes]);

    const viewBox = useMemo(() => fitInkViewBox(w, h, strokes.map((s) => s.d)), [w, h, strokes]);

    const callouts = useMemo<PlacedInkCallout[]>(() => {
      const raw = readElementProps<RawCalloutProps>(props.callouts, "InkCallout");
      const out: Array<{ readonly key: string; readonly partId: string; readonly label: string; readonly detail: string; readonly x: number; readonly y: number; readonly num: number }> = [];
      const seenParts = new Map<string, number>();
      for (let i = 0; i < raw.length && out.length < MAX_INK_CALLOUTS; i += 1) {
        const r = raw[i]!;
        const label = cleanText(r.label, 48);
        const detail = cleanText(r.detail, 140);
        if (!label && !detail) continue;
        const partId = cleanText(r.partId, 32) || `p${i + 1}`;
        const dup = seenParts.get(partId) ?? 0;
        seenParts.set(partId, dup + 1);
        const key = dup === 0 ? partId : `${partId}-${dup}`;
        const rawX = Number(r.x), rawY = Number(r.y);
        const x = Number.isFinite(rawX) ? rawX : viewBox.x + 24;
        const y = Number.isFinite(rawY) ? rawY : viewBox.y + 24;
        const parsedNum = typeof r.num === "string"
          ? Number(r.num.trim().replace(/^#/, ""))
          : typeof r.num === "number" ? r.num : NaN;
        const num = Number.isFinite(parsedNum) && parsedNum > 0 ? Math.round(parsedNum) : out.length + 1;
        out.push({ key, partId, label, detail, x, y, num });
      }
      return layoutInkCallouts(out, viewBox);
    }, [props.callouts, viewBox]);

    const strokesSig = useMemo(() => strokes.map((s) => `${s.id}:${s.d}`).join("|"), [strokes]);
    const hatchInks = useMemo<CanvasInk[]>(() => {
      const set = new Set<CanvasInk>([ink]);
      for (const st of strokes) if (st.layer === "hatch" && st.ink) set.add(st.ink);
      return [...set];
    }, [strokes, ink]);
    useIsomorphicLayoutEffect(() => {
      animRef.current?.sync(svgRef.current, false);
    }, [strokesSig]);
    useEffect(() => () => { animRef.current?.cancel(); }, []);

    const selectedPart = typeof focusField.value === "string" ? focusField.value : "";
    const activePart = hoveredPart || selectedPart;
    const hatchId = `tc-hatch-${uid}`;

    const togglePart = (partId: string) => {
      focusField.setValue(selectedPart === partId ? "" : partId);
    };

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-testid="trait-ink-scene"
        data-canvas-ink={ink}
        data-ink={ink}
        data-active-part={activePart || undefined}
        aria-label={caption || (fr ? "Croquis animé" : "Animated sketch")}
        className={`tc-plate tc-scene ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="tc-sketch-well">
          <svg
            ref={svgRef}
            viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
            style={{ aspectRatio: `${viewBox.w} / ${viewBox.h}` }}
            role="img"
            aria-label={caption || (fr ? "Schéma vectoriel tracé en direct" : "Live drawn vector diagram")}
          >
            <defs>
              {hatchInks.map((hi) => (
                <pattern key={hi} id={`${hatchId}-${hi}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="6" stroke={canvasInkVar(hi)} strokeWidth="1" strokeOpacity="0.24" />
                </pattern>
              ))}
            </defs>

            {strokes.map((st) => {
              const isWash = st.layer === "wash" || st.layer === "hatch";
              const strokeColor = st.ink ? canvasInkVar(st.ink) : undefined;
              const hot = Boolean(activePart && st.partId === activePart);
              const cls = st.layer === "guide" ? "tc-ink-guide"
                : st.layer === "accent" ? "tc-ink-accent"
                  : st.layer === "soft" ? "tc-ink-soft"
                    : st.layer === "wash" ? "tc-ink-wash"
                      : st.layer === "hatch" ? "tc-ink-hatch"
                        : "tc-ink-stroke";
              return (
                <path
                  key={st.id}
                  d={st.d}
                  className={cls}
                  data-part={st.partId}
                  data-hot={hot ? "true" : undefined}
                  data-ink-draw={!isWash ? "true" : undefined}
                  data-ink-wash={isWash ? "true" : undefined}
                  data-ink-key={`${st.id}:${st.d}`}
                  fill={st.layer === "hatch" ? `url(#${hatchId}-${st.ink ?? ink})` : undefined}
                  style={isWash && st.layer === "wash" && strokeColor
                    ? { fill: `color-mix(in srgb, ${strokeColor} 14%, transparent)` }
                    : !isWash && strokeColor ? { stroke: strokeColor } : undefined}
                  onMouseEnter={st.partId ? () => setHoveredPart(st.partId!) : undefined}
                  onMouseLeave={st.partId ? () => setHoveredPart("") : undefined}
                  onClick={st.partId ? () => togglePart(st.partId!) : undefined}
                />
              );
            })}

            {callouts.map((c) => {
              const hot = activePart === c.partId;
              return (
                <g
                  key={c.key}
                  data-part={c.partId}
                  data-hot={hot ? "true" : undefined}
                  onMouseEnter={() => setHoveredPart(c.partId)}
                  onMouseLeave={() => setHoveredPart("")}
                  onClick={() => togglePart(c.partId)}
                >
                  <text className="tc-ink-label" x={c.safeX} y={c.y} textAnchor={c.anchor} style={{ fill: "var(--tc-ink-text)" }}>
                    {c.label}
                  </text>
                </g>
              );
            })}

            <circle className="tc-ink-nib" cx="0" cy="0" r="3.6" />
          </svg>
          <div className="tc-sketch-bar">
            <button
              type="button"
              onClick={() => animRef.current?.sync(svgRef.current, true)}
              className="tc-pill-btn forma-press"
              aria-label={fr ? "Rejouer le tracé" : "Replay sketch"}
            >
              <RotateCcw size={11} strokeWidth={2.2} aria-hidden="true" />
              <span>{fr ? "Rejouer" : "Replay"}</span>
            </button>
          </div>
        </div>

        {callouts.length > 0 ? (
          <div className="tc-callouts">
            {callouts.map((c) => {
              const hot = activePart === c.partId;
              return (
                <button
                  key={c.key}
                  type="button"
                  className="tc-callout"
                  data-part={c.partId}
                  data-hot={hot ? "true" : undefined}
                  aria-pressed={selectedPart === c.partId}
                  onMouseEnter={() => setHoveredPart(c.partId)}
                  onMouseLeave={() => setHoveredPart("")}
                  onClick={() => togglePart(c.partId)}
                >
                  <span className="tc-callout-num">{c.num}</span>
                  <span className="tc-callout-txt">
                    <strong>{c.label}</strong>
                    {c.detail ? ` — ${c.detail}` : ""}
                  </span>
                </button>
              );
            })}
          </div>
        ) : caption ? (
          <div className="px-4 py-2.5 text-[12.5px] text-[var(--fg-muted)]">{caption}</div>
        ) : null}
      </section>
    );
  },
});
