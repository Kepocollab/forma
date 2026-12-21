import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { Plus, X } from "lucide-react";
import { z } from "zod";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { useTravelLens } from "@/hooks/useTravelLens";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { CheckGlyph } from "./CheckGlyph";
import { LiquidValue, useListFlip } from "./interactiveMotion";
import { parseTimelineStored, TimelineContext, useTimeline, type TimelineEntry, type TimelineState } from "./timelineContext";
import { useImmediateInstrumentField } from "./useImmediateInstrumentField";

function shortNote(raw: string | undefined): string | null {
  const clean = raw?.trim() ?? "";
  return clean && clean.length <= 40 ? clean : null;
}

function useLang(): "fr" | "en" {
  return useFormaHost()?.lang ?? (typeof document !== "undefined" && /^fr(?:-|$)/i.test(document.documentElement.lang) ? "fr" : "en");
}

function TimelineRowView({ id, phase, title, windowLabel, note, done, readOnly, visible = true, isCustom = false, onToggle, bindAttrs }: {
  id: string; phase: string; title: string; windowLabel: string; note?: string; done: boolean; readOnly: boolean;
  visible?: boolean; isCustom?: boolean; onToggle: () => void; bindAttrs?: Record<string, string | undefined>;
}) {
  const wave = useOpticalWave("positive");
  const noteText = shortNote(note);
  return (
    <div data-timeline-id={id} data-open={visible ? "true" : "false"} aria-hidden={!visible || undefined} inert={!visible || undefined} className="forma-liquid-expand">
      <div className="forma-liquid-inner">
        <div {...(bindAttrs ?? {})} className={`forma-wave-row forma-row-hover group flex w-full min-w-0 items-center gap-2 border-t border-[color:var(--line)] px-3.5 py-2.5 transition-colors duration-[180ms] motion-reduce:transition-none [@media(hover:hover)]:hover:bg-[var(--surface-hover)]${isCustom ? " forma-reveal" : ""}`}>
          <button type="button" role="checkbox" aria-checked={done} tabIndex={visible ? 0 : -1} disabled={readOnly || !visible}
            onPointerDown={wave.onPointerDown} onClick={(event) => { wave.trigger(event, !done ? "positive" : "signal"); onToggle(); }}
            className="forma-focus-glow flex min-h-11 min-w-0 flex-1 cursor-pointer items-start gap-3 text-left disabled:cursor-default">
            <CheckGlyph checked={done} shape="circle" className="mt-0.5" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-2 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
                <span>{phase}</span>
                {windowLabel ? <span className="tabular-nums opacity-80">{windowLabel}</span> : null}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                <span className={`min-w-0 flex-1 text-[13px] leading-5 [overflow-wrap:anywhere] transition-colors duration-200 motion-reduce:transition-none ${done ? "text-[var(--fg-muted)]" : "text-[var(--fg)]"}`}>
                  <span data-done={done ? "true" : "false"} className="forma-strike-text w-fit max-w-full">{title}</span>
                </span>
                {noteText ? <span title={noteText} className="text-[12px] leading-4 text-[var(--fg-muted)] sm:max-w-[42%] sm:shrink-0 sm:truncate sm:text-right">{noteText}</span> : null}
              </span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export const TimelineItem = defineComponent({
  name: "TimelineItem",
  description:
    "Milestone inside TimelineBoard: id, phase, title, window label, boolean $done state, optional short note.",
  props: z.object({
    id: z.string(),
    phase: z.string(),
    title: z.string(),
    window: z.string(),
    done: reactive(z.boolean()),
    note: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.id, props.done);
    const ctx = useTimeline();
    const readOnly = Boolean(useFormaHost()?.readOnly);
    const done = field.value === true;
    const reg = ctx?.registerItem;
    const rem = ctx?.removeItem;
    useLayoutEffect(() => () => rem?.(props.id), [props.id, rem]);
    useLayoutEffect(() => { reg?.({ id: props.id, phase: props.phase, window: props.window, done }); }, [reg, props.id, props.phase, props.window, done]);
    const visible = !ctx || ctx.activeFilter === "All" || ctx.activeFilter === props.phase;
    return (
      <TimelineRowView id={props.id} phase={props.phase} title={ctx?.renamed[props.id] ?? props.title} windowLabel={props.window}
        note={props.note} done={done} readOnly={readOnly} visible={visible} onToggle={() => field.setValue(!done)}
        bindAttrs={bindSource ? (bindSource() as Record<string, string | undefined>) : undefined} />
    );
  },
});

export const TimelineBoard = defineComponent({
  name: "TimelineBoard",
  description:
    "Phased roadmap/schedule of TimelineItem milestones with phase filter pills (title, $filter, items[]).",
  props: z.object({
    title: z.string(),
    filter: reactive(z.string()),
    items: z.array(TimelineItem.ref),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const field = useStateField("filter", props.filter);
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = useLang();
    const fr = lang === "fr";
    const [entries, setEntries] = useState<TimelineEntry[]>([]);
    const [adding, setAdding] = useState(false);
    const [draftTitle, setDraftTitle] = useState("");
    const [draftPhase, setDraftPhase] = useState("");
    const [draftWindow, setDraftWindow] = useState("");
    const { value: { customItems, renamed }, edit } =
      useImmediateInstrumentField("TimelineBoard", `timeline:${props.title}`, bind["data-openui-source"], parseTimelineStored);

    const registerItem = useCallback((entry: TimelineEntry) => {
      setEntries((prev) => {
        const idx = prev.findIndex((item) => item.id === entry.id);
        const cur = prev[idx];
        if (idx < 0) return [...prev, entry];
        if (cur && cur.phase === entry.phase && cur.window === entry.window && cur.done === entry.done) return prev;
        const next = prev.slice();
        next[idx] = entry;
        return next;
      });
    }, []);
    const removeItem = useCallback((id: string) => {
      setEntries((prev) => (prev.some((item) => item.id === id) ? prev.filter((item) => item.id !== id) : prev));
    }, []);
    const rename = useCallback((id: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      edit((stored) => ({
        customItems: stored.customItems.map((item) => item.id === id ? { ...item, title: clean } : item),
        renamed: { ...stored.renamed, [id]: clean },
      }));
    }, [edit]);
    const toggleCustom = useCallback((id: string) => {
      edit((stored) => stored.customItems.some((item) => item.id === id)
        ? { ...stored, customItems: stored.customItems.map((item) => item.id === id ? { ...item, done: !item.done } : item) }
        : stored);
    }, [edit]);

    const phases = useMemo(() => {
      const seen = new Set<string>();
      for (const item of entries) if (item.phase) seen.add(item.phase);
      for (const item of customItems) if (item.phase) seen.add(item.phase);
      return Array.from(seen);
    }, [entries, customItems]);
    const options = useMemo(() => ["All", ...phases], [phases]);
    const activeFilter = typeof field.value === "string" && options.includes(field.value) ? field.value : "All";
    const lens = useTravelLens(activeFilter, options.join("|"));
    const roving = useRovingHighlight('[role="radio"]');
    const listRef = useRef<HTMLDivElement | null>(null);
    const setFilterRef = useCallback((el: HTMLDivElement | null) => {
      lens.containerRef.current = el;
      roving.containerRef.current = el;
    }, [lens.containerRef, roving.containerRef]);

    const filterKeys = (event: KeyboardEvent<HTMLDivElement>) => {
      if (options.length === 0) return;
      const idx = Math.max(0, options.indexOf(activeFilter));
      let nextIdx = -1;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIdx = (idx + 1) % options.length;
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIdx = (idx - 1 + options.length) % options.length;
      else if (event.key === "Home") nextIdx = 0;
      else if (event.key === "End") nextIdx = options.length - 1;
      const nextOption = options[nextIdx];
      if (nextIdx >= 0 && nextOption !== undefined) {
        event.preventDefault();
        field.setValue(nextOption);
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
        buttons[nextIdx]?.focus({ preventScroll: true });
      }
    };

    const submit = () => {
      const cleanTitle = draftTitle.trim();
      if (!cleanTitle) return;
      const phase = draftPhase.trim() || (activeFilter !== "All" ? activeFilter : phases[0] ?? (fr ? "Jalon" : "Milestone"));
      edit((stored) => ({
        ...stored,
        customItems: [...stored.customItems, { id: `ms-${Date.now().toString(36)}-${stored.customItems.length}`, phase, title: cleanTitle, window: draftWindow.trim(), note: "", done: false }],
      }));
      setDraftTitle("");
      setDraftWindow("");
      setAdding(false);
    };

    const flipKey = `${activeFilter}::${entries.map((item) => item.id).join("|")}::${customItems.map((item) => item.id).join("|")}`;
    useListFlip(listRef, flipKey, "[data-timeline-id]", "timelineId", 260);
    const doneCount = entries.filter((item) => item.done).length + customItems.filter((item) => item.done).length;
    const totalCount = entries.length + customItems.length;
    const ratio = totalCount > 0 ? Math.min(1, Math.max(0, doneCount / totalCount)) : 0;
    const complete = totalCount > 0 && doneCount === totalCount;
    const value = useMemo<TimelineState>(
      () => ({ customItems, renamed, activeFilter, registerItem, removeItem, rename }),
      [customItems, renamed, activeFilter, registerItem, removeItem, rename],
    );

    return (
      <section {...bind} {...patchAttrs(isPatched, pulseKey)} aria-label={props.title} data-testid="forma-timeline-board" className={`forma-reveal flex flex-col gap-2.5 ${patchClass(isPatched, pulseKey)}`}>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3 px-0.5">
            <div className="flex min-w-0 items-baseline gap-2.5">
              <h3 className="truncate font-[family-name:var(--font-display)] text-[14px] font-semibold tracking-[-0.015em] text-[var(--fg)]">{props.title}</h3>
              <span className="shrink-0 text-[12px] font-medium tabular-nums text-[var(--fg-muted)]">
                <LiquidValue text={`${doneCount} / ${totalCount}`} />
              </span>
            </div>
            {!readOnly ? (
              <button type="button" aria-expanded={adding} data-copied={adding ? "true" : undefined} aria-label={adding ? (fr ? "Fermer" : "Close") : (fr ? "Ajouter" : "Add")} onClick={() => setAdding((prev) => !prev)}
                className="forma-press forma-focus-glow inline-flex min-h-9 max-[639px]:min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] px-3 text-[12px] font-medium text-[var(--fg)] motion-reduce:transition-none [@media(pointer:coarse)]:min-h-11">
                <span className="forma-copy-icon" style={{ width: 14, height: 14 }} aria-hidden="true">
                  <Plus size={14} className="forma-copy-glyph" />
                  <X size={14} className="forma-check-glyph" />
                </span>
                <span>{adding ? (fr ? "Fermer" : "Close") : (fr ? "Ajouter" : "Add")}</span>
              </button>
            ) : null}
          </div>
          <div aria-hidden="true" className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--surface-alt)]">
            <div className="h-full w-full origin-left rounded-full transition-transform duration-300 ease-[var(--ease-morph)] motion-reduce:transition-none"
              style={{ transform: `scaleX(${ratio})`, background: complete ? "var(--positive)" : "linear-gradient(90deg, var(--signal), var(--cyan))" }} />
          </div>
          <div className="forma-liquid-expand" data-open={adding && !readOnly ? "true" : "false"} aria-hidden={!adding || readOnly} inert={!adding || readOnly}>
            <div className="forma-liquid-inner">
              <form
                onSubmit={(event) => { event.preventDefault(); submit(); }}
                onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setAdding(false); setDraftTitle(""); setDraftPhase(""); setDraftWindow(""); } }}
                className="flex flex-wrap items-center gap-2 pt-0.5"
              >
                <input type="text" value={draftTitle} onChange={(event) => setDraftTitle(event.currentTarget.value)}
                  placeholder={fr ? "Nouveau jalon…" : "New milestone…"}
                  aria-label={fr ? "Titre du jalon" : "Milestone title"}
                  className="forma-field-flat min-h-9 max-[639px]:min-h-11 min-w-[10rem] flex-1 rounded-[10px] border border-[color:var(--line-strong)] bg-[var(--surface)] px-3 text-[13px] max-sm:text-[16px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] [@media(pointer:coarse)]:min-h-11" />
                <input type="text" value={draftPhase} onChange={(event) => setDraftPhase(event.currentTarget.value)}
                  placeholder={phases[0] ?? (fr ? "Phase" : "Phase")}
                  aria-label={fr ? "Phase" : "Phase"}
                  className="forma-field-flat min-h-9 max-[639px]:min-h-11 w-28 rounded-[10px] border border-[color:var(--line)] bg-[var(--surface)] px-2.5 text-[12px] max-sm:text-[16px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] [@media(pointer:coarse)]:min-h-11" />
                <input type="text" value={draftWindow} onChange={(event) => setDraftWindow(event.currentTarget.value)}
                  placeholder={fr ? "Créneau" : "Window"}
                  aria-label={fr ? "Créneau" : "Window"}
                  className="forma-field-flat min-h-9 max-[639px]:min-h-11 w-24 rounded-[10px] border border-[color:var(--line)] bg-[var(--surface)] px-2.5 text-[12px] max-sm:text-[16px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] [@media(pointer:coarse)]:min-h-11" />
                <button type="submit" disabled={!draftTitle.trim()} className="forma-press forma-focus-glow min-h-9 max-[639px]:min-h-11 shrink-0 cursor-pointer rounded-[10px] border border-[color:var(--line-strong)] bg-[var(--surface-alt)] px-3 text-[12px] font-medium text-[var(--fg)] disabled:cursor-default disabled:opacity-45 motion-reduce:transition-none [@media(pointer:coarse)]:min-h-11">
                  {fr ? "Ajouter" : "Add"}
                </button>
              </form>
            </div>
          </div>
          {phases.length > 0 ? (
            <div ref={setFilterRef} role="radiogroup" aria-label={fr ? "Filtrer par phase" : "Filter by phase"} onKeyDown={filterKeys}
              onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave} onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}
              className="forma-lens-group forma-roving-host relative flex w-fit max-w-full flex-wrap gap-1 rounded-[18px] bg-[var(--surface-alt)] p-1">
              <RovingPill style={roving.pillStyle} className="rounded-[14px]" />
              {lens.lensStyle ? <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-[14px]" style={lens.lensStyle} /> : null}
              {options.map((option) => {
                const active = option === activeFilter;
                return (
                  <button key={option} ref={lens.setItemRef(option)} type="button" role="radio" tabIndex={active ? 0 : -1} aria-checked={active}
                    onClick={() => field.setValue(option)}
                    className={`forma-press forma-focus-glow relative z-10 min-h-8 max-[639px]:min-h-11 cursor-pointer rounded-[14px] px-3 py-1 text-[12px] font-medium leading-4 motion-reduce:transition-none [@media(pointer:coarse)]:min-h-11 ${
                      active ? (lens.lensStyle ? "text-[var(--fg)]" : "bg-[var(--surface)] text-[var(--fg)]") : "text-[var(--fg-muted)] [@media(hover:hover)]:hover:text-[var(--fg)]"
                    }`}>
                    {option === "All" ? (fr ? "Tout" : "All") : option}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
        <div data-board-list="" className="overflow-hidden rounded-[20px] border border-[color:var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
          <div ref={listRef} className="-mt-px">
            <TimelineContext.Provider value={value}>
              {renderNode(props.items ?? [])}
              {customItems.map((item) => (
                <TimelineRowView key={item.id} id={item.id} phase={item.phase} title={renamed[item.id] ?? item.title} windowLabel={item.window}
                  note={item.note} done={item.done} readOnly={readOnly} isCustom visible={activeFilter === "All" || item.phase === activeFilter} onToggle={() => toggleCustom(item.id)} />
              ))}
            </TimelineContext.Provider>
          </div>
        </div>
      </section>
    );
  },
});
