import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { Plus, X } from "lucide-react";
import { z } from "zod";
import { CompletionCount } from "./CompletionCount";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import {
  ChecklistContext,
  parseChecklistStored,
  useChecklist,
  type ChecklistState,
  type CustomCheckItem,
} from "./checklistContext";
import { ChecklistAddForm } from "./ChecklistAddForm";
import { CheckGlyph } from "./CheckGlyph";
import { InlineRename } from "./InlineRename";
import { useFormaHost } from "../../hostContext";
import { useImmediateInstrumentField } from "./useImmediateInstrumentField";

type ChecklistProgressRegistration = { registerChecked: (id: string, checked: boolean) => void; removeChecked: (id: string) => void };

/** Built-in CheckItem states feed the board header progress (same-file registry). */
const ChecklistProgressContext = createContext<ChecklistProgressRegistration | null>(null);

function useChecklistLanguage() {
  return useFormaHost()?.lang ?? (typeof document !== "undefined" && /^fr(?:-|$)/i.test(document.documentElement.lang) ? "fr" : "en");
}
const labelForRename = (lang: "fr" | "en", label: string) => lang === "fr" ? "Renommer " + label : "Rename " + label;

function RenameButton({ label, text, onClick }: { label: string; text: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick}
      className="check-rename forma-focus-glow min-h-11 min-w-11 shrink-0 cursor-pointer whitespace-nowrap px-2.5 text-[12px] font-medium text-[var(--fg-muted)] hover:text-[var(--fg)]">
      {text}
    </button>
  );
}
function shortMeta(meta: string | undefined): string | null { const clean = meta?.trim() ?? ""; return clean && clean.length <= 40 ? clean : null; }
export const CheckItem = defineComponent({
  name: "CheckItem",
  description:
    'One checklist row bound to its own boolean $variable. Clicking anywhere on the row toggles it and writes back to $state. meta is quiet right-aligned short text such as "due Fri" (longer meta is omitted to keep rows compact). Use inside ChecklistBoard.',
  props: z.object({
    id: z.string(),
    label: z.string(),
    checked: reactive(z.boolean()),
    meta: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.id, props.checked);
    const ctx = useChecklist();
    const wave = useOpticalWave("positive");
    const checked = field.value === true;
    const label = ctx?.renamed[props.id] ?? props.label;
    const lang = useChecklistLanguage();
    const renameLabel = labelForRename(lang, label);
    const [editing, setEditing] = useState(false);
    const progress = useContext(ChecklistProgressContext);
    const registerChecked = progress?.registerChecked;
    const removeChecked = progress?.removeChecked;
    useLayoutEffect(() => () => removeChecked?.(props.id), [props.id, removeChecked]);
    useLayoutEffect(() => {
      registerChecked?.(props.id, checked);
    }, [registerChecked, props.id, checked]);

    return (
      <div data-check-id={props.id} {...(bindSource ? bindSource() : {})}
        className="forma-wave-row forma-row-hover group flex w-full items-center gap-2 px-3.5 py-2 transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]">
        {editing ? (
          <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5">
            <CheckGlyph checked={checked} />
            <InlineRename initial={label} ariaLabel={renameLabel}
              onCommit={(next) => { ctx?.rename(props.id, next); setEditing(false); }} onCancel={() => setEditing(false)} />
          </div>
        ) : (
          <button type="button" role="checkbox" aria-checked={checked} onPointerDown={wave.onPointerDown}
            onClick={(event) => { wave.trigger(event, !checked ? "positive" : "signal"); field.setValue(!checked); }}
            className="forma-focus-glow flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left">
            <CheckGlyph checked={checked} />
            <span className={`min-w-0 flex-1 text-[13px] leading-5 transition-colors duration-200 ${checked ? "text-[var(--fg-muted)]" : "text-[var(--fg)]"}`}>
              <span data-done={checked ? "true" : "false"} className="forma-strike-text w-fit max-w-full">{label}</span>
            </span>
          </button>
        )}
        {shortMeta(props.meta) ? <span title={shortMeta(props.meta) ?? undefined} className="max-w-[45%] shrink-0 truncate text-right text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">{shortMeta(props.meta)}</span> : null}
        <RenameButton label={renameLabel} text={lang === "fr" ? "Renommer" : "Edit"} onClick={() => setEditing(true)} />
      </div>
    );
  },
});

function CustomCheckRow({
  item,
  onToggle,
  onRename,
  lang,
}: {
  item: CustomCheckItem;
  lang: "fr" | "en";
  onToggle: () => void;
  onRename: (label: string) => void;
}) {
  const wave = useOpticalWave("positive");
  const [editing, setEditing] = useState(false);
  const renameLabel = labelForRename(lang, item.label);
  const meta = item.meta === "you" ? null : shortMeta(item.meta);
  return (
    <div data-check-id={item.id} className="forma-wave-row forma-row-hover group flex w-full items-center gap-2 px-3.5 py-2 transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]">
      {editing ? (
        <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5">
          <CheckGlyph checked={item.checked} />
          <InlineRename initial={item.label} ariaLabel={renameLabel}
            onCommit={(next) => { onRename(next); setEditing(false); }} onCancel={() => setEditing(false)} />
        </div>
      ) : (
        <button type="button" role="checkbox" aria-checked={item.checked} onPointerDown={wave.onPointerDown}
          onClick={(event) => { wave.trigger(event, !item.checked ? "positive" : "signal"); onToggle(); }}
          className="forma-focus-glow flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left">
          <CheckGlyph checked={item.checked} />
          <span className={`min-w-0 flex-1 text-[13px] leading-5 transition-colors duration-200 ${item.checked ? "text-[var(--fg-muted)]" : "text-[var(--fg)]"}`}>
            <span data-done={item.checked ? "true" : "false"} className="forma-strike-text w-fit max-w-full">{item.label}</span>
          </span>
        </button>
      )}
      {meta ? <span title={meta} className="max-w-[45%] shrink-0 truncate text-right text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">{meta}</span> : null}
      <RenameButton label={renameLabel} text={lang === "fr" ? "Renommer" : "Edit"} onClick={() => setEditing(true)} />
    </div>
  );
}

export const ChecklistBoard = defineComponent({
  name: "ChecklistBoard",
  description:
    "A single-contour checklist panel of CheckItem rows separated by hairlines. Use for action plans and onboarding; each item toggles independently and stays live through $state.",
  props: z.object({ title: z.string(), items: z.array(CheckItem.ref) }),
  component: ({ props, renderNode, bindSource }) => {
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [checkedById, setCheckedById] = useState<Record<string, boolean>>({});
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState("");
    const lang = useChecklistLanguage();
    const { value: { customItems, renamed }, edit } =
      useImmediateInstrumentField("ChecklistBoard", `checklist:${props.title}`, bind["data-openui-source"], parseChecklistStored);

    const addItem = useCallback((label: string) => {
      const clean = label.trim();
      if (!clean) return;
      edit((stored) => ({ ...stored, customItems: [
        ...stored.customItems,
        { id: `custom-${Date.now().toString(36)}-${stored.customItems.length}`, label: clean, meta: "you", checked: false },
      ] }));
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
    const value = useMemo<ChecklistState>(
      () => ({ customItems, renamed, addItem, toggleCustom, rename }),
      [customItems, renamed, addItem, toggleCustom, rename],
    );
    const registerChecked = useCallback((id: string, checked: boolean) => setCheckedById((prev) => (prev[id] === checked ? prev : { ...prev, [id]: checked })), []);
    const removeChecked = useCallback((id: string) => setCheckedById((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev }; delete next[id]; return next;
    }), []);
    const progressValue = useMemo(() => ({ registerChecked, removeChecked }), [registerChecked, removeChecked]);
    const doneCount =
      Object.values(checkedById).filter(Boolean).length +
      customItems.filter((item) => item.checked).length;
    const totalCount = Object.keys(checkedById).length + customItems.length;
    const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
    const complete = totalCount > 0 && doneCount === totalCount;
    const submit = () => { addItem(draft); setDraft(""); };
    const listRef = useRef<HTMLDivElement>(null);
    const prevTops = useRef(new Map<string, number>());
    const flipAnims = useRef(new Map<string, Animation>());
    useEffect(() => () => { flipAnims.current.forEach((a) => a.cancel()); flipAnims.current.clear(); }, []);
    useLayoutEffect(() => {
      const list = listRef.current;
      if (!list) return;
      const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
      const nextTops = new Map<string, number>();
      const moves: Array<{ id: string; row: HTMLElement; dy: number }> = [];
      for (const row of list.querySelectorAll<HTMLElement>("[data-check-id]")) {
        const id = row.dataset.checkId;
        if (!id) continue;
        const top = row.offsetTop;
        nextTops.set(id, top);
        if (reduce) continue;
        const oldTop = prevTops.current.get(id);
        if (oldTop === undefined) continue;
        const dy = oldTop - top;
        if (Math.abs(dy) >= 2) moves.push({ id, row, dy });
      }
      prevTops.current = nextTops;
      for (const { id, row, dy } of moves) {
        if (typeof row.animate !== "function") continue;
        flipAnims.current.get(id)?.cancel();
        try {
          const anim = row.animate([{ transform: `translate3d(0, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }], { duration: 260, easing: "cubic-bezier(0.45, 0, 0.15, 1)" });
          flipAnims.current.set(id, anim);
        } catch { /* Ignore in JSDOM. */ }
      }
    });

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        aria-label={props.title} data-checklist=""
        className={`forma-reveal flex flex-col gap-2.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex flex-col gap-2">
          <div className="fs-check-header">
            <h3>{props.title}</h3>
            <div className="flex flex-wrap items-center gap-2 [grid-area:2/1]">
              <CompletionCount done={doneCount} total={totalCount} lang={lang} />
              <span data-progress-pill="" className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-[color:var(--line)] px-2.5 py-0.5 text-[12px] font-medium leading-4 tabular-nums transition-colors duration-200 motion-reduce:transition-none ${complete ? "bg-[var(--positive-soft)] text-[var(--positive)]" : "bg-[var(--surface-alt)] text-[var(--fg-muted)]"}`}>
                <span className={complete ? "font-semibold" : "text-[var(--fg)]"}>{doneCount}/{totalCount}</span><span>· {pct}%</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAdding((prev) => !prev)}
              aria-expanded={adding}
              aria-label={adding ? lang==="fr"?"Fermer":"Close" : lang==="fr"?"+ Ajouter":"+ Add"}
              className="forma-press forma-focus-glow check-add min-h-11"
            >
              {adding ? <X aria-hidden="true" size={16}/> : <Plus aria-hidden="true" size={16}/>}
              {adding ? lang==="fr"?"Fermer":"Close" : lang==="fr"?"Ajouter":"Add"}
            </button>
          </div>
          <div aria-hidden="true" className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--surface-alt)]">
            <div className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-morph)] motion-reduce:transition-none" style={{ width: `${pct}%`, background: complete ? "var(--positive)" : "linear-gradient(90deg, var(--signal), var(--cyan))", boxShadow: pct > 0 ? `0 0 8px color-mix(in srgb, ${complete ? "var(--positive)" : "var(--signal)"} 45%, transparent)` : "none" }} />
          </div>
          <div className={adding ? "mt-0.5" : ""}>
            <ChecklistAddForm
              lang={lang}
              open={adding}
              draft={draft}
              onDraftChange={setDraft}
              onSubmit={submit}
              onClose={() => { setAdding(false); setDraft(""); }}
            />
          </div>
        </div>
        <ChecklistContext.Provider value={value}>
          <ChecklistProgressContext.Provider value={progressValue}>
          <div data-board-list="" className="overflow-hidden rounded-[20px] border border-[color:var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
            <div ref={listRef} className="divide-y divide-[color:var(--line)]">
              {renderNode(props.items ?? [])}
              {customItems.map((item) => (
                <CustomCheckRow key={item.id} item={item} lang={lang}
                  onToggle={() => toggleCustom(item.id)} onRename={(label) => rename(item.id, label)} />
              ))}
            </div>
          </div>
          </ChecklistProgressContext.Provider>
        </ChecklistContext.Provider>
      </section>
    );
  },
});
