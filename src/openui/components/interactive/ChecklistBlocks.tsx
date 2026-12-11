import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useGetFieldValue, useSetFieldValue, useStateField } from "@openuidev/react-lang";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { Pencil } from "lucide-react";
import { z } from "zod";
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

type ChecklistProgressRegistration = { registerChecked: (id: string, checked: boolean) => void; removeChecked: (id: string) => void };

/** Built-in CheckItem states feed the board header progress (same-file registry). */
const ChecklistProgressContext = createContext<ChecklistProgressRegistration | null>(null);

/** Rolls only when the count changes after first mount — never on plain re-renders. */
function RollingCount({ value }: { value: number }) {
  const prevRef = useRef<number | null>(null);
  const roll = prevRef.current !== null && prevRef.current !== value;
  prevRef.current = value;
  return <span className="forma-mask-clip"><span key={value} className={roll ? "forma-mask-roll" : undefined}>{value}</span></span>;
}
function RenameButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="shrink-0 cursor-pointer rounded-full p-1 text-[var(--fg-muted)] opacity-0 transition-opacity duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:opacity-100 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)] group-hover:opacity-100"
    >
      <Pencil className="h-3 w-3" strokeWidth={2} />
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
    const [editing, setEditing] = useState(false);
    const progress = useContext(ChecklistProgressContext);
    const registerChecked = progress?.registerChecked;
    const removeChecked = progress?.removeChecked;
    useLayoutEffect(() => () => removeChecked?.(props.id), [props.id, removeChecked]);
    useLayoutEffect(() => {
      registerChecked?.(props.id, checked);
    }, [registerChecked, props.id, checked]);

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        className="forma-wave-row forma-row-hover group flex w-full items-center gap-2 px-3.5 py-2.5 transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]"
      >
        {editing ? (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <CheckGlyph checked={checked} />
            <InlineRename
              initial={label}
              ariaLabel={`Rename ${label}`}
              onCommit={(next) => {
                ctx?.rename(props.id, next);
                setEditing(false);
              }}
              onCancel={() => setEditing(false)}
            />
          </div>
        ) : (
          <button
            type="button"
            role="checkbox"
            aria-checked={checked}
            onPointerDown={wave.onPointerDown}
            onClick={(event) => { wave.trigger(event, !checked ? "positive" : "signal"); field.setValue(!checked); }}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)]"
          >
            <CheckGlyph checked={checked} />
            <span className={`min-w-0 flex-1 text-[13px] leading-5 transition-colors duration-200 ${checked ? "text-[var(--fg-muted)]" : "text-[var(--fg)]"}`}>
              <span data-done={checked ? "true" : "false"} className="forma-strike-text w-fit max-w-full">{label}</span>
            </span>
          </button>
        )}
        {shortMeta(props.meta) ? (
          <span title={shortMeta(props.meta) ?? undefined} className="max-w-[45%] shrink-0 truncate text-right text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">{shortMeta(props.meta)}</span>
        ) : null}
        <RenameButton label={`Rename ${label}`} onClick={() => setEditing(true)} />
      </div>
    );
  },
});

function CustomCheckRow({
  item,
  onToggle,
  onRename,
}: {
  item: CustomCheckItem;
  onToggle: () => void;
  onRename: (label: string) => void;
}) {
  const wave = useOpticalWave("positive");
  const [editing, setEditing] = useState(false);
  return (
    <div className="forma-wave-row forma-row-hover group flex w-full items-center gap-2 px-3.5 py-2.5 transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]">
      {editing ? (
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <CheckGlyph checked={item.checked} />
          <InlineRename
            initial={item.label}
            ariaLabel={`Rename ${item.label}`}
            onCommit={(next) => {
              onRename(next);
              setEditing(false);
            }}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : (
        <button
          type="button"
          role="checkbox"
          aria-checked={item.checked}
          onPointerDown={wave.onPointerDown}
          onClick={(event) => { wave.trigger(event, !item.checked ? "positive" : "signal"); onToggle(); }}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)]"
        >
          <CheckGlyph checked={item.checked} />
          <span className={`min-w-0 flex-1 text-[13px] leading-5 transition-colors duration-200 ${item.checked ? "text-[var(--fg-muted)]" : "text-[var(--fg)]"}`}>
            <span data-done={item.checked ? "true" : "false"} className="forma-strike-text w-fit max-w-full">{item.label}</span>
          </span>
        </button>
      )}
      {shortMeta(item.meta) ? <span title={shortMeta(item.meta) ?? undefined} className="max-w-[45%] shrink-0 truncate text-right text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">{shortMeta(item.meta)}</span> : null}
      <RenameButton label={`Rename ${item.label}`} onClick={() => setEditing(true)} />
    </div>
  );
}

export const ChecklistBoard = defineComponent({
  name: "ChecklistBoard",
  description:
    "A single-contour checklist panel of CheckItem rows separated by hairlines. Use for action plans and onboarding; each item toggles independently and stays live through $state.",
  props: z.object({ title: z.string(), items: z.array(CheckItem.ref) }),
  component: ({ props, renderNode, bindSource }) => {
    const getField = useGetFieldValue();
    const setFieldValue = useSetFieldValue();
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [customItems, setCustomItems] = useState<CustomCheckItem[]>([]);
    const [checkedById, setCheckedById] = useState<Record<string, boolean>>({});
    const [renamed, setRenamed] = useState<Record<string, string>>({});
    const [ready, setReady] = useState(false);
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState("");
    const storageKey = `checklist:${props.title}`;
    const hydratedKey = useRef("");
    const dirty = useRef(false);

    // Render-time read: <Renderer> fills initialState in a parent effect
    // (child effects run first) and getField never changes identity.
    const storedRaw = getField(undefined, storageKey);
    useEffect(() => {
      if (hydratedKey.current !== storageKey) {
        dirty.current = false;
        hydratedKey.current = storageKey;
      }
      if (dirty.current) return;
      const stored = parseChecklistStored(storedRaw);
      setCustomItems(stored.customItems);
      setRenamed(stored.renamed);
      setReady(true);
    }, [storedRaw, storageKey]);
    useEffect(() => {
      if (!ready || !dirty.current || hydratedKey.current !== storageKey) return;
      setFieldValue(undefined, "ChecklistBoard", storageKey, { customItems, renamed }, true);
    }, [customItems, renamed, ready, setFieldValue, storageKey]);

    const addItem = useCallback((label: string) => {
      const clean = label.trim();
      if (!clean) return;
      dirty.current = true;
      setCustomItems((prev) => [
        ...prev,
        {
          id: `custom-${Date.now().toString(36)}-${prev.length}`,
          label: clean,
          meta: "you",
          checked: false,
        },
      ]);
    }, []);
    const toggleCustom = useCallback((id: string) => {
      dirty.current = true;
      setCustomItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, checked: !item.checked } : item)),
      );
    }, []);
    const rename = useCallback((id: string, label: string) => {
      const clean = label.trim();
      if (!clean) return;
      dirty.current = true;
      setCustomItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, label: clean } : item)),
      );
      setRenamed((prev) => ({ ...prev, [id]: clean }));
    }, []);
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
    const progressRatio = totalCount > 0 ? doneCount / totalCount : 0;
    const submit = () => { addItem(draft); setDraft(""); };

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        aria-label={props.title}
        className={`forma-reveal flex flex-col gap-1.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex flex-col">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="min-w-0 truncate text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
                {props.title}
              </h3>
              <span className="shrink-0 rounded-full bg-[var(--surface-alt)] px-2.5 py-1 text-[12px] font-medium leading-4 tabular-nums text-[var(--fg-muted)]">
                <RollingCount value={doneCount} /> / {totalCount} done
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAdding((prev) => !prev)}
              className="forma-press h-6 cursor-pointer rounded-full bg-[var(--surface-alt)] px-2.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)] hover:text-[var(--fg)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
            >
              + Add
            </button>
          </div>
          <div className={adding ? "mt-1.5" : ""}>
            <ChecklistAddForm
              open={adding}
              draft={draft}
              onDraftChange={setDraft}
              onSubmit={submit}
              onClose={() => { setAdding(false); setDraft(""); }}
            />
          </div>
        </div>
        <div aria-hidden="true" className="mx-3 mt-2 mb-3 h-[2px] overflow-hidden rounded-full bg-[var(--line)]">
          <span className="block h-full rounded-full origin-left bg-[var(--positive)] transition-transform duration-[280ms] ease-[cubic-bezier(0.45,0,0.15,1)] motion-reduce:transition-none" style={{ transform: `scaleX(${progressRatio})` }}><span key={doneCount} className="forma-progress-sheen block h-full w-full" /></span>
        </div>
        <ChecklistContext.Provider value={value}>
          <ChecklistProgressContext.Provider value={progressValue}>
          <div className="overflow-hidden rounded-[16px] border border-[color:var(--line)] bg-[var(--surface)]">
            <div className="divide-y divide-[color:var(--line)]">
              {renderNode(props.items ?? [])}
              {customItems.map((item) => (
                <CustomCheckRow
                  key={item.id}
                  item={item}
                  onToggle={() => toggleCustom(item.id)}
                  onRename={(label) => rename(item.id, label)}
                />
              ))}
            </div>
          </div>
          </ChecklistProgressContext.Provider>
        </ChecklistContext.Provider>
      </section>
    );
  },
});
