import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocalDate } from "@/day/useLocalDate";
import { todayDigest, type OpenLoop, type TodayDigest, type TodayInput, type TodayMoney } from "@/engine/todayDigest";
import {
  readSnapshots, recordToday, snapshotValues, type TodaySnapshot,
} from "@/engine/todaySnapshot";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import type { HomeAction } from "./sessionHomeDay";

/** The structural slice of `useFormaSession` the morning briefing needs. */
export interface TodaySession {
  workspaces: readonly SavedWorkspace[];
  currentWorkspace: (id: string) => SavedWorkspace | undefined;
  homeActions: {
    commit: (workspace: SavedWorkspace, action: HomeAction) => boolean;
    undo: (workspace: SavedWorkspace) => boolean;
  };
}

export type TodayBill = NonNullable<TodayInput["bills"]>[number];

export interface TodayOptions {
  money?: TodayMoney | null;
  bills?: readonly TodayBill[];
  pinnedId?: string;
  storage?: Storage | null;
}

export interface TodayController {
  date: string;
  digest: TodayDigest;
  reducedMotion: boolean;
  carryLoop: (loop: OpenLoop) => boolean;
  undoLoop: (workspaceId: string) => boolean;
}

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The latest record strictly before `date`, never today's own row. */
export function previousSnapshotFor(date: string, storage?: Storage | null): TodaySnapshot | null {
  const target = storage === undefined ? browserStorage() : storage;
  return readSnapshots(target).filter(entry => entry.date < date).at(-1) ?? null;
}

/**
 * Writes today's record at most once per local date, and only when at least
 * one space can actually answer. Returns the date now on record.
 */
export function recordMorningSnapshot(
  storage: Storage | null,
  date: string,
  values: TodaySnapshot["values"],
  recorded: string | null,
): string | null {
  if (recorded === date || Object.keys(values).length === 0) return recorded;
  recordToday(storage, { date, values });
  return date;
}

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => undefined;
  const media = window.matchMedia(REDUCED_QUERY);
  media.addEventListener?.("change", onChange);
  return () => media.removeEventListener?.("change", onChange);
}

/** Live preference; server-side it is quiet so the first paint never animates. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => typeof window !== "undefined" && typeof window.matchMedia === "function"
      && window.matchMedia(REDUCED_QUERY).matches,
    () => false,
  );
}

/** Day grid that also carries the current local clock hour for greetings. */
function useTodayClock(): { date: string; now: Date } {
  const date = useLocalDate();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    setNow(new Date());
    if (typeof document === "undefined") return;
    const onVisible = () => {
      if (document.visibilityState === "visible") setNow(new Date());
    };
    document.addEventListener("visibilitychange", onVisible);
    // Keep the greeting and the 18:00 evening loop current on an idle home.
    const tick = window.setInterval(() => setNow(new Date()), 15 * 60 * 1000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(tick);
    };
  }, [date]);
  return { date, now };
}

/** One action per open loop: carry/move forward through the home undo stack, or open. */
export function todayActions(session: Pick<TodaySession, "currentWorkspace" | "homeActions">) {
  function carryLoop(loop: OpenLoop): boolean {
    if (loop.kind === "bill") return false;
    const workspace = session.currentWorkspace(loop.workspaceId);
    if (!workspace) return false;
    return session.homeActions.commit(workspace, loop.kind === "tomorrow"
      ? { kind: "carry", to: "tomorrow" }
      : { kind: "carry" });
  }
  function undoLoop(workspaceId: string): boolean {
    const workspace = session.currentWorkspace(workspaceId);
    return workspace ? session.homeActions.undo(workspace) : false;
  }
  return { carryLoop, undoLoop };
}

/**
 * Builds the morning digest for the local day, records one private snapshot
 * record per date (never a rewrite) and re-derives everything at local
 * midnight. Values only ever come from the saved workspaces; no call leaves
 * the browser.
 */
export function useToday(session: TodaySession, lang: "fr" | "en", options: TodayOptions = {}): TodayController {
  const { date, now } = useTodayClock();
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  // Reading once per date keeps yesterday's answer stable while today's values move.
  const snapshot = useMemo(() => previousSnapshotFor(date, storage), [date, storage]);
  const recorded = useRef<string | null>(null);
  // Noon of the local day: the record never depends on the current hour.
  const snapshotDay = useMemo(() => new Date(`${date}T12:00:00`), [date]);

  useEffect(() => {
    const values = snapshotValues(session.workspaces, lang, snapshotDay);
    recorded.current = recordMorningSnapshot(storage, date, values, recorded.current);
  }, [date, lang, session.workspaces, storage, snapshotDay]);

  const digest = useMemo(() => todayDigest({
    workspaces: session.workspaces,
    lang,
    now,
    money: options.money ?? null,
    bills: options.bills,
    snapshot,
    pinnedId: options.pinnedId,
  }), [session.workspaces, lang, now, options.money, options.bills, snapshot, options.pinnedId]);

  const reducedMotion = useReducedMotion();
  const { carryLoop, undoLoop } = todayActions(session);
  return { date, digest, reducedMotion, carryLoop, undoLoop };
}
