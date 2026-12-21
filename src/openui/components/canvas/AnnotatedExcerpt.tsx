/**
 * Inline X-Ray text highlighter for contracts, clauses, articles, and code snippets.
 * Couples clickable ink-highlighted `TextSpan` passages bidirectionally with note callouts below.
 */
import "@/styles/traitCanvas.css";
import "@/styles/traitCanvasActions.css";
import { Fragment, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, Copy } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { cleanText, prefersReducedMotion, readElementProps, useCanvasCopy } from "./canvasKit";

const SPAN_TONES = ["plain", "key", "warn", "good", "term"] as const;
type SpanTone = (typeof SPAN_TONES)[number];

interface RawSpan {
  readonly id?: unknown;
  readonly text?: unknown;
  readonly tone?: unknown;
  readonly tag?: unknown;
  readonly note?: unknown;
}

interface CleanSpan {
  readonly id: string;
  readonly text: string;
  readonly tone: SpanTone;
  readonly tag?: string;
  readonly note?: string;
}

const isTone = (v: unknown): v is SpanTone => typeof v === "string" && (SPAN_TONES as readonly string[]).includes(v);

function toneInk(tone: SpanTone): string {
  if (tone === "warn") return "var(--ink-coral)";
  if (tone === "good") return "var(--ink-teal)";
  if (tone === "key") return "var(--ink-steel)";
  if (tone === "term") return "var(--ink-amber)";
  return "var(--fg)";
}

function toneGlyph(tone: SpanTone): string {
  if (tone === "warn") return "!";
  if (tone === "good") return "✓";
  if (tone === "key") return "◆";
  return "?";
}

const NO_TRAIL_SPACE_RE = /[\s([«"'‘’“”—–/-]$/;
const NO_LEAD_SPACE_RE = /^[\s.,;:!?)\]»"'‘’“”%…]/;

function needsJoinSpace(prevText: string, curText: string): boolean {
  return Boolean(prevText && curText) && !NO_TRAIL_SPACE_RE.test(prevText) && !NO_LEAD_SPACE_RE.test(curText);
}

export const TextSpan = defineComponent({
  name: "TextSpan",
  description:
    'One inline span inside AnnotatedExcerpt: id, verbatim text, optional tone ("plain"|"key"|"warn"|"good"|"term"), optional short tag, optional concise note explaining why it matters.',
  props: z.object({
    id: z.string(),
    text: z.string(),
    tone: z.enum(SPAN_TONES).nullable().optional(),
    tag: z.string().nullable().optional(),
    note: z.string().nullable().optional(),
  }),
  component: () => null,
});

export const AnnotatedExcerpt = defineComponent({
  name: "AnnotatedExcerpt",
  description:
    "Inline X-ray text highlight card for contracts, legal clauses, articles, or code snippets (title, source label, $focus string, spans: TextSpan[]).",
  props: z.object({
    title: z.string(),
    source: z.string(),
    focus: reactive(z.string()),
    spans: z.array(TextSpan.ref),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const fr = host?.lang === "fr";
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const focusField = useStateField("focus", props.focus);
    const [hovered, setHovered] = useState("");
    const { copiedKey, copy } = useCanvasCopy();
    const noteRefs = useRef<Map<string, HTMLDivElement>>(new Map());

    const title = cleanText(props.title, 72) || (fr ? "Rayon X" : "X-Ray Excerpt");
    const source = cleanText(props.source, 64);

    const spans = useMemo<CleanSpan[]>(() => {
      const raw = readElementProps<RawSpan>(props.spans, "TextSpan"), seen = new Map<string, number>();
      return raw.flatMap((r, i) => {
        const text = typeof r.text === "string" ? r.text.replace(/[\u0000-\u001f\u007f]/g, " ") : "";
        if (!text) return [];
        const base = cleanText(r.id, 32) || `sp${i}`, dup = seen.get(base) ?? 0;
        seen.set(base, dup + 1);
        const id = dup === 0 ? base : `${base}-${dup}`;
        const tone: SpanTone = isTone(r.tone) ? r.tone : "plain";
        const tag = cleanText(r.tag, 28) || undefined;
        const note = cleanText(r.note, 180) || undefined;
        return [{ id, text, tone, ...(tag ? { tag } : {}), ...(note ? { note } : {}) }];
      });
    }, [props.spans]);

    const annotated = useMemo(() => spans.filter((s) => s.tone !== "plain" && (s.note || s.tag)), [spans]);
    const hasWarn = annotated.some((s) => s.tone === "warn");
    const plateInk = hasWarn ? "verm" : "prussian";
    const selected = typeof focusField.value === "string" && annotated.some((s) => s.id === focusField.value)
      ? focusField.value
      : (annotated[0]?.id ?? "");
    const active = hovered || selected;
    const selectSpan = (id: string) => {
      focusField.setValue(id);
      const node = noteRefs.current.get(id);
      if (node && typeof node.scrollIntoView === "function") {
        node.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
      }
    };

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-testid="trait-annotated-excerpt"
        data-canvas-ink={plateInk}
        data-ink={plateInk}
        aria-label={title}
        className={`tc-plate ${patchClass(isPatched, pulseKey)}`}
      >
        <header className="tc-head border-b border-[color:var(--line)]" data-has-source={source ? "true" : undefined}>
          <h3 className="tc-title">{title}</h3>
          {source ? <span className="tc-meta">{source}</span> : null}
        </header>

        <div className="tc-excerpt-txt">
          {spans.map((s, i) => (
            <Fragment key={s.id}>
              {i > 0 && needsJoinSpace(spans[i - 1]!.text, s.text) ? " " : null}
              {s.tone === "plain" ? (
                <span>{s.text}</span>
              ) : (
                <button
                  type="button"
                  className="tc-span"
                  data-tone={s.tone}
                  data-hot={active === s.id ? "true" : undefined}
                  aria-pressed={selected === s.id}
                  onMouseEnter={() => setHovered(s.id)}
                  onMouseLeave={() => setHovered("")}
                  onClick={() => selectSpan(s.id)}
                >
                  {s.text}
                </button>
              )}
            </Fragment>
          ))}
        </div>

        {annotated.length > 0 ? (
          <div className="tc-callouts tc-excerpt-notes border-t border-[color:var(--line)]" data-has-active={active ? "true" : undefined}>
            {annotated.map((s) => {
              const hot = active === s.id;
              const copyText = `${s.tag ? `${s.tag} : ` : ""}${s.note || s.text}`;
              const isCopied = copiedKey === s.id;
              return (
                <div
                  key={s.id}
                  ref={(el) => { if (el) noteRefs.current.set(s.id, el); else noteRefs.current.delete(s.id); }}
                  className="tc-excerpt-note"
                  data-hot={hot ? "true" : undefined}
                  style={{ "--note-ink": toneInk(s.tone) } as CSSProperties}
                  onMouseEnter={() => setHovered(s.id)}
                  onMouseLeave={() => setHovered("")}
                >
                  <button
                    type="button"
                    className="tc-callout"
                    data-hot={hot ? "true" : undefined}
                    aria-pressed={selected === s.id}
                    onClick={() => focusField.setValue(s.id)}
                  >
                    <span className="tc-callout-num" style={{ background: toneInk(s.tone) }}>{toneGlyph(s.tone)}</span>
                    <span className="tc-callout-txt">
                      {s.tag ? <strong>{s.tag} : </strong> : null}
                      {s.note || s.text}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="excerpt-note-copy"
                    data-copied={isCopied ? "true" : undefined}
                    data-hot-btn={hot ? "true" : undefined}
                    aria-hidden={!hot || undefined}
                    tabIndex={hot ? 0 : -1}
                    onClick={() => copy(copyText, s.id)}
                    className="tc-icon-copy-btn tc-excerpt-note-copy forma-press"
                    aria-label={isCopied ? (fr ? "Copié" : "Copied") : (fr ? "Copier la note" : "Copy note")}
                    title={isCopied ? (fr ? "Copié" : "Copied") : (fr ? "Copier la note" : "Copy note")}
                  >
                    <span className="forma-copy-icon" aria-hidden="true">
                      <Copy size={12} strokeWidth={2} className="forma-copy-glyph" />
                      <Check size={12} strokeWidth={2.3} className="forma-check-glyph" />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}
      </section>
    );
  },
});
