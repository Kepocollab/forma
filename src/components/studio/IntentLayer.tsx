import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { ContextLang } from "@/context/types";
import { useIntentTokens } from "./useIntent";
import "@/styles/intent.css";

interface Props {
  text: string;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  lang: ContextLang;
}

function segments(text: string, tokens: ReturnType<typeof useIntentTokens>): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const token of tokens) {
    if (token.start > at) parts.push(text.slice(at, token.start));
    parts.push(
      <span key={`${token.start}-${token.end}-${token.kind}`} className="intent-token" data-kind={token.kind}>
        {text.slice(token.start, token.end)}
      </span>,
    );
    at = token.end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/**
 * A transparent, pixel-identical twin of the prompt textarea that paints an ink
 * underline under every fragment the local day planner actually counted.
 */
export function IntentLayer({ text, textareaRef, lang }: Props) {
  const tokens = useIntentTokens(text, lang);
  const layer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState<CSSProperties | null>(null);

  const sync = useCallback(() => {
    const field = textareaRef.current;
    const parent = layer.current?.offsetParent;
    if (!field || !(parent instanceof HTMLElement)) return;
    const box = field.getBoundingClientRect();
    const frame = parent.getBoundingClientRect();
    const style = window.getComputedStyle(field);
    const border = (side: "Top" | "Right" | "Bottom" | "Left") => parseFloat(style[`border${side}Width`]) || 0;
    const pad = (side: "Top" | "Right" | "Bottom" | "Left") =>
      `${(parseFloat(style[`padding${side}`]) || 0) + border(side)}px`;
    setMetrics({
      top: `${box.top - frame.top - parent.clientTop}px`,
      left: `${box.left - frame.left - parent.clientLeft}px`,
      width: `${field.clientWidth + border("Left") + border("Right")}px`,
      height: `${field.clientHeight + border("Top") + border("Bottom")}px`,
      paddingTop: pad("Top"),
      paddingRight: pad("Right"),
      paddingBottom: pad("Bottom"),
      paddingLeft: pad("Left"),
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      fontStyle: style.fontStyle,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      wordSpacing: style.wordSpacing,
      textIndent: style.textIndent,
      textAlign: style.textAlign as CSSProperties["textAlign"],
      textTransform: style.textTransform,
      fontVariantNumeric: style.fontVariantNumeric,
      tabSize: style.tabSize,
      direction: style.direction as CSSProperties["direction"],
    } as CSSProperties);
  }, [textareaRef]);

  useLayoutEffect(() => {
    sync();
    const field = textareaRef.current;
    if (!field) return;
    const follow = () => {
      if (inner.current) inner.current.style.transform = `translate3d(0, ${-field.scrollTop}px, 0)`;
    };
    follow();
    field.addEventListener("scroll", follow, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync);
    observer?.observe(field);
    if (field.parentElement) observer?.observe(field.parentElement);
    window.addEventListener("resize", sync);
    void document.fonts?.ready.then(sync).catch(() => undefined);
    return () => {
      field.removeEventListener("scroll", follow);
      observer?.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [sync, textareaRef]);

  return (
    <div ref={layer} className="intent-layer" data-testid="intent-layer" data-ready={metrics !== null}
      style={metrics ?? undefined} aria-hidden="true">
      <div ref={inner} className="intent-layer-text">{segments(text, tokens)}</div>
    </div>
  );
}
