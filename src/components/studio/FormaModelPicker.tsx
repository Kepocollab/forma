import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { ContextLang } from "@/context/types";
import { popupPosition, usePanelPresence } from "./Popup";
import { ModelBrandIcon } from "./AiBrandIcons";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";

export interface FormaModelPickerProps {
  id?: string;
  testId?: string;
  ariaLabel: string;
  value: string;
  options: readonly string[];
  lang?: ContextLang;
  disabled?: boolean;
  className?: string;
  onChange: (modelId: string) => void;
}

/** Formats raw model ids into clean, authentic model names (logo carries the maker identity). */
export function formatModelName(id: string): string {
  const low = id.toLowerCase();
  if (low === "scaledown/toolcall:free") return "ScaleDown Toolcall";
  const short = (id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id)
    .replace(/(?:-free|:free)$/i, "")
    .replace(/-it$/i, "")
    .replace(/-a\d+b(?:-reasoning)?$/i, "")
    .replace(/-latest$/i, "")
    .replace(/-\d{4}$/, "");
  if (/^o[134](?:-|$)/i.test(short)) return short.toLowerCase();
  return short
    .replace(/(\d)-(\d)(?=-|$)/g, "$1.$2")
    .replace(/-v(\d)/gi, " V$1")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .replace(/^Gemini\s+/i, "Gemini ")
    .replace(/^Gpt\s+/i, "GPT-")
    .replace(/^Claude\s+/i, "Claude ")
    .replace(/^Deepseek\s+/i, "DeepSeek ")
    .replace(/^Qwen(\d)/i, "Qwen $1")
    .replace(/^Glm\b/i, "GLM")
    .replace(/^Lfm\b/i, "LFM")
    .replace(/\bOss\b/g, "OSS")
    .replace(/\bQwq\b/g, "QwQ")
    .replace(/\bMinimax\b/g, "MiniMax")
    .replace(/\bVl\b/g, "VL")
    .replace(/\b(\d+(?:\.\d+)?)b\b/gi, "$1B");
}

export function modelFamilyKey(id: string): string {
  const low = id.toLowerCase();
  if (low.includes("gemma")) return "gemma";
  if (low.includes("gemini") || low.startsWith("google/")) return "google";
  if (low.includes("gpt") || low.startsWith("openai/") || /^o[134]-/.test(low)) return "openai";
  if (low.includes("claude") || low.startsWith("anthropic/")) return "anthropic";
  if (low.includes("nemotron") || low.startsWith("nvidia/")) return "nvidia";
  if (low.includes("glm") || low.startsWith("z-ai/")) return "zai";
  if (low.includes("llama") || low.includes("muse-") || low.startsWith("meta/") || low.startsWith("meta-llama/")) return "meta";
  if (low.startsWith("liquid/") || low.includes("lfm-")) return "liquid";
  if (low.startsWith("recursive/")) return "recursive";
  if (low.startsWith("scaledown/")) return "scaledown";
  if (low.includes("deepseek")) return "deepseek";
  if (low.includes("mistral") || low.includes("ministral") || low.includes("magistral") || low.includes("devstral") || low.includes("codestral") || low.includes("pixtral") || low.includes("voxtral") || low.includes("mixtral") || low.startsWith("mistralai/")) return "mistral";
  if (low.includes("qwen") || low.includes("qwq")) return "qwen";
  if (low.includes("grok") || low.startsWith("x-ai/") || low.startsWith("xai/")) return "xai";
  return "other";
}

export function formatModelOption(id: string, _lang: ContextLang = "en"): string {
  return formatModelName(id);
}

const MAX_MENU_HEIGHT = 360;

/** Custom optical-glass model dropdown replacing native OS `<select>` pickers across WorkspaceMenu and LiveConnectModal. */
export function FormaModelPicker({
  id, testId, ariaLabel, value, options, lang = "en", disabled = false,
  className = "fs-model-select forma-press forma-focus-glow", onChange,
}: FormaModelPickerProps) {
  const normalized = useMemo(() => {
    const unique = Array.from(new Set(options.map((item) => item.trim()).filter(Boolean)));
    const trimmed = value.trim();
    return trimmed && !unique.includes(trimmed) ? [trimmed, ...unique] : unique;
  }, [options, value]);

  const selectedIndex = normalized.indexOf(value.trim());
  const activeValue = selectedIndex >= 0 ? normalized[selectedIndex]! : (normalized[0] ?? "");
  const displayLabel = activeValue ? formatModelOption(activeValue, lang) : (lang === "fr" ? "Choisir un modèle" : "Select model");

  const [open, setOpen] = useState(false);
  const present = usePanelPresence(open, 180);
  const [highlighted, setHighlighted] = useState(Math.max(0, selectedIndex));
  const roving = useRovingHighlight('[role="option"]');
  const { showAt, clear } = roving;
  // The portal unmounts between opens: never re-mount a stale pill.
  useLayoutEffect(() => { if (!present) clear(); }, [present, clear]);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const uid = useId().replace(/:/g, "");
  const listboxId = `${uid}-model-listbox`;
  const optionId = (index: number) => `${uid}-model-opt-${index}`;
  const clamp = (index: number) => (normalized.length === 0 ? 0 : Math.min(Math.max(index, 0), normalized.length - 1));
  const openMenu = (index: number) => { setHighlighted(clamp(index)); setOpen(true); };
  const closeMenu = (returnFocus: boolean) => { setOpen(false); if (returnFocus) triggerRef.current?.focus({ preventScroll: true }); };
  const selectAt = (index: number) => { const next = normalized[index]; if (next) onChangeRef.current(next); closeMenu(true); };

  useLayoutEffect(() => {
    const trigger = triggerRef.current, list = listRef.current;
    if (!open || !trigger || !list) return;
    let frame = 0;
    let active = true;
    const place = () => {
      frame = 0;
      if (!active) return;
      const bounds = trigger.getBoundingClientRect();
      list.style.width = `${Math.min(window.innerWidth - 20, Math.max(220, bounds.width))}px`;
      const pos = popupPosition(bounds, { width: list.offsetWidth, height: Math.min(MAX_MENU_HEIGHT, list.scrollHeight) }, { width: window.innerWidth, height: window.innerHeight }, "end");
      list.dataset.up = String(pos.up);
      list.style.left = `${pos.left}px`;
      list.style.maxHeight = `${Math.min(MAX_MENU_HEIGHT, pos.max)}px`;
      list.style.top = pos.up ? "auto" : `${pos.edge}px`;
      list.style.bottom = pos.up ? `${pos.edge}px` : "auto";
    };
    const requestPlace = (event?: Event) => {
      if (!active || frame || (event?.target instanceof Node && list.contains(event.target))) return;
      frame = window.requestAnimationFrame(place);
    };
    place();
    const observer = new ResizeObserver(() => requestPlace());
    observer.observe(trigger);
    window.addEventListener("resize", requestPlace);
    window.addEventListener("scroll", requestPlace, true);
    return () => {
      active = false;
      observer.disconnect();
      window.removeEventListener("resize", requestPlace);
      window.removeEventListener("scroll", requestPlace, true);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [open, normalized.length]);

  useLayoutEffect(() => {
    if (!open) return;
    const el = optionRefs.current[highlighted];
    if (el) showAt(el);
  }, [open, highlighted, normalized.length, showAt]);

  useEffect(() => { setHighlighted((idx) => clamp(idx)); }, [normalized.length]);

  useEffect(() => {
    if (!open) return;
    const el = optionRefs.current[highlighted], list = listRef.current;
    if (!el || !list) return;
    const itemBox = el.getBoundingClientRect(), listBox = list.getBoundingClientRect();
    if (itemBox.top < listBox.top) list.scrollTop -= listBox.top - itemBox.top + 6;
    else if (itemBox.bottom > listBox.bottom) list.scrollTop += itemBox.bottom - listBox.bottom + 6;
  }, [open, highlighted]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (listRef.current?.contains(target)) { event.stopPropagation(); return; }
      if (!rootRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeMenu(true); return; }
      if (event.key === "Tab") { setOpen(false); return; }
      if (normalized.length === 0) return;
      if (event.key === "ArrowDown") { event.preventDefault(); event.stopPropagation(); setHighlighted((i) => (i + 1) % normalized.length); }
      else if (event.key === "ArrowUp") { event.preventDefault(); event.stopPropagation(); setHighlighted((i) => (i - 1 + normalized.length) % normalized.length); }
      else if (event.key === "Home") { event.preventDefault(); event.stopPropagation(); setHighlighted(0); }
      else if (event.key === "End") { event.preventDefault(); event.stopPropagation(); setHighlighted(normalized.length - 1); }
      else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault(); event.stopPropagation();
        const next = normalized[highlighted];
        if (next) onChangeRef.current(next);
        closeMenu(true);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => { window.removeEventListener("pointerdown", onPointerDown, true); window.removeEventListener("keydown", onKeyDown, true); };
  }, [open, highlighted, normalized]);

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (open || normalized.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault(); event.stopPropagation(); openMenu(selectedIndex >= 0 ? selectedIndex : 0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault(); event.stopPropagation(); openMenu(selectedIndex >= 0 ? selectedIndex : normalized.length - 1);
    }
  };

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <button ref={triggerRef} id={id} type="button" role="combobox" data-testid={testId} aria-label={ariaLabel}
        aria-expanded={open} aria-haspopup="listbox" aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && normalized.length > 0 ? optionId(highlighted) : undefined}
        disabled={disabled || normalized.length === 0}
        onClick={() => (open ? closeMenu(false) : openMenu(selectedIndex >= 0 ? selectedIndex : 0))}
        onKeyDown={onTriggerKeyDown} className={className}>
        {activeValue ? <ModelBrandIcon modelId={activeValue} size={15} /> : null}
        <span className="min-w-0 flex-1 truncate text-left tabular-nums">{displayLabel}</span>
        <ChevronDown size={15} strokeWidth={1.9} aria-hidden="true"
          className={`shrink-0 text-[var(--fg-muted)] motion-safe:transition-transform duration-200 [transition-timing-function:var(--ease-morph)] ${open ? "rotate-180" : ""}`} />
      </button>

      {present && typeof document !== "undefined" ? createPortal(
        <div ref={listRef} inert={!open} data-closing={!open || undefined} data-forma-portal="" id={listboxId} role="listbox"
          aria-label={ariaLabel} data-testid={testId ? `${testId}-menu` : "forma-model-menu"} style={{ backgroundColor: "var(--glass-modal)" }}
          className="forma-select-menu forma-glass-modal fixed z-[280] max-h-[min(360px,60dvh)] overflow-y-auto overscroll-contain rounded-[16px] border border-[var(--line-strong)] p-1.5 shadow-[var(--shadow-z3)]">
          <div ref={roving.containerRef} className="relative forma-roving-host"
            onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave} onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
            <RovingPill style={roving.pillStyle} />
            {normalized.map((modelId, index) => {
              const selected = modelId === activeValue;
              return (
                <div key={modelId} ref={(el) => { optionRefs.current[index] = el; }} id={optionId(index)} role="option"
                  data-value={modelId} aria-selected={selected} data-highlighted={index === highlighted ? "true" : "false"}
                  onPointerEnter={() => setHighlighted(index)} onClick={() => selectAt(index)}
                  className={`forma-row-hover forma-press relative z-10 flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] px-3 py-2 text-[13px] leading-4 text-[var(--fg)] ${selected ? "font-semibold" : "font-medium"}`}>
                  <ModelBrandIcon modelId={modelId} size={15} />
                  <span className="min-w-0 flex-1 truncate tabular-nums">{formatModelOption(modelId, lang)}</span>
                  {selected ? <Check size={14} strokeWidth={2.1} aria-hidden="true" className="shrink-0 text-[var(--fg)]" /> : <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
                </div>
              );
            })}
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
