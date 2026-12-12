import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MAX_TASK_DAYS, schedulePlan } from "@/plan/planSchedule";
import { formatOverlaps, type PlanSchedule, type PlanTaskSpec, type TaskStatus } from "@/plan/planTypes";
import type { PlanRegistry, PlanTaskEntry } from "./planContext";

export interface PlanDraft {
  days: Record<string, number>;
  status: Record<string, TaskStatus>;
  selected?: string;
  order?: string[];
  committed?: boolean;
}

export interface PlanModel {
  readOnly: boolean;
  registry: PlanRegistry;
  entries: PlanTaskEntry[];
  schedule: PlanSchedule | null;
  issues: number;
  selected: string;
  order: string[];
  draft: PlanDraft | null;
  preview: (patch: DraftPatch) => void;
  commit: (patch?: DraftPatch) => void;
  cancel: () => void;
  setDays: (id: string, days: number) => void;
  setStatus: (id: string, status: TaskStatus) => void;
  select: (id: string) => void;
}

export type DraftPatch = Partial<Omit<PlanDraft, "committed">>;

function applyPatch(prev: PlanDraft | null, patch: DraftPatch, clampDays: (days: number) => number): PlanDraft {
  const base: PlanDraft = prev && !prev.committed ? prev : { days: {}, status: {} };
  const days = { ...base.days };
  for (const [id, value] of Object.entries(patch.days ?? {})) days[id] = clampDays(value);
  return { days, status: { ...base.status, ...patch.status }, selected: patch.selected ?? base.selected, order: patch.order ?? base.order };
}

function sameEntry(a: PlanTaskEntry, b: PlanTaskEntry): boolean {
  return (
    a.name === b.name &&
    a.days === b.days &&
    a.status === b.status &&
    a.icon === b.icon &&
    a.fixed === b.fixed &&
    a.after.join("|") === b.after.join("|") &&
    formatOverlaps(a.overlaps) === formatOverlaps(b.overlaps)
  );
}

/**
 * Registered tasks + an in-gesture draft. The draft recalculates every view immediately;
 * commit() writes the touched $state fields once so a whole gesture is a single history entry.
 */
export interface PlanBindings {
  readOnly: boolean;
  start: string;
  orderIds: readonly string[];
  selectedValue: string;
  writeSelected: (id: string) => void;
  laneOrder: readonly string[];
  writeLaneOrder: (ids: string[]) => void;
  maxDays: number;
}

const ignore = () => undefined;

export function usePlanModel({ readOnly, start, orderIds, selectedValue, writeSelected, laneOrder, writeLaneOrder, maxDays }: PlanBindings): PlanModel {
  const [entryMap, setEntryMap] = useState<ReadonlyMap<string, PlanTaskEntry>>(new Map());
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const draftRef = useRef<PlanDraft | null>(null);
  draftRef.current = draft;
  const lastValid = useRef<PlanSchedule | null>(null);

  const registry = useMemo<PlanRegistry>(() => ({
    register: (entry) => setEntryMap((prev) => {
      const current = prev.get(entry.id);
      if (current && sameEntry(current, entry)) return prev;
      const next = new Map(prev);
      next.set(entry.id, entry);
      return next;
    }),
    remove: (id) => setEntryMap((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    }),
  }), []);

  const orderKey = orderIds.join("|");
  const entries = useMemo(() => {
    const ids = orderKey ? orderKey.split("|") : [];
    const known = ids.map((id) => entryMap.get(id)).filter((entry): entry is PlanTaskEntry => entry !== undefined);
    const extra = [...entryMap.values()].filter((entry) => !ids.includes(entry.id));
    return [...known, ...extra];
  }, [entryMap, orderKey]);

  const specs = useMemo<PlanTaskSpec[]>(() => entries.map((entry) => ({
    id: entry.id, name: entry.name, after: entry.after, icon: entry.icon, fixed: entry.fixed,
    overlaps: entry.overlaps,
    days: draft?.days[entry.id] ?? entry.days,
    status: draft?.status[entry.id] ?? entry.status,
  })), [entries, draft]);

  const result = useMemo(() => (specs.length > 0 ? schedulePlan(start, specs) : null), [specs, start]);
  // Only drop the last valid plan for one that is valid again: unknown ids that are still streaming keep it.
  if (result?.ok) lastValid.current = result.schedule;
  const schedule = lastValid.current;

  // A committed draft stays on screen until the $state round trip has reached every task.
  useEffect(() => {
    if (!draft?.committed) return;
    const settled = entries.every((entry) => (draft.days[entry.id] ?? entry.days) === entry.days && (draft.status[entry.id] ?? entry.status) === entry.status) &&
      (draft.selected === undefined || draft.selected === selectedValue) &&
      (draft.order === undefined || draft.order.join(",") === laneOrder.join(","));
    if (settled) {
      setDraft(null);
      return;
    }
    const timer = window.setTimeout(() => setDraft(null), 600);
    return () => window.clearTimeout(timer);
  }, [draft, entries, selectedValue, laneOrder]);

  const clampDays = useCallback((days: number) => Math.max(1, Math.min(Math.max(maxDays, MAX_TASK_DAYS), Math.round(days))), [maxDays]);

  const preview = useCallback((patch: DraftPatch) => {
    const next = applyPatch(draftRef.current, patch, clampDays);
    draftRef.current = next;
    setDraft(next);
  }, [clampDays]);

  const commit = useCallback((patch?: DraftPatch) => {
    const current = patch ? applyPatch(draftRef.current, patch, clampDays) : draftRef.current;
    if (!current || current.committed) return;
    for (const entry of entries) {
      const days = current.days[entry.id];
      if (days !== undefined && days !== entry.days && !entry.fixed) entry.setDays(days);
      const status = current.status[entry.id];
      if (status !== undefined && status !== entry.status) entry.setStatus(status);
    }
    if (current.selected !== undefined && current.selected !== selectedValue) writeSelected(current.selected);
    if (current.order !== undefined && current.order.join(",") !== laneOrder.join(",")) writeLaneOrder(current.order);
    const settled = { ...current, committed: true };
    draftRef.current = settled;
    setDraft(settled);
  }, [entries, selectedValue, writeSelected, laneOrder, writeLaneOrder, clampDays]);

  const cancel = useCallback(() => {
    draftRef.current = null;
    setDraft(null);
  }, []);
  const byId = useCallback((id: string) => entries.find((entry) => entry.id === id), [entries]);
  const setDays = useCallback((id: string, days: number) => {
    const entry = byId(id);
    if (!entry || entry.fixed) return;
    const next = clampDays(days);
    if (next !== entry.days) entry.setDays(next);
    if (id !== selectedValue) writeSelected(id);
  }, [byId, clampDays, selectedValue, writeSelected]);
  const setStatus = useCallback((id: string, status: TaskStatus) => {
    const entry = byId(id);
    if (entry && entry.status !== status) entry.setStatus(status);
  }, [byId]);
  const select = useCallback((id: string) => {
    if (id !== selectedValue) writeSelected(id);
  }, [selectedValue, writeSelected]);

  const selected = draft?.selected ?? selectedValue;
  const order = useMemo(() => {
    const wanted = draft?.order ?? laneOrder;
    const known = wanted.filter((id) => entries.some((entry) => entry.id === id));
    return [...known, ...entries.map((entry) => entry.id).filter((id) => !known.includes(id))];
  }, [draft?.order, laneOrder, entries]);
  return {
    readOnly, registry, entries, schedule, issues: result && !result.ok ? result.issues.length : 0, selected, order, draft,
    cancel, select,
    ...(readOnly ? { preview: ignore, commit: ignore, setDays: ignore, setStatus: ignore }
      : { preview, commit, setDays, setStatus }),
  };
}
