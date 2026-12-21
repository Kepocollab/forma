/**
 * Animated SVG StepFlow diagram for terminal errors, code bugs, pipelines, cycles, and steps.
 * Honors custom `edges`, draws connectors with living nib, and keeps 0 px label/arrow collisions.
 */
import "@/styles/traitCanvas.css";
import "@/styles/traitCanvasActions.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, RotateCcw } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { cleanText, useCanvasCopy, useIsomorphicLayoutEffect } from "./canvasKit";
import { createInkSceneAnimator } from "./inkDrawEngine";
import {
  badgeGlyph, buildStepFlowGeometry, clipNodeText, FLOW_LAYOUTS, MAX_HORIZONTAL_NODES, MAX_VERTICAL_NODES,
  NODE_KINDS, nodeInk, nodeTextInk, parseFlowNodes, resolveFlowLayout,
} from "./stepFlowGeom";

export const FlowNode = defineComponent({
  name: "FlowNode",
  description:
    'One node inside StepFlow: id, short label, kind ("start"|"step"|"ok"|"warn"|"error"|"fix"), concise detail, optional metric or diagnostic command.',
  props: z.object({
    id: z.string(),
    label: z.string(),
    kind: z.enum(NODE_KINDS),
    detail: z.string(),
    metric: z.union([z.string(), z.number()]).nullable().optional(),
  }),
  component: () => null,
});

export const StepFlow = defineComponent({
  name: "StepFlow",
  description:
    'Animated SVG flow diagram for terminal errors, code bugs, pipelines, cycles, or steps (title, layout "horizontal"|"vertical"|"cycle", $active string, nodes: FlowNode[], optional edges: string[] like "a->b").',
  props: z.object({
    title: z.string(),
    layout: z.enum(FLOW_LAYOUTS),
    active: reactive(z.string()),
    nodes: z.array(FlowNode.ref),
    edges: z.array(z.string()).nullable().optional(),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const fr = host?.lang === "fr";
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const activeField = useStateField("active", props.active);
    const [hoveredId, setHoveredId] = useState("");
    const [narrowBox, setNarrowBox] = useState(false);
    const { copiedKey, copy } = useCanvasCopy();
    const sectionRef = useRef<HTMLElement | null>(null);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const animRef = useRef<ReturnType<typeof createInkSceneAnimator> | null>(null);
    if (!animRef.current) animRef.current = createInkSceneAnimator();

    useEffect(() => () => { animRef.current?.cancel(); }, []);

    useEffect(() => {
      const el = sectionRef.current;
      if (!el || typeof ResizeObserver !== "function") return;
      let raf = 0;
      const ro = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect.width ?? 0;
        if (w <= 0) return;
        if (raf) cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => { raf = 0; setNarrowBox(w < 440); });
      });
      ro.observe(el);
      return () => { ro.disconnect(); if (raf) cancelAnimationFrame(raf); };
    }, []);

    const title = cleanText(props.title, 76) || (fr ? "Flux d’exécution" : "Execution flow");
    const allNodes = useMemo(() => parseFlowNodes(props.nodes), [props.nodes]);
    const isNarrow = host?.workspaceId === "link-canvas" || narrowBox;
    const layout = resolveFlowLayout(props.layout, allNodes, isNarrow);
    const nodes = useMemo(() => allNodes.slice(0, layout === "vertical" ? MAX_VERTICAL_NODES : MAX_HORIZONTAL_NODES), [allNodes, layout]);

    const hasError = nodes.some((n) => n.kind === "error");
    const plateInk = hasError ? "terra" : "prussian";
    const defaultId = nodes.find((n) => n.kind === "error")?.id ?? nodes[0]?.id ?? "";
    const selectedId = typeof activeField.value === "string" && nodes.some((n) => n.id === activeField.value) ? activeField.value : defaultId;
    const focusId = hoveredId || selectedId;

    const geom = useMemo(() => buildStepFlowGeometry(nodes, layout, props.edges ?? undefined), [nodes, layout, props.edges]);
    const sig = useMemo(
      () => [
        layout,
        ...geom.arrows.map((a) => `${a.key}:${a.d}`),
        ...geom.boxes.filter((b) => b.kind === "error").map((b) => `err-${b.id}:${b.x}:${b.cx}:${b.cy}`),
      ].join("|"),
      [layout, geom.arrows, geom.boxes],
    );
    useIsomorphicLayoutEffect(() => { animRef.current?.sync(svgRef.current, false); }, [sig]);

    const activeNode = nodes.find((n) => n.id === selectedId);
    const fixCmd = nodes.find((n) => (n.kind === "fix" || n.kind === "error") && n.metric)?.metric;
    const copyCmd = activeNode?.metric || fixCmd;
    const copied = Boolean(copyCmd && copiedKey === copyCmd);
    const maxChars = layout === "vertical" ? 26 : nodes.length >= 5 ? 12 : 14;

    return (
      <section
        ref={sectionRef}
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-testid="trait-step-flow"
        data-layout={layout}
        data-canvas-ink={plateInk}
        data-ink={plateInk}
        data-active-part={focusId || undefined}
        aria-label={title}
        className={`tc-plate tc-scene ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="tc-split" data-stack={geom.stackSplit ? "true" : undefined}>
          <div className="tc-sketch-well">
            <svg ref={svgRef} viewBox={`0 0 ${geom.w} ${geom.h}`} style={{ aspectRatio: `${geom.w} / ${geom.h}` }} role="img" aria-label={title}>
              {geom.arrows.map((a) => (
                <path
                  key={a.key}
                  d={a.d}
                  className={a.broken ? "tc-ink-guide" : "tc-ink-stroke"}
                  data-ink-draw="true"
                  data-ink-key={`${a.key}:${a.d}`}
                />
              ))}
              {geom.boxes.map((b) => {
                const hot = focusId === b.id;
                const ink = nodeInk(b.kind);
                return (
                  <g
                    key={b.id}
                    data-part={b.id}
                    data-hot={hot ? "true" : undefined}
                    onMouseEnter={() => setHoveredId(b.id)}
                    onMouseLeave={() => setHoveredId("")}
                    onClick={() => activeField.setValue(b.id)}
                  >
                    {b.kind === "error" && layout !== "vertical" ? (
                      <>
                        <circle cx={b.cx} cy={b.cy} r={Math.min(b.w, b.h) * 0.56} className="tc-ink-wash" data-ink-wash="true" style={{ fill: "color-mix(in srgb, var(--ink-coral) 14%, transparent)" }} />
                        <path
                          className="tc-ink-accent"
                          style={{ stroke: "var(--ink-coral)" }}
                          data-ink-draw="true"
                          data-ink-key={`err-${b.id}:${b.cx}:${b.cy}`}
                          d={`M ${b.cx - 11} ${b.cy - 11} L ${b.cx + 11} ${b.cy + 11} M ${b.cx + 11} ${b.cy - 11} L ${b.cx - 11} ${b.cy + 11}`}
                        />
                        <text className="tc-ink-label" x={b.cx} y={b.y + b.h + 15} textAnchor="middle" style={{ fill: "var(--ink-coral)" }}>
                          {clipNodeText(b.label, 20)}
                        </text>
                      </>
                    ) : b.kind === "error" ? (
                      <>
                        <rect
                          x={b.x}
                          y={b.y}
                          width={b.w}
                          height={b.h}
                          rx="11"
                          className="tc-ink-wash"
                          data-ink-wash="true"
                          style={{ fill: "color-mix(in srgb, var(--ink-coral) 13%, var(--surface))" }}
                        />
                        <rect
                          x={b.x}
                          y={b.y}
                          width={b.w}
                          height={b.h}
                          rx="11"
                          fill="none"
                          stroke="var(--ink-coral)"
                          strokeWidth={hot ? 2.2 : 1.7}
                          strokeDasharray="5 3"
                        />
                        <path
                          className="tc-ink-accent"
                          style={{ stroke: "var(--ink-coral)" }}
                          data-ink-draw="true"
                          data-ink-key={`err-${b.id}:${b.x}:${b.cy}`}
                          d={`M ${b.x + 16} ${b.cy - 6} L ${b.x + 28} ${b.cy + 6} M ${b.x + 28} ${b.cy - 6} L ${b.x + 16} ${b.cy + 6}`}
                        />
                        <text className="tc-ink-label" x={b.x + 40} y={b.cy + 4} textAnchor="start" style={{ fill: "var(--ink-coral)", stroke: "none" }}>
                          {clipNodeText(b.label, 24)}
                        </text>
                      </>
                    ) : (
                      <>
                        <rect
                          x={b.x}
                          y={b.y}
                          width={b.w}
                          height={b.h}
                          rx="11"
                          fill={b.kind === "fix" || b.kind === "ok" ? "color-mix(in srgb, var(--ink-teal) 9%, var(--surface))" : "var(--surface)"}
                          stroke={hot ? ink : "var(--line-strong)"}
                          strokeWidth={hot ? 2.1 : 1.6}
                          strokeDasharray={b.kind === "warn" ? "4 3" : undefined}
                        />
                        <text className="tc-ink-label" x={b.cx} y={b.cy - (b.metric ? 3 : -4)} textAnchor="middle" style={{ fill: nodeTextInk(b.kind), stroke: "none" }}>
                          {clipNodeText(b.label, maxChars)}
                        </text>
                        {b.metric ? (
                          <text className="tc-ink-sub" x={b.cx} y={b.cy + 13} textAnchor="middle" style={{ stroke: "none" }}>
                            {clipNodeText(b.metric, maxChars + 2)}
                          </text>
                        ) : null}
                      </>
                    )}
                  </g>
                );
              })}
              <circle className="tc-ink-nib" cx="0" cy="0" r="3.4" />
            </svg>
            <div className="tc-sketch-bar">
              <button type="button" onClick={() => animRef.current?.sync(svgRef.current, true)} className="tc-pill-btn forma-press" aria-label={fr ? "Rejouer le tracé" : "Replay flow"}>
                <RotateCcw size={11} strokeWidth={2.2} aria-hidden="true" />
                <span>{fr ? "Rejouer" : "Replay"}</span>
              </button>
            </div>
          </div>

          <div className="tc-side">
            <h3 className="tc-title">{title}</h3>
            <div className="tc-callouts p-0">
              {nodes.map((n, i) => {
                const hot = focusId === n.id;
                return (
                  <button
                    key={n.id}
                    type="button"
                    className="tc-callout"
                    data-part={n.id}
                    data-hot={hot ? "true" : undefined}
                    aria-pressed={selectedId === n.id}
                    onMouseEnter={() => setHoveredId(n.id)}
                    onMouseLeave={() => setHoveredId("")}
                    onClick={() => activeField.setValue(n.id)}
                  >
                    <span className="tc-callout-num" style={{ background: nodeInk(n.kind) }}>{badgeGlyph(n.kind, i)}</span>
                    <span className="tc-callout-txt">
                      <strong>{n.label}</strong>
                      {n.detail ? ` — ${n.detail}` : ""}
                    </span>
                  </button>
                );
              })}
            </div>
            {copyCmd ? (
              <div className="pt-1">
                <button type="button" data-testid="step-flow-copy" data-copied={copied ? "true" : undefined} className="tc-pill-btn forma-press" onClick={() => copy(copyCmd, copyCmd)}>
                  <span className="forma-copy-icon" aria-hidden="true">
                    <Copy size={12} strokeWidth={2} className="forma-copy-glyph" />
                    <Check size={12} strokeWidth={2.3} className="forma-check-glyph" />
                  </span>
                  <span>{copied ? (fr ? "Copié" : "Copied") : `${fr ? "Copier" : "Copy"} : ${copyCmd.slice(0, 32)}`}</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </section>
    );
  },
});
