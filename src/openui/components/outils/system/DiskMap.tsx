/* Forma · DiskMap (/disk) — Debloated squarified treemap, real logos, cross-OS detection & paper-burn cache purge. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { fetchDiskStatus, localizeDiskStatus, purgeDiskTargets, type DiskStatus, type ReclaimItem } from "@/engine/systemBridgeClient";
import { OutilFrame } from "../cadre/OutilFrame";
import { clamp, EASE, emitOutilToast, prefersReduced } from "../cadre/outilKit";
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";
import { BrandAppLogo } from "./brandLogos";
import { runPaperBurn } from "./paperBurnFx";
import {
  findPathNodes, formatDiskGb, pruneDiskTree, prunePendingMap,
  readSavedStrings, resolveInitialDiskPath, shouldShowDiskTccNotice,
} from "./diskMapLayout";
import { DiskLedgerPane } from "./DiskLedgerPane";
import { DiskTreemapPane } from "./DiskTreemapPane";
import "@/styles/outils-disk.css";

export { resolveInitialDiskPath, shouldShowDiskTccNotice };

const RING_R = 20, RING_CIRC = 2 * Math.PI * RING_R;
const schema = z.object({ focus: z.string().default("root"), state: reactive(z.string()), lang: z.enum(["fr", "en"]).optional() });

function captureBarBoxes(el: HTMLElement | null): Map<string, DOMRect> {
  const map = new Map<string, DOMRect>();
  if (!el) return map;
  for (const node of Array.from(el.querySelectorAll<HTMLElement>("[data-seg-id]"))) {
    const id = node.dataset.segId;
    if (id) map.set(id, node.getBoundingClientRect());
  }
  return map;
}

export const DiskMap = defineComponent({
  name: "DiskMap",
  description: "Debloated cross-OS (macOS & Windows) storage treemap: radial capacity dial, GPU FLIP squarified treemap with drill-down, real brand/OS logos, TCC notice, and safe paper-burn cache purge.",
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const lang: "fr" | "en" = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);

    const [disk, setDisk] = useState<DiskStatus | null>(null);
    const [pathIds, setPathIds] = useState<string[]>(() => resolveInitialDiskPath(field.value, props.focus, loadLastToolState("disk-map")));
    const [purgedIds, setPurgedIds] = useState<string[]>(() => readSavedStrings(field.value, "purgedIds") ?? []);
    const [burningIds, setBurningIds] = useState<Record<string, boolean>>({});

    const ringArcRef = useRef<SVGCircleElement | null>(null), barRef = useRef<HTMLDivElement | null>(null);
    const prevBarBoxesRef = useRef<Map<string, DOMRect>>(new Map()), ringCurRef = useRef(0), ringTgtRef = useRef(0), ringRafRef = useRef(0), loadSeqRef = useRef(0);
    const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map()), burnCancelsRef = useRef<Array<() => void>>([]), batchTimersRef = useRef<number[]>([]);
    const captureTilesRef = useRef<() => void>(() => undefined), reloadRef = useRef<(() => void) | null>(null);
    const pendingPurgeIdsRef = useRef<Set<string>>(new Set()), burningSetRef = useRef<Set<string>>(new Set()), diskModeRef = useRef<DiskStatus["mode"] | undefined>(undefined);
    const focusAppliedRef = useRef(props.focus), pathRef = useRef<string[]>(pathIds), purgedRef = useRef<string[]>(purgedIds);
    pathRef.current = pathIds; purgedRef.current = purgedIds;
    const hydratedFieldRef = useRef<string>(typeof field.value === "string" ? field.value : "");

    const paintRing = useCallback((pct: number) => {
      ringCurRef.current = pct;
      const offset = RING_CIRC * (1 - clamp(pct, 0, 100) / 100);
      ringArcRef.current?.setAttribute("stroke-dashoffset", offset.toFixed(1));
    }, []);

    useEffect(() => {
      if (typeof field.value !== "string" || field.value === hydratedFieldRef.current) return;
      hydratedFieldRef.current = field.value;
      const savedPath = readSavedStrings(field.value, "pathIds");
      if (savedPath !== null) { pathRef.current = savedPath; setPathIds(savedPath); }
      const savedPurged = readSavedStrings(field.value, "purgedIds");
      if (savedPurged !== null) { purgedRef.current = savedPurged; setPurgedIds(savedPurged); }
    }, [field.value]);

    const persistState = useCallback((nextPath: readonly string[], nextPurged: readonly string[], keepPurged: boolean) => {
      field.setValue(JSON.stringify(keepPurged && nextPurged.length > 0 ? { pathIds: nextPath, purgedIds: nextPurged } : { pathIds: nextPath }));
      saveLastToolState("disk-map", JSON.stringify({ pathIds: nextPath }));
    }, [field]);

    const navigate = useCallback((next: string[]) => {
      captureTilesRef.current(); pathRef.current = next; setPathIds(next);
      persistState(next, purgedRef.current, diskModeRef.current !== "native");
    }, [persistState]);

    useEffect(() => {
      if (props.focus !== focusAppliedRef.current) {
        focusAppliedRef.current = props.focus;
        const clean = typeof props.focus === "string" ? props.focus.trim() : "";
        navigate(clean && clean !== "root" ? [clean] : []);
      }
    }, [props.focus, navigate]);

    useEffect(() => {
      const ac = new AbortController();
      let alive = true;
      const load = async () => {
        const seq = ++loadSeqRef.current;
        const data = await fetchDiskStatus(lang, ac.signal);
        if (!alive || ac.signal.aborted || seq !== loadSeqRef.current) return;
        diskModeRef.current = data.mode;
        setDisk(data);
        if (data.mode === "native") {
          const pending = pendingPurgeIdsRef.current;
          for (const id of Array.from(burningSetRef.current)) if (!pending.has(id)) burningSetRef.current.delete(id);
          setPurgedIds((prev) => { const next = prev.filter((id) => pending.has(id)); purgedRef.current = next; return next.length === prev.length ? prev : next; });
          setBurningIds((prev) => prunePendingMap(prev, pending));
        }
      };
      reloadRef.current = () => { if (alive) void load(); };
      void load();
      return () => { alive = false; reloadRef.current = null; ac.abort(); };
    }, [lang]);

    useEffect(() => () => {
      for (const c of burnCancelsRef.current) c();
      for (const t of batchTimersRef.current) window.clearTimeout(t);
      burnCancelsRef.current = []; batchTimersRef.current = []; pendingPurgeIdsRef.current.clear(); burningSetRef.current.clear();
      if (ringRafRef.current) cancelAnimationFrame(ringRafRef.current);
    }, []);

    const loading = disk === null;
    const localizedDisk = useMemo(() => (disk ? localizeDiskStatus(disk, lang) : null), [disk, lang]);
    const purgedSet = useMemo(() => new Set(purgedIds), [purgedIds]);
    const prunedRoot = useMemo(() => (localizedDisk ? pruneDiskTree(localizedDisk.root, purgedSet) : null), [localizedDisk, purgedSet]);
    const reclaimable = useMemo(() => (localizedDisk?.reclaimable ?? []).filter((r) => !purgedSet.has(r.id)).slice(0, 5), [localizedDisk, purgedSet]);
    const freedGb = useMemo(() => (localizedDisk?.reclaimable ?? []).filter((r) => purgedSet.has(r.id)).reduce((s, r) => s + r.gb, 0), [localizedDisk, purgedSet]);

    const usedGb = disk ? Math.max(0, disk.usedGb - freedGb) : 0;
    const totalGb = disk ? Math.max(1, disk.totalGb) : 1;
    const freeGb = disk ? Math.max(0, disk.freeGb + freedGb) : 0;
    const usedPct = disk ? clamp(Math.round((usedGb / totalGb) * 100), 1, 100) : 0;

    useEffect(() => {
      const target = loading ? 0 : usedPct;
      ringTgtRef.current = target;
      if (prefersReduced() || typeof requestAnimationFrame !== "function") { paintRing(target); return; }
      if (ringRafRef.current) return;
      let last = performance.now();
      const step = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
        const next = ringCurRef.current + (ringTgtRef.current - ringCurRef.current) * (1 - Math.exp(-dt * 12));
        if (Math.abs(ringTgtRef.current - next) < 0.08) { paintRing(ringTgtRef.current); ringRafRef.current = 0; return; }
        paintRing(next); ringRafRef.current = requestAnimationFrame(step);
      };
      ringRafRef.current = requestAnimationFrame(step);
    }, [loading, usedPct, paintRing]);

    const topSegments = prunedRoot?.children ?? [];
    useLayoutEffect(() => {
      const prev = prevBarBoxesRef.current;
      const bar = barRef.current;
      if (!prev.size || !bar || prefersReduced()) { prevBarBoxesRef.current = new Map(); return; }
      for (const el of Array.from(bar.querySelectorAll<HTMLElement>("[data-seg-id]"))) {
        const old = el.dataset.segId ? prev.get(el.dataset.segId) : undefined;
        const next = el.getBoundingClientRect();
        if (!old || next.width < 2 || typeof el.animate !== "function") continue;
        const dx = old.left - next.left;
        const sx = old.width / next.width;
        if (Math.abs(dx) < 1 && Math.abs(sx - 1) < 0.02) continue;
        el.style.transformOrigin = "left center";
        el.animate(
          [{ transform: `translate3d(${dx.toFixed(1)}px, 0, 0) scaleX(${sx.toFixed(3)})` }, { transform: "translate3d(0, 0, 0) scaleX(1)" }],
          { duration: 280, easing: EASE.morph },
        );
      }
      prevBarBoxesRef.current = new Map();
    }, [topSegments.length, purgedIds.length]);

    const trail = useMemo(() => (prunedRoot ? findPathNodes(prunedRoot, pathIds) : []), [prunedRoot, pathIds]);

    const burnReclaimItem = useCallback((item: ReclaimItem, extraEl?: HTMLElement | null) => {
      if (burningSetRef.current.has(item.id)) return;
      burningSetRef.current.add(item.id);
      setBurningIds((prev) => ({ ...prev, [item.id]: true }));
      if (disk?.mode === "native") pendingPurgeIdsRef.current.add(item.id);
      const cancel = runPaperBurn(rowRefs.current.get(item.id) ?? extraEl ?? null, () => {
        captureTilesRef.current();
        prevBarBoxesRef.current = captureBarBoxes(barRef.current);
        const nextPurged = purgedRef.current.includes(item.id) ? purgedRef.current : [...purgedRef.current, item.id];
        purgedRef.current = nextPurged; setPurgedIds(nextPurged);
        if (disk?.mode === "demo") { burningSetRef.current.delete(item.id); persistState(pathRef.current, nextPurged, true); }
        if (disk?.mode === "native") {
          void purgeDiskTargets([item.id]).then((res) => {
            if (!res.ok) {
              pendingPurgeIdsRef.current.delete(item.id); burningSetRef.current.delete(item.id);
              purgedRef.current = purgedRef.current.filter((id) => id !== item.id);
              setPurgedIds((prev) => prev.filter((id) => id !== item.id));
              setBurningIds((prev) => { const next = { ...prev }; delete next[item.id]; return next; });
              emitOutilToast(fr ? `Impossible de purger ${item.name}.` : `Could not purge ${item.name}.`);
            } else {
              batchTimersRef.current.push(window.setTimeout(() => { pendingPurgeIdsRef.current.delete(item.id); burningSetRef.current.delete(item.id); reloadRef.current?.(); }, 350));
            }
          });
        }
      }, 540);
      burnCancelsRef.current.push(cancel);
    }, [disk?.mode, fr, persistState]);

    const handlePurgeById = useCallback((purgeId: string, tileEl: HTMLElement) => {
      const found = (localizedDisk?.reclaimable ?? disk?.reclaimable ?? []).find((r) => r.id === purgeId);
      if (found) burnReclaimItem(found, tileEl);
    }, [localizedDisk?.reclaimable, disk?.reclaimable, burnReclaimItem]);

    const purgeAllCaches = () => {
      const caches = reclaimable.filter((r) => r.action === "purge_cache");
      (caches.length > 0 ? caches : reclaimable).forEach((item, idx) => {
        batchTimersRef.current.push(window.setTimeout(() => burnReclaimItem(item), idx * 140));
      });
    };

    const restoreDemo = () => {
      for (const c of burnCancelsRef.current) c();
      for (const t of batchTimersRef.current) window.clearTimeout(t);
      burnCancelsRef.current = []; batchTimersRef.current = []; burningSetRef.current.clear();
      captureTilesRef.current();
      prevBarBoxesRef.current = captureBarBoxes(barRef.current);
      purgedRef.current = []; setPurgedIds([]); setBurningIds({}); persistState(pathRef.current, [], true);
    };

    const reclaimTotalGb = reclaimable.reduce((s, r) => s + r.gb, 0);
    const osTag = loading ? "" : disk.mode === "native" ? (disk.os === "windows" ? "Windows" : "macOS") : (fr ? "Aperçu web" : "Web preview");
    const volumeTitle = loading ? (fr ? "Analyse du disque…" : "Scanning disk…") : (localizedDisk?.volume ?? (fr ? "Disque" : "Disk"));
    const selectedText = loading ? volumeTitle : `${volumeTitle} · ${formatDiskGb(usedGb, fr)} / ${formatDiskGb(totalGb, fr)} (${usedPct}%)`;

    return (
      <OutilFrame toolId="disk-map" title={fr ? "Cartographie disque" : "Disk Map"} ink="amber"
        collapsedLabel={loading ? (fr ? "Analyse…" : "Scanning…") : `${usedPct}% · ${formatDiskGb(freeGb, fr)}`} selectedText={selectedText}>
        <div {...(bindSource ? bindSource() : {})} className="obj dsk-card" data-testid="outil-disk-map"
          data-mode={disk?.mode ?? "loading"} data-path={pathIds.join("/")}>
          <header className="dsk-head">
            <div className="dsk-head-left">
              <div className="dsk-ring" data-sk="1" aria-hidden="true">
                <svg viewBox="0 0 50 50" width="46" height="46">
                  <circle className="dsk-ring-track" cx="25" cy="25" r={RING_R} />
                  <circle ref={ringArcRef} className="dsk-ring-arc" cx="25" cy="25" r={RING_R}
                    strokeDasharray={RING_CIRC.toFixed(1)} strokeDashoffset={RING_CIRC.toFixed(1)} transform="rotate(-90 25 25)" />
                </svg>
                <span className="dsk-ring-val">{loading ? "—" : <LiquidValue text={`${usedPct}%`} />}</span>
              </div>
              <div className="dsk-head-copy">
                <div className="dsk-title-row"><BrandAppLogo brand="ssd" size={18} /><h3 className="dsk-title" data-ink="1">{volumeTitle}</h3></div>
                {loading
                  ? <span className="dsk-skel-line forma-shimmer" aria-hidden="true" />
                  : <span className="dsk-cap"><LiquidValue text={`${formatDiskGb(usedGb, fr)} / ${formatDiskGb(totalGb, fr)}`} /></span>}
              </div>
            </div>
            <div className="dsk-head-right">
              {loading
                ? <span className="dsk-skel-pill forma-shimmer" aria-hidden="true" />
                : <span className="dsk-free-pill"><LiquidValue text={`${formatDiskGb(freeGb, fr)} ${fr ? "libres" : "free"}`} /></span>}
              {osTag ? <span className="dsk-os-tag">{osTag}</span> : null}
            </div>
          </header>

          <div ref={barRef} className="dsk-bar" data-sk="1" role="group" aria-label={fr ? "Répartition du volume" : "Volume breakdown"}>
            {loading ? <span className="dsk-bar-skel forma-shimmer" aria-hidden="true" /> : topSegments.map((seg) => {
              const tip = `${seg.name} · ${formatDiskGb(seg.gb, fr)}`;
              return seg.children && seg.children.length > 0 ? (
                <button key={seg.id} type="button" className="dsk-bar-seg" data-seg-id={seg.id} data-tone={seg.tone} data-drill="true" data-no-drag=""
                  title={tip} aria-label={tip} style={{ flexGrow: Math.max(0.4, seg.gb) }} onClick={() => navigate([seg.id])} />
              ) : (
                <span key={seg.id} className="dsk-bar-seg" data-seg-id={seg.id} data-tone={seg.tone} title={tip} style={{ flexGrow: Math.max(0.4, seg.gb) }} />
              );
            })}
            {!loading && freeGb > 0.5 ? <span className="dsk-bar-free" style={{ flexGrow: freeGb }} aria-hidden="true" /> : null}
          </div>

          <div className="dsk-grid">
            <DiskTreemapPane loading={loading} trail={trail} pathIds={pathIds} usedGb={usedGb} mode={disk?.mode}
              tccLocked={shouldShowDiskTccNotice(disk)} flipToken={purgedIds.length} fr={fr}
              captureRef={captureTilesRef} onNavigate={navigate} onPurgeId={handlePurgeById} />

            <DiskLedgerPane loading={loading} mode={disk?.mode} reclaimable={reclaimable} reclaimTotalGb={reclaimTotalGb}
              freedGb={freedGb} purgedCount={purgedIds.length} burningIds={burningIds} fr={fr} rowRefs={rowRefs}
              onBurn={burnReclaimItem} onRestore={restoreDemo} onPurgeAll={purgeAllCaches} />
          </div>
        </div>
      </OutilFrame>
    );
  },
});
