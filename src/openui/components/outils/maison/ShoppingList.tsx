/* 11 · Liste de courses — bloc aimanté réglé, tri par rayon, synchro menu, coller multi-lignes. */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useRovingHighlight } from "@/hooks/useRovingHighlight";
import { useFormaHost } from "@/openui/hostContext";
import { z } from "zod";
import "@/styles/outils-maison.css";
import "@/styles/outils-bill-edit.css";
import {
  EASE, OutilFrame, anim, appendSharedShoppingItems, clamp, emitOutilToast, flip,
  getSharedShoppingItems, pop, prefersReduced, setSharedShoppingItems, shake,
  useOutilSelection, useSharedShoppingItems,
} from "../cadre";
import { writeClipboardSafe } from "../cadre/outilFrameHelpers";
import { useCopyFeedback } from "./maisonCopyMorph";
import {
  CAT_ORDER, buildInitialShopping, catOf, mergeSharedIntoShopping, normText,
  parseShoppingItem, parseShoppingPaste, type ShoppingState,
} from "./maisonShoppingLogic";
import { ShoppingListFooter, ShoppingListHeader, ShoppingListRows } from "./ShoppingListRows";
import { useMaisonState } from "./maisonState";

const propsSchema = z.object({
  title: z.string().default("Courses"),
  items: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

export const ShoppingList = defineComponent({
  name: "ShoppingList",
  description:
    'Interactive fridge shopping list that auto-sorts items by aisle and receives ingredients from WeeklyMenu. Pass title, optional items array (e.g. ["3 avocats", "Lait"]), reactive $state initialized to "", and lang ("fr" | "en").',
  props: propsSchema,
  component: ({ props }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const lang = props.lang ?? host?.lang ?? "fr";
    const fr = lang === "fr";
    const defaultTitle = fr ? "Courses" : "Groceries";
    const title = props.title?.trim() || defaultTitle;
    const showTitle = title.toLowerCase() !== defaultTitle.toLowerCase();
    const rawItems = Array.isArray(props.items) ? props.items.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
    const rawKey = rawItems.join("|");
    const buildFromProps = useCallback(() => {
      const base = buildInitialShopping(rawItems, lang);
      const merged = mergeSharedIntoShopping(base, getSharedShoppingItems());
      return merged ? merged.next : base;
    }, [rawKey, lang]);

    const [state, commit] = useMaisonState<ShoppingState>({
      toolId: "courses", field, seedKey: `${title}::${rawKey}`, hasExplicitSeed: rawItems.length > 0, buildFromProps,
    });

    const [input, setInput] = useState("");
    const [frozenSort, setFrozenSort] = useState<Readonly<Record<string, boolean>>>({});
    const [removingIds, setRemovingIds] = useState<readonly string[]>([]);
    const sharedItems = useSharedShoppingItems();
    const { copied, triggerCopy } = useCopyFeedback(1200);
    const bodyRoving = useRovingHighlight(".cl-it");

    const paperRef = useRef<HTMLDivElement | null>(null);
    const magnetRef = useRef<HTMLSpanElement | null>(null);
    const bodyRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const sortTimersRef = useRef<Map<string, number>>(new Map());
    const removeTimersRef = useRef<number[]>([]);
    const removingRef = useRef<Set<string>>(new Set());
    const stateRef = useRef(state);
    stateRef.current = state;
    const sharedRef = useRef(sharedItems);
    sharedRef.current = sharedItems;

    const getFlipEls = useCallback(() => Array.from(bodyRef.current?.querySelectorAll<HTMLElement>("[data-flip-id]") ?? []), []);

    useEffect(() => {
      const applyShared = () => {
        const merged = mergeSharedIntoShopping(stateRef.current, sharedItems);
        if (!merged) return;
        flip(getFlipEls, () => flushSync(() => commit(merged.next)));
      };
      if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") { applyShared(); return; }
      const raf = window.requestAnimationFrame(applyShared);
      return () => window.cancelAnimationFrame(raf);
    }, [sharedItems, commit, getFlipEls]);

    useEffect(() => () => {
      sortTimersRef.current.forEach((t) => window.clearTimeout(t));
      sortTimersRef.current.clear();
      removeTimersRef.current.forEach((t) => window.clearTimeout(t));
      removeTimersRef.current = [];
    }, []);

    const grouped = useMemo(
      () => CAT_ORDER.map((cat) => ({
        cat,
        rows: state.items.filter((i) => i.cat === cat).slice().sort((a, b) => Number(frozenSort[a.id] ?? a.done) - Number(frozenSort[b.id] ?? b.done)),
      })).filter((g) => g.rows.length > 0),
      [state.items, frozenSort],
    );

    const orderedIds = useMemo(() => grouped.flatMap((g) => g.rows.map((r) => r.id)), [grouped]);
    const selection = useOutilSelection(orderedIds);
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest(".cl-it, .outil-ctx-menu")) return;
        clearSelection();
      };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    const leftCount = state.items.filter((i) => !i.done).length;
    const doneCount = state.items.length - leftCount;
    const countLabel = leftCount ? (fr ? `${leftCount} à prendre` : `${leftCount} left`) : fr ? "Tout est pris" : "All picked";

    const addParsedItems = useCallback((parsed: readonly { q: number; name: string }[], src = "") => {
      if (parsed.length === 0) return 0;
      const cur = stateRef.current;
      let seq = cur.seq;
      const nextItems = cur.items.map((it) => ({ ...it }));
      const absorbed = new Set(cur.absorbedIds);
      const freshIds: string[] = [];
      const toShare: Array<{ id: string; label: string; qty?: string; category: string; source?: string }> = [];

      for (const entry of parsed) {
        const hitIdx = nextItems.findIndex((i) => !i.done && normText(i.name) === normText(entry.name));
        if (hitIdx >= 0) {
          const hit = nextItems[hitIdx]!;
          nextItems[hitIdx] = { ...hit, q: clamp(hit.q + entry.q, 1, 99) };
        } else {
          seq += 1;
          const id = `c-${seq}`;
          const sharedId = `shop-${Date.now().toString(36)}-${seq}`;
          const cat = catOf(entry.name);
          absorbed.add(sharedId);
          nextItems.push({ id, name: entry.name, q: entry.q, cat, done: false, src, sharedId });
          freshIds.push(id);
          toShare.push({ id: sharedId, label: entry.name, qty: entry.q > 1 ? String(entry.q) : undefined, category: cat, ...(src ? { source: src } : {}) });
        }
      }
      flip(getFlipEls, () => flushSync(() => commit({ items: nextItems, absorbedIds: Array.from(absorbed), seq })));
      if (toShare.length > 0) appendSharedShoppingItems(toShare);
      if (freshIds.length > 0) {
        window.requestAnimationFrame(() => {
          bodyRef.current?.querySelector<HTMLElement>(`[data-item-id="${freshIds[0]}"]`)?.scrollIntoView({
            block: "nearest", behavior: prefersReduced() ? "auto" : "smooth",
          });
        });
      }
      return freshIds.length;
    }, [commit, getFlipEls]);

    const submitAdd = () => { if (!input.trim()) { shake(inputRef.current); return; } addParsedItems([parseShoppingItem(input)]); setInput(""); };
    const onSubmitAdd = (e: FormEvent) => { e.preventDefault(); submitAdd(); };

    const toggleItem = (id: string) => {
      const target = state.items.find((i) => i.id === id);
      if (!target) return;
      setFrozenSort((prev) => ({ ...prev, [id]: prev[id] ?? target.done }));
      commit({ ...state, items: state.items.map((it) => (it.id === id ? { ...it, done: !it.done } : it)) });
      if (target.sharedId) {
        setSharedShoppingItems(sharedItems.map((s) => (s.id === target.sharedId ? { ...s, checked: !target.done } : s)));
      }
      const prevTimer = sortTimersRef.current.get(id);
      if (prevTimer) window.clearTimeout(prevTimer);
      sortTimersRef.current.set(id, window.setTimeout(() => {
        flip(getFlipEls, () => flushSync(() => setFrozenSort((prev) => { const n = { ...prev }; delete n[id]; return n; })));
      }, 650));
    };

    const stepQty = (id: string, delta: number, e: MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      const qtyEl = e.currentTarget.closest(".cl-qty")?.querySelector<HTMLElement>("b") ?? null;
      commit({ ...state, items: state.items.map((it) => (it.id === id ? { ...it, q: clamp(it.q + delta, 1, 99) } : it)) });
      pop(qtyEl, 0.8);
    };

    const animateRemove = (ids: string[], onDone: (latest: ShoppingState) => void) => {
      const fresh = ids.filter((id) => !removingRef.current.has(id));
      if (fresh.length === 0) return;
      bodyRoving.clear();
      if (prefersReduced()) { flip(getFlipEls, () => flushSync(() => onDone(stateRef.current))); return; }
      fresh.forEach((id) => removingRef.current.add(id));
      setRemovingIds(Array.from(removingRef.current));
      const timer = window.setTimeout(() => {
        removeTimersRef.current = removeTimersRef.current.filter((t) => t !== timer);
        fresh.forEach((id) => removingRef.current.delete(id));
        setRemovingIds(Array.from(removingRef.current));
        flip(getFlipEls, () => flushSync(() => onDone(stateRef.current)));
      }, 160);
      removeTimersRef.current.push(timer);
    };

    const removeItem = (id: string, e: MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      const target = stateRef.current.items.find((i) => i.id === id);
      if (!target) return;
      animateRemove([id], (latest) => {
        commit({ ...latest, items: latest.items.filter((i) => i.id !== id) });
        if (target.sharedId && sharedRef.current.length > 0) setSharedShoppingItems(sharedRef.current.filter((s) => s.id !== target.sharedId));
      });
    };
    const clearDone = () => {
      const doneItems = stateRef.current.items.filter((i) => i.done);
      if (doneItems.length === 0) return;
      const doneSet = new Set(doneItems.map((i) => i.id));
      const removedShared = new Set(doneItems.filter((i) => i.sharedId).map((i) => i.sharedId!));
      const removedNames = new Set(doneItems.map((i) => normText(i.name)));
      animateRemove(Array.from(doneSet), (latest) => {
        setFrozenSort({});
        commit({ ...latest, items: latest.items.filter((i) => !doneSet.has(i.id)) });
        if (sharedRef.current.length > 0) setSharedShoppingItems(sharedRef.current.filter((s) => !removedShared.has(s.id) && !removedNames.has(normText(s.label))));
      });
    };

    const selectedText = useMemo(
      () => state.items.filter((i) => selection.isSelected(i.id)).map((i) => (i.q > 1 ? `${i.q} ${i.name}` : i.name)).join("\n"),
      [state.items, selection],
    );

    const onSignature = useCallback(() => {
      anim(magnetRef.current, [{ transform: "translate(-50%,-6px) scale(1,1)" }, { transform: "translate(-50%,0) scale(1.06,.88)", offset: 0.55 }, { transform: "translate(-50%,0) scale(1,1)" }], { duration: 280, easing: EASE.snap });
      anim(paperRef.current, [{ transform: "translateY(0)" }, { transform: "translateY(1.5px)", offset: 0.5 }, { transform: "none" }], { duration: 260, delay: 140, easing: EASE.tactile });
    }, []);

    return (
      <OutilFrame
        toolId="courses" title={title} ink="terra" collapsedLabel={countLabel} selectedText={selectedText}
        canPaste={(txt) => parseShoppingPaste(txt).length > 0}
        onPasteText={(txt) => {
          const list = parseShoppingPaste(txt);
          const n = addParsedItems(list);
          emitOutilToast(fr ? `${n || list.length} article${list.length > 1 ? "s" : ""} ajouté${list.length > 1 ? "s" : ""}.` : `Added ${list.length} item(s).`);
        }}
        onSignature={onSignature}
      >
        <div className="obj cl" data-sk-nocontour>
          <span ref={magnetRef} className="cl-magnet" data-sk aria-hidden="true" />
          <div ref={paperRef} className="cl-paper paper" data-sk>
            <ShoppingListHeader showTitle={showTitle} title={title} leftCount={leftCount} countLabel={countLabel} fr={fr} />
            <form className="cl-add" onSubmit={onSubmitAdd}>
              <input
                ref={inputRef} className="cl-in" value={input} maxLength={32}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") { e.preventDefault(); setInput(""); e.currentTarget.blur(); }
                  else if (e.key === "Enter") { e.preventDefault(); submitAdd(); }
                }}
                placeholder={fr ? "Ajouter… « 3 avocats »" : "Add… “3 avocados”"} aria-label={fr ? "Ajouter un article" : "Add an item"}
              />
            </form>
            <ShoppingListRows
              bodyRef={bodyRef} roving={bodyRoving} grouped={grouped} lang={lang} removingIds={removingIds}
              isSelected={selection.isSelected} toggleSelect={selection.toggleSelect}
              toggleItem={toggleItem} stepQty={stepQty} removeItem={removeItem}
            />
            <ShoppingListFooter
              doneCount={doneCount} fr={fr} copied={copied} onClearDone={clearDone}
              onCopy={() => {
                void writeClipboardSafe(state.items.map((i) => `${i.done ? "[x]" : "[ ]"} ${i.q > 1 ? `${i.q} ` : ""}${i.name}`).join("\n"));
                triggerCopy(); emitOutilToast(fr ? "Liste copiée" : "List copied");
              }}
            />
          </div>
        </div>
      </OutilFrame>
    );
  },
});
