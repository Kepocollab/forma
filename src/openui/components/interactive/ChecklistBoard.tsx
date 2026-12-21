import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { Pencil, Plus, X } from "lucide-react";
import { z } from "zod";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { CheckGlyph } from "./CheckGlyph";
import { ChecklistContext, parseChecklistStored, useChecklist, type ChecklistState } from "./checklistContext";
import { LiquidValue, useListFlip } from "./interactiveMotion";
import { useImmediateInstrumentField } from "./useImmediateInstrumentField";

type ProgressRegistry = { registerChecked: (id: string, checked: boolean) => void; removeChecked: (id: string) => void };
const ChecklistProgressContext = createContext<ProgressRegistry | null>(null);

function shortMeta(meta: string | undefined): string | null {
  const clean = meta?.trim() ?? "";
  return clean && clean.length <= 40 ? clean : null;
}

function useLang(): "fr" | "en" {
  return useFormaHost()?.lang ?? (typeof document !== "undefined" && /^fr(?:-|$)/i.test(document.documentElement.lang) ? "fr" : "en");
}

function InlineCheckRename({ initial, ariaLabel, onCommit, onCancel }: {
  initial: string; ariaLabel: string; onCommit: (next: string) => void; onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const doneRef = useRef(false);
  const commit = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    const clean = draft.trim();
    if (clean && clean !== initial) onCommit(clean);
    else onCancel();
  };
  return (
    <input
      type="text"
      value={draft}
      autoFocus
      aria-label={ariaLabel}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); commit(); }
        else if (event.key === "Escape") { event.preventDefault(); doneRef.current = true; onCancel(); }
      }}
      className="forma-field-flat min-h-9 min-w-0 flex-1 rounded-[8px] border border-[color:var(--control-edge)] bg-[var(--surface)] px-2 py-0.5 text-[13px] leading-5 text-[var(--fg)] outline-none [@media(pointer:coarse)]:min-h-11"
    />
  );
}

function CheckRowView({ id, label, meta, checked, readOnly, isCustom = false, onToggle, onRename, bindAttrs }: {
  id: string; label: string; meta?: string; checked: boolean; readOnly: boolean;
  isCustom?: boolean; onToggle: () => void; onRename: (next: string) => void; bindAttrs?: Record<string, string | undefined>;
}) {
  const wave = useOpticalWave("positive");
  const lang = useLang();
  const [editing, setEditing] = useState(false);
  const metaText = shortMeta(meta);

  return (
    <div
      data-check-id={id}
      {...(bindAttrs ?? {})}
      className={`forma-wave-row forma-row-hover group flex w-full items-center gap-2 px-3.5 py-2 transition-colors duration-[180ms] motion-reduce:transition-none [@media(hover:hover)]:hover:bg-[var(--surface-hover)]${isCustom ? " forma-reveal" : ""}`}
    >
      {!readOnly && editing ? (
        <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5">
          <CheckGlyph checked={checked} />
          <InlineCheckRename
            initial={label}
            ariaLabel={lang === "fr" ? `Renommer ${label}` : `Rename ${label}`}
            onCommit={(next) => { onRename(next); setEditing(false); }}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : (
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          disabled={readOnly}
          onPointerDown={wave.onPointerDown}
          onClick={(event) => { wave.trigger(event, !checked ? "positive" : "signal"); onToggle(); }}
          className="forma-focus-glow flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left disabled:cursor-default"
        >
          <CheckGlyph checked={checked} />
          <span className={`min-w-0 flex-1 text-[13px] leading-5 transition-colors duration-200 motion-reduce:transition-none ${checked ? "text-[var(--fg-muted)]" : "text-[var(--fg)]"}`}>
            <span data-done={checked ? "true" : "false"} className="forma-strike-text w-fit max-w-full">{label}</span>
          </span>
        </button>
      )}
      {metaText ? (
        <span title={metaText} className="ml-auto flex max-w-[40%] shrink-0 justify-end text-right text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
          <span className="truncate">{metaText}</span>
        </span>
      ) : null}
      {!readOnly ? (
        <span className="flex w-8 shrink-0 items-center justify-end max-[639px]:w-11 [@media(pointer:coarse)]:w-11">
          {!editing ? (
            <button
              type="button"
              aria-label={lang === "fr" ? `Renommer ${label}` : `Rename ${label}`}
              onClick={() => setEditing(true)}
              className="forma-press forma-focus-glow inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--fg-muted)] opacity-0 transition-opacity duration-150 focus-visible:opacity-100 motion-reduce:transition-none max-[639px]:h-11 max-[639px]:w-11 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:hover:text-[var(--fg)] [@media(hover:none)]:opacity-60 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
            >
              <Pencil size={13} aria-hidden="true" />
            </button>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

export const CheckItem = defineComponent({
  name: "CheckItem",
  description:
    "Checklist row inside ChecklistBoard: id, label, boolean $checked state, optional short meta.",
  props: z.object({
    id: z.string(),
    label: z.string(),
    checked: reactive(z.boolean()),
    meta: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.id, props.checked);
    const ctx = useChecklist();
    const readOnly = Boolean(useFormaHost()?.readOnly);
    const checked = field.value === true;
    const label = ctx?.renamed[props.id] ?? props.label;
    const progress = useContext(ChecklistProgressContext);
    const reg = progress?.registerChecked;
    const rem = progress?.removeChecked;
    useLayoutEffect(() => () => rem?.(props.id), [props.id, rem]);
    useLayoutEffect(() => { reg?.(props.id, checked); }, [reg, props.id, checked]);

    return (
      <CheckRowView
        id={props.id}
        label={label}
        meta={props.meta}
        checked={checked}
        readOnly={readOnly}
        onToggle={() => field.setValue(!checked)}
        onRename={(next) => ctx?.rename(props.id, next)}
        bindAttrs={bindSource ? (bindSource() as Record<string, string | undefined>) : undefined}
      />
    );
  },
});

export const ChecklistBoard = defineComponent({
  name: "ChecklistBoard",
  description:
    "Interactive checklist panel of CheckItem rows for procedures or action plans (not grocery ShoppingList).",
  props: z.object({ title: z.string(), items: z.array(CheckItem.ref) }),
  component: ({ props, renderNode, bindSource }) => {
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = useLang();
    const [checkedById, setCheckedById] = useState<Record<string, boolean>>({});
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState("");
    const listRef = useRef<HTMLDivElement | null>(null);
    const { value: { customItems, renamed }, edit } =
      useImmediateInstrumentField("ChecklistBoard", `checklist:${props.title}`, bind["data-openui-source"], parseChecklistStored);
    useListFlip(listRef, customItems.map((item) => item.id).join("|"), "[data-check-id]", "checkId", 260);

    const addItem = useCallback((label: string) => {
      const clean = label.trim();
      if (!clean) return;
      edit((stored) => ({
        ...stored,
        customItems: [...stored.customItems, { id: `custom-${Date.now().toString(36)}-${stored.customItems.length}`, label: clean, meta: "", checked: false }],
      }));
    }, [edit]);
    const toggleCustom = useCallback((id: string) => {
      edit((stored) => stored.customItems.some((item) => item.id === id)
        ? { ...stored, customItems: stored.customItems.map((item) => item.id === id ? { ...item, checked: !item.checked } : item) }
        : stored);
    }, [edit]);
    const rename = useCallback((id: string, label: string) => {
      const clean = label.trim();
      if (!clean) return;
      edit((stored) => ({
        customItems: stored.customItems.map((item) => item.id === id ? { ...item, label: clean } : item),
        renamed: { ...stored.renamed, [id]: clean },
      }));
    }, [edit]);
    const value = useMemo<ChecklistState>(() => ({ customItems, renamed, addItem, toggleCustom, rename }), [customItems, renamed, addItem, toggleCustom, rename]);
    const registerChecked = useCallback((id: string, checked: boolean) => setCheckedById((prev) => (prev[id] === checked ? prev : { ...prev, [id]: checked })), []);
    const removeChecked = useCallback((id: string) => setCheckedById((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev }; delete next[id]; return next;
    }), []);
    const progressValue = useMemo(() => ({ registerChecked, removeChecked }), [registerChecked, removeChecked]);

    const doneCount = Object.values(checkedById).filter(Boolean).length + customItems.filter((item) => item.checked).length;
    const totalCount = Object.keys(checkedById).length + customItems.length;
    const ratio = totalCount > 0 ? Math.min(1, Math.max(0, doneCount / totalCount)) : 0;
    const complete = totalCount > 0 && doneCount === totalCount;
    const fr = lang === "fr";
    const submit = () => { if (draft.trim()) { addItem(draft); setDraft(""); } };

    return (
      <section {...bind} {...patchAttrs(isPatched, pulseKey)} aria-label={props.title} data-checklist="" className={`forma-reveal flex flex-col gap-2.5 ${patchClass(isPatched, pulseKey)}`}>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3 px-0.5">
            <div className="flex min-w-0 items-baseline gap-2.5">
              <h3 className="truncate font-[family-name:var(--font-display)] text-[14px] font-semibold tracking-[-0.015em] text-[var(--fg)]">{props.title}</h3>
              <span className="shrink-0 text-[12px] font-medium tabular-nums text-[var(--fg-muted)]">
                <LiquidValue text={`${doneCount} / ${totalCount}`} />
              </span>
            </div>
            {!readOnly ? (
              <button
                type="button"
                aria-expanded={adding}
                data-copied={adding ? "true" : undefined}
                aria-label={adding ? (fr ? "Fermer" : "Close") : (fr ? "Ajouter" : "Add")}
                onClick={() => setAdding((prev) => !prev)}
                className="forma-press forma-focus-glow inline-flex min-h-9 max-[639px]:min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] px-3 text-[12px] font-medium text-[var(--fg)] motion-reduce:transition-none [@media(pointer:coarse)]:min-h-11"
              >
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
              <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="flex items-center gap-2 pt-0.5">
                <input
                  type="text"
                  value={draft}
                  placeholder={fr ? "Nouvelle étape…" : "New step…"}
                  aria-label={fr ? "Nouvelle étape" : "New step"}
                  onChange={(event) => setDraft(event.currentTarget.value)}
                  onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); setAdding(false); setDraft(""); } }}
                  className="forma-field-flat min-h-10 max-[639px]:min-h-11 min-w-0 flex-1 rounded-[12px] border border-[color:var(--line-strong)] bg-[var(--surface)] px-3 text-[13px] max-sm:text-[16px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] [@media(pointer:coarse)]:min-h-11"
                />
                <button type="submit" disabled={!draft.trim()} className="forma-press forma-focus-glow min-h-10 max-[639px]:min-h-11 shrink-0 cursor-pointer rounded-[12px] border border-[color:var(--line-strong)] bg-[var(--surface-alt)] px-3.5 text-[12px] font-medium text-[var(--fg)] disabled:cursor-default disabled:opacity-45 motion-reduce:transition-none [@media(pointer:coarse)]:min-h-11">
                  {fr ? "Ajouter" : "Add"}
                </button>
              </form>
            </div>
          </div>
        </div>
        <ChecklistContext.Provider value={value}>
          <ChecklistProgressContext.Provider value={progressValue}>
            <div ref={listRef} data-board-list="" className="divide-y divide-[color:var(--line)] overflow-hidden rounded-[20px] border border-[color:var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
              {renderNode(props.items ?? [])}
              {customItems.map((item) => (
                <CheckRowView key={item.id} id={item.id} label={renamed[item.id] ?? item.label} meta={item.meta} isCustom
                  checked={item.checked} readOnly={readOnly} onToggle={() => toggleCustom(item.id)} onRename={(next) => rename(item.id, next)} />
              ))}
            </div>
          </ChecklistProgressContext.Provider>
        </ChecklistContext.Provider>
      </section>
    );
  },
});
