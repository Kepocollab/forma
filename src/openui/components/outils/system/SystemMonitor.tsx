/* Forma · SystemMonitor (/boost) — Watchmaker RAM/CPU/GPU dials, oscilloscope & paper-burn process ledger. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { usePanelPresence } from "@/components/studio/Popup";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { fetchSystemStatus, killSystemProcess, type SystemProcess, type SystemStatus } from "@/engine/systemBridgeClient";
import type { SystemMetric } from "@/engine/systemOutilsIntent";
import { OutilFrame } from "../cadre/OutilFrame";
import { clamp, emitOutilToast } from "../cadre/outilKit";
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";
import { parseJsonObject } from "../monid/monidShared";
import { BrandAppLogo } from "./brandLogos";
import { runPaperBurn } from "./paperBurnFx";
import { SystemDialsAndWave } from "./SystemDialsAndWave";
import { SystemProcessList } from "./SystemProcessList";
import {
  captureRowTops, filterPendingIds, formatGb, isMetric, playRowFlip, pressureLabel,
  prunePendingMap, pushWaveSample, readStringIds, resolveInitialSystemMetric, seedWaveHistory, sortProcesses,
} from "./systemMonitorHelpers";
import "@/styles/outils-system.css";

export { filterPendingIds, resolveInitialSystemMetric };

const schema = z.object({ metric: z.enum(["ram", "cpu", "gpu"]).default("ram"), state: reactive(z.string()), lang: z.enum(["fr", "en"]).optional() });
const EMPTY_WAVES: Record<SystemMetric, number[]> = { ram: [], cpu: [], gpu: [] };

export const SystemMonitor = defineComponent({
  name: "SystemMonitor",
  description: "Live cross-OS (macOS & Windows) system monitor: RAM/CPU/GPU watchmaker dials, 120 Hz oscilloscope wave, grouped app processes with real brand logos, and paper-burn process close.",
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const lang: "fr" | "en" = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const fieldInit = useRef(parseJsonObject(field.value)).current;

    const [metric, setMetric] = useState<SystemMetric>(() => resolveInitialSystemMetric(field.value, props.metric, loadLastToolState("sys-monitor")));
    const [status, setStatus] = useState<SystemStatus | null>(null);
    const [dismissedIds, setDismissedIds] = useState<string[]>(() => readStringIds(fieldInit?.dismissedIds));
    const [burningIds, setBurningIds] = useState<Record<string, boolean>>({});
    const [freedGb, setFreedGb] = useState(0);
    const [waves, setWaves] = useState<Record<SystemMetric, number[]>>(EMPTY_WAVES);

    const listRef = useRef<HTMLDivElement | null>(null), prevTopsRef = useRef<Map<string, number>>(new Map());
    const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map()), burnCancelsRef = useRef<Array<() => void>>([]);
    const batchTimersRef = useRef<number[]>([]), reloadRef = useRef<(() => void) | null>(null), loadSeqRef = useRef(0);
    const pendingKillIdsRef = useRef<Set<string>>(new Set()), burningSetRef = useRef<Set<string>>(new Set()), propMetricRef = useRef(props.metric);
    const dismissedRef = useRef<string[]>(dismissedIds); dismissedRef.current = dismissedIds;
    const hydratedFieldRef = useRef<string>(typeof field.value === "string" ? field.value : "");

    useEffect(() => {
      if (typeof field.value !== "string" || field.value === hydratedFieldRef.current) return;
      hydratedFieldRef.current = field.value;
      const parsed = parseJsonObject(field.value);
      if (isMetric(parsed?.metric)) setMetric(parsed.metric);
      if (Array.isArray(parsed?.dismissedIds)) setDismissedIds(readStringIds(parsed.dismissedIds));
    }, [field.value]);

    const persistState = useCallback((nextMetric: SystemMetric, nextDismissed: readonly string[], keepDismissed: boolean) => {
      field.setValue(JSON.stringify(keepDismissed && nextDismissed.length > 0 ? { metric: nextMetric, dismissedIds: nextDismissed } : { metric: nextMetric }));
      saveLastToolState("sys-monitor", JSON.stringify({ metric: nextMetric }));
    }, [field]);

    useEffect(() => {
      if (isMetric(props.metric) && props.metric !== propMetricRef.current) {
        propMetricRef.current = props.metric;
        prevTopsRef.current = captureRowTops(listRef.current);
        setMetric(props.metric);
      }
    }, [props.metric]);

    const applySnapshot = useCallback((snap: SystemStatus, init: boolean) => {
      setStatus(snap);
      if (snap.mode === "native") {
        const pending = pendingKillIdsRef.current;
        for (const id of Array.from(burningSetRef.current)) if (!pending.has(id)) burningSetRef.current.delete(id);
        setDismissedIds((prev) => { const next = filterPendingIds(prev, pending); dismissedRef.current = next; return next.length === prev.length ? prev : next; });
        setBurningIds((prev) => prunePendingMap(prev, pending));
      }
      setWaves((prev) => init || prev.ram.length === 0
        ? { ram: seedWaveHistory(snap.memPct), cpu: seedWaveHistory(snap.cpuPct), gpu: seedWaveHistory(snap.gpuPct) }
        : { ram: pushWaveSample(prev.ram, snap.memPct), cpu: pushWaveSample(prev.cpu, snap.cpuPct), gpu: pushWaveSample(prev.gpu, snap.gpuPct) });
    }, []);

    useEffect(() => {
      const ac = new AbortController();
      let alive = true, timer = 0;
      const load = async (init: boolean) => {
        window.clearTimeout(timer);
        const seq = ++loadSeqRef.current;
        const snap = await fetchSystemStatus(lang, ac.signal);
        if (!alive || ac.signal.aborted || seq !== loadSeqRef.current) return;
        applySnapshot(snap, init);
        if (snap.mode === "native") timer = window.setTimeout(() => { if (alive && !document.hidden) void load(false); }, 3000);
      };
      reloadRef.current = () => { if (alive) void load(false); };
      void load(true);
      const onVis = () => { if (!document.hidden && alive) void load(false); };
      document.addEventListener("visibilitychange", onVis);
      return () => { alive = false; reloadRef.current = null; ac.abort(); window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); };
    }, [lang, applySnapshot]);

    useEffect(() => () => {
      for (const cancel of burnCancelsRef.current) cancel();
      for (const t of batchTimersRef.current) window.clearTimeout(t);
      burnCancelsRef.current = []; batchTimersRef.current = []; pendingKillIdsRef.current.clear(); burningSetRef.current.clear();
    }, []);

    const loading = status === null;
    const visibleProcs = useMemo(() => {
      const active = (status?.processes ?? []).filter((p) => !dismissedIds.includes(p.id));
      return sortProcesses(active, metric);
    }, [status, dismissedIds, metric]);

    const adjusted = useMemo(() => {
      const s = status;
      if (!s) return { ramPct: 0, cpuPct: 0, gpuPct: 0, usedGb: 0, totalGb: 0 };
      if (s.mode === "native") return { ramPct: s.memPct, cpuPct: s.cpuPct, gpuPct: s.gpuPct, usedGb: s.memUsedGb, totalGb: s.memTotalGb };
      const gone = s.processes.filter((p) => dismissedIds.includes(p.id));
      const usedGb = Math.max(1.2, s.memUsedGb - gone.reduce((a, p) => a + p.ramGb, 0));
      return {
        ramPct: clamp(Math.round((usedGb / Math.max(1, s.memTotalGb)) * 100), 6, 100),
        cpuPct: clamp(Math.round(s.cpuPct - gone.reduce((a, p) => a + p.cpuPct, 0) * 0.7), 3, 100),
        gpuPct: clamp(Math.round(s.gpuPct - gone.reduce((a, p) => a + p.gpuPct, 0) * 0.7), 2, 100),
        usedGb, totalGb: s.memTotalGb,
      };
    }, [status, dismissedIds]);

    useLayoutEffect(() => {
      playRowFlip(listRef.current, prevTopsRef.current);
      prevTopsRef.current = new Map();
    }, [metric, visibleProcs.length]);

    const switchMetric = (next: SystemMetric) => {
      if (next === metric) return;
      prevTopsRef.current = captureRowTops(listRef.current);
      setMetric(next);
      persistState(next, dismissedRef.current, status?.mode !== "native");
    };

    const burnProcess = useCallback((proc: SystemProcess) => {
      if (proc.protected || burningSetRef.current.has(proc.id)) return;
      burningSetRef.current.add(proc.id);
      setBurningIds((prev) => ({ ...prev, [proc.id]: true }));
      if (status?.mode === "native") pendingKillIdsRef.current.add(proc.id);
      const cancel = runPaperBurn(rowRefs.current.get(proc.id) ?? null, () => {
        prevTopsRef.current = captureRowTops(listRef.current);
        const nextDismissed = dismissedRef.current.includes(proc.id) ? dismissedRef.current : [...dismissedRef.current, proc.id];
        dismissedRef.current = nextDismissed;
        setDismissedIds(nextDismissed);
        if (status?.mode === "demo") { burningSetRef.current.delete(proc.id); persistState(metric, nextDismissed, true); }
        setFreedGb((prev) => Math.round((prev + proc.ramGb) * 100) / 100);
        setWaves((prev) => ({
          ram: pushWaveSample(prev.ram, Math.max(8, adjusted.ramPct - Math.round((proc.ramGb / Math.max(1, adjusted.totalGb)) * 100))),
          cpu: pushWaveSample(prev.cpu, Math.max(4, adjusted.cpuPct - Math.round(proc.cpuPct * 0.7))),
          gpu: pushWaveSample(prev.gpu, Math.max(2, adjusted.gpuPct - Math.round(proc.gpuPct * 0.7))),
        }));
        if (status?.mode === "native") {
          void killSystemProcess(proc.pids).then((res) => {
            if (!res.ok) {
              pendingKillIdsRef.current.delete(proc.id); burningSetRef.current.delete(proc.id);
              dismissedRef.current = dismissedRef.current.filter((id) => id !== proc.id);
              setDismissedIds((prev) => prev.filter((id) => id !== proc.id));
              setBurningIds((prev) => { const next = { ...prev }; delete next[proc.id]; return next; });
              setFreedGb((prev) => Math.max(0, Math.round((prev - proc.ramGb) * 100) / 100));
              emitOutilToast(fr ? `Impossible de fermer ${proc.name}.` : `Could not close ${proc.name}.`);
            } else {
              const t = window.setTimeout(() => { pendingKillIdsRef.current.delete(proc.id); burningSetRef.current.delete(proc.id); reloadRef.current?.(); }, 350);
              batchTimersRef.current.push(t);
            }
          });
        }
      }, 540);
      burnCancelsRef.current.push(cancel);
    }, [adjusted, status?.mode, fr, metric, persistState]);

    const killable = visibleProcs.filter((p) => !p.protected);
    const lightenAll = () => {
      killable.slice(0, 3).forEach((proc, idx) => {
        batchTimersRef.current.push(window.setTimeout(() => burnProcess(proc), idx * 140));
      });
    };
    const restoreDemo = () => {
      for (const c of burnCancelsRef.current) c();
      for (const t of batchTimersRef.current) window.clearTimeout(t);
      burnCancelsRef.current = []; batchTimersRef.current = []; burningSetRef.current.clear();
      prevTopsRef.current = captureRowTops(listRef.current);
      dismissedRef.current = []; setDismissedIds([]); setBurningIds({}); setFreedGb(0); persistState(metric, [], true);
    };

    const showRestore = !loading && status.mode === "demo" && dismissedIds.length > 0;
    const restorePresent = usePanelPresence(showRestore, 190);
    const shownFreedGb = status?.mode === "demo"
      ? Math.round(status.processes.filter((p) => dismissedIds.includes(p.id)).reduce((a, p) => a + p.ramGb, 0) * 100) / 100
      : freedGb;

    const activePct = metric === "ram" ? adjusted.ramPct : metric === "cpu" ? adjusted.cpuPct : adjusted.gpuPct;
    const pressure = pressureLabel(activePct, fr);
    const osTag = loading ? "" : status.mode === "native" ? (status.os === "windows" ? "Windows" : "macOS") : (fr ? "Aperçu web" : "Web preview");
    const machineTitle = status
      ? (/\b(?:Go|GB)\b/i.test(status.machine) ? status.machine : `${status.machine} · ${Math.round(status.memTotalGb)} ${fr ? "Go" : "GB"}`)
      : (fr ? "Détection machine…" : "Detecting hardware…");
    const maxVal = Math.max(0.1, ...visibleProcs.slice(0, 6).map((p) => (metric === "ram" ? p.ramGb : metric === "cpu" ? p.cpuPct : p.gpuPct)));
    const selectedText = loading ? machineTitle : `${machineTitle} · RAM ${adjusted.ramPct}% · CPU ${adjusted.cpuPct}% · GPU ${adjusted.gpuPct}%`;

    return (
      <OutilFrame toolId="sys-monitor" title={fr ? "Moniteur système" : "System Monitor"} ink="verm"
        collapsedLabel={loading ? (fr ? "Analyse…" : "Scanning…") : `RAM ${adjusted.ramPct}%`} selectedText={selectedText}>
        <div {...(bindSource ? bindSource() : {})} className="obj sys-mon" data-testid="outil-sys-monitor"
          data-mode={status?.mode ?? "loading"} data-metric={metric} data-tone={loading ? "calm" : pressure.tone}>
          <header className="sys-head">
            <div className="sys-head-main">
              <BrandAppLogo brand={status?.os === "windows" ? "windows" : "macos"} size={22} iconKey={status?.mode === "native" && status.os === "macos" ? "macos" : undefined} />
              <h3 className="sys-title" data-ink="1">{machineTitle}</h3>
            </div>
            <div className="sys-head-meta">
              {loading
                ? <span className="sys-skel-pill forma-shimmer" aria-hidden="true" />
                : <span className="sys-pressure" data-tone={pressure.tone}>{pressure.text}</span>}
              {osTag ? <span className="sys-os-tag">{osTag}</span> : null}
            </div>
          </header>

          <SystemDialsAndWave loading={loading} metric={metric} onSelectMetric={switchMetric}
            ramPct={adjusted.ramPct} cpuPct={adjusted.cpuPct} gpuPct={adjusted.gpuPct}
            usedGb={adjusted.usedGb} totalGb={adjusted.totalGb} cpuCores={status?.cpuCores ?? 0}
            isWindows={status?.os === "windows"} activeWave={waves[metric]} fr={fr} />

          <div className="sys-rule" data-sk="1" aria-hidden="true" />

          <SystemProcessList loading={loading} metric={metric} processes={visibleProcs}
            maxVal={maxVal} burningIds={burningIds} fr={fr} listRef={listRef} rowRefs={rowRefs} onBurn={burnProcess} />

          <footer className="sys-foot">
            <span className="sys-foot-stat">
              {loading
                ? (fr ? "Lecture des processus…" : "Reading processes…")
                : shownFreedGb > 0
                  ? <LiquidValue text={fr ? `+${formatGb(shownFreedGb, fr)} libérés` : `+${formatGb(shownFreedGb, fr)} freed`} />
                  : <LiquidValue text={fr ? `${killable.length} apps allégeables` : `${killable.length} apps ready`} />}
            </span>
            <div className="sys-foot-actions">
              {restorePresent ? (
                <button type="button" className="sys-ghost-btn" data-no-drag=""
                  data-closing={!showRestore || undefined} disabled={!showRestore} onClick={restoreDemo}>
                  {fr ? "Rétablir" : "Restore"}
                </button>
              ) : null}
              <button type="button" className="sys-cta-btn" disabled={loading || killable.length === 0} data-no-drag="" onClick={lightenAll}>
                {loading
                  ? (fr ? "Analyse…" : "Scanning…")
                  : killable.length > 0
                    ? (fr ? `Alléger (${Math.min(3, killable.length)})` : `Lighten (${Math.min(3, killable.length)})`)
                    : (fr ? "Machine légère" : "Running light")}
              </button>
            </div>
          </footer>
        </div>
      </OutilFrame>
    );
  },
});
