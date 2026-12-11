import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useGetFieldValue, useSetFieldValue, useStateField } from "@openuidev/react-lang";
import { Check, Pencil } from "lucide-react";
import { z } from "zod";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import {
  ChecklistContext,
  parseChecklistStored,
  useChecklist,
  type ChecklistState,
  type CustomCheckItem,
} from "./checklistContext";
import { InlineRename } from "./InlineRename";

function CheckGlyph({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[6px] border transition-[background-color,border-color,color] duration-200 ${
        checked
          ? "border-transparent bg-[var(--accent)] text-[var(--accent-fg)]"
          : "border-[color:var(--line-strong)] text-transparent"
      }`}
    >
      <Check
        className={`h-3 w-3 transition-transform duration-200 ease-[cubic-bezier(0.22,0.61,0.36,1)] motion-reduce:transition-none ${
          checked ? "scale-100" : "scale-0"
        }`}
        strokeWidth={3}
      />
    </span>
  );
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
export const CheckItem = defineComponent({
  name: "CheckItem",
  description:
    'One checklist row bound to its own boolean $variable. Clicking anywhere on the row toggles it and writes back to $state. meta is quiet right-aligned text such as "due Fri". Use inside ChecklistBoard.',
  props: z.object({
    id: z.string(),
    label: z.string(),
    checked: reactive(z.boolean()),
    meta: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.id, props.checked);
    const ctx = useChecklist();
    const checked = field.value === true;
    const label = ctx?.renamed[props.id] ?? props.label;
    const [editing, setEditing] = useState(false);

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        className="group flex w-full items-center gap-2 px-3 py-1.5 transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]"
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
            onClick={() => field.setValue(!checked)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)]"
          >
            <CheckGlyph checked={checked} />
            <span
              className={`min-w-0 flex-1 text-[13px] leading-5 transition-colors duration-200 ${
                checked
                  ? "text-[var(--fg-muted)] line-through decoration-[color:var(--line-strong)]"
                  : "text-[var(--fg)]"
              }`}
            >
              {label}
            </span>
          </button>
        )}
        {props.meta ? (
          <span className="shrink-0 text-[12px] leading-4 tabular-nums text-[var(--fg-muted)] forma-mono">
            {props.meta}
          </span>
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
  const [editing, setEditing] = useState(false);
  return (
    <div className="group flex w-full items-center gap-2 px-3 py-1.5 transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]">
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
          onClick={onToggle}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)]"
        >
          <CheckGlyph checked={item.checked} />
          <span
            className={`min-w-0 flex-1 text-[13px] leading-5 transition-colors duration-200 ${
              item.checked
                ? "text-[var(--fg-muted)] line-through decoration-[color:var(--line-strong)]"
                : "text-[var(--fg)]"
            }`}
          >
            {item.label}
          </span>
        </button>
      )}
      <span className="shrink-0 text-[12px] leading-4 tabular-nums text-[var(--fg-muted)] forma-mono">
        {item.meta}
      </span>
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
    const [renamed, setRenamed] = useState<Record<string, string>>({});
    const [ready, setReady] = useState(false);
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState("");
    const storageKey = `checklist:${props.title}`;
    const hydratedKey = useRef("");
    const dirty = useRef(false);

    useEffect(() => {
      const stored = parseChecklistStored(getField(undefined, storageKey));
      setCustomItems(stored.customItems);
      setRenamed(stored.renamed);
      hydratedKey.current = storageKey;
      setReady(true);
    }, [getField, storageKey]);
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
    const submit = () => {
      addItem(draft);
      setDraft("");
    };

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        aria-label={props.title}
        className={`forma-reveal flex flex-col gap-1.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h3 className="text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
            {props.title}
          </h3>
          <button
            type="button"
            onClick={() => setAdding((prev) => !prev)}
            className="forma-press h-6 cursor-pointer rounded-full bg-[var(--surface-alt)] px-2.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)] hover:text-[var(--fg)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
          >
            + Add
          </button>
        </div>
        {adding ? (
          <div className="flex items-center gap-1.5 rounded-[10px] border border-[color:var(--line)] bg-[var(--surface)] px-2 py-1.5">
            <input
              value={draft}
              autoFocus
              placeholder="New task"
              aria-label="New task label"
              onChange={(event) => setDraft(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  submit();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setAdding(false);
                  setDraft("");
                }
              }}
              className="min-w-0 flex-1 bg-transparent px-1 text-[14px] leading-5 text-[var(--fg)] placeholder:text-[var(--fg-muted)] outline-none"
            />
            <button
              type="button"
              onClick={submit}
              disabled={draft.trim().length === 0}
              className="forma-press h-7 cursor-pointer rounded-[7px] bg-[var(--accent)] px-2.5 text-[13px] font-medium leading-none text-[var(--accent-fg)] disabled:cursor-default disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
            >
              Add task
            </button>
          </div>
        ) : null}
        <ChecklistContext.Provider value={value}>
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
        </ChecklistContext.Provider>
      </section>
    );
  },
});
