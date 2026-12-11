import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { deriveWorkspaceVerdict, formatSignedDelta, type WorkspaceVerdict } from "@/engine/workspaceVerdict";
import type { WorkspaceStatus } from "@/engine/workspaceStore";

export interface CompareWorkspace {
  id: string; title: string; scenarioId: string; state: Record<string, unknown>;
  patchCount: number; updatedAt: number; code: string; status?: WorkspaceStatus; note?: string;
}
export interface CompareModalProps {
  open: boolean; workspaces: CompareWorkspace[]; activeId?: string; onClose: () => void; onSelect?: (id: string) => void;
}
interface CompareRow { label: string; left: string; right: string; differs: boolean; }

const SELECT =
  "mt-1 h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface-alt)] px-2 text-[12px] font-medium text-[var(--fg)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-1";
const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") return Number.isInteger(value) ? value.toLocaleString("en-US") : value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (typeof value === "string") return value.length > 28 ? `${value.slice(0, 27)}…` : value;
  if (Array.isArray(value)) return `${value.length} items`;
  return `${Object.keys(value).length} fields`;
}

function flattenState(state: Record<string, unknown>, prefix = "", out = new Map<string, string>()): Map<string, string> {
  for (const [key, value] of Object.entries(state)) {
    if (key.startsWith("__openui_")) continue;
    const label = `${prefix}${key.replace(/^\$/, "")}`;
    const nested = value !== null && typeof value === "object" && !Array.isArray(value);
    if (nested && prefix.length === 0) flattenState(value as Record<string, unknown>, `${label}.`, out);
    else out.set(label, formatValue(value));
  }
  return out;
}

function formatWhen(timestamp: number): string {
  const diff = Math.max(0, Date.now() - timestamp);
  if (diff < 60_000) return "Just now";
  const minutes = Math.round(diff / 60_000);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : new Date(timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const PARAM_LABELS: Record<string, string> = { monthlyBurn: "Monthly burn", rateMode: "Mortgage rate", downPct: "Down payment", wBattery: "Battery weight", wValue: "Value weight", wPortability: "Portability weight", rate: "Savings rate", income: "Monthly income", months: "Horizon", horizon: "Horizon", monthlyRent: "Monthly rent", homePrice: "Home price", cap: "Monthly cap", budget: "Trip budget", days: "Trip length", travelers: "Travelers", hours: "Deep-work hours" };
const PERCENT_PARAMS = new Set(["rate", "downPct", "sCloud", "sTools", "sMedia", "sOther", "stocks", "bonds", "cash", "pFlights", "pStay", "pFood", "pAct", "wBattery", "wValue", "wPortability"]);
const CURRENCY_PARAMS = new Set(["income", "monthlyRent", "homePrice", "monthlyBurn", "cap", "contribution", "tradeIn"]);
function withUnit(raw: string, leaf: string, code: string): string {
  if (!/^-?[\d,]+(?:\.\d+)?$/.test(raw)) return raw;
  if (PERCENT_PARAMS.has(leaf)) return `${raw}%`;
  if (leaf === "budget") return `${code.includes("€") ? "€" : "$"}${raw}`;
  if (CURRENCY_PARAMS.has(leaf)) return `$${raw}`;
  if (leaf === "months") return `${raw} mo`;
  if (leaf === "horizon") return `${raw} yrs`;
  if (leaf === "days") return `${raw} days`;
  if (leaf === "hours") return `${raw} h`;
  return raw;
}

function humanizeParamLabel(label: string): string {
  if (label.includes(".")) return label.split(".").map(humanizeParamLabel).join(" · ");
  const mapped = PARAM_LABELS[label]; if (mapped) return mapped;
  const spaced = label.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return spaced ? `${spaced.charAt(0).toUpperCase()}${spaced.slice(1)}` : label;
}

function extractFlagLabels(code: string): Map<string, string> {
  const labels = new Map<string, string>();
  const clip = (label: string) => (label.length > 32 ? `${label.slice(0, 31).trimEnd()}…` : label);
  const add = (label: string | undefined, key: string | undefined) => { const clean = label?.trim(); if (clean && key) labels.set(key.toLowerCase(), clip(clean)); };
  const checkPattern = /CheckItem\(\s*["'][^"']*["']\s*,\s*["']([^"']*)["']\s*,\s*\$([A-Za-z]\w*)/g;
  const timelinePattern = /TimelineItem\(\s*["'][^"']*["']\s*,\s*["'][^"']*["']\s*,\s*["']([^"']*)["']\s*,\s*["'][^"']*["']\s*,\s*\$([A-Za-z]\w*)/g;
  for (const match of code.matchAll(checkPattern)) add(match[1], match[2]);
  for (const match of code.matchAll(timelinePattern)) add(match[1], match[2]);
  return labels;
}

function buildRows(left: CompareWorkspace, right: CompareWorkspace): CompareRow[] {
  const rows: CompareRow[] = [];
  const push = (label: string, l: string, r: string) => rows.push({ label, left: l, right: r, differs: l !== r });
  push("Patches applied", String(left.patchCount), String(right.patchCount));
  push("Updated", formatWhen(left.updatedAt), formatWhen(right.updatedAt));
  const leftNote = left.note?.trim() ?? ""; const rightNote = right.note?.trim() ?? "";
  if (leftNote || rightNote) push("Decision note", leftNote || "—", rightNote || "—");
  const flagLabels = new Map(extractFlagLabels(left.code ?? ""));
  for (const [key, label] of extractFlagLabels(right.code ?? "")) if (!flagLabels.has(key)) flagLabels.set(key, label);
  const leftParams = flattenState(left.state);
  const rightParams = flattenState(right.state);
  const labels = [...new Set([...leftParams.keys(), ...rightParams.keys()])].sort((a, b) => a.localeCompare(b));
  for (const label of labels) {
    const parts: string[] = [];
    let skip = false;
    for (const part of label.split(".")) {
      if (/^[a-z]\d+$/i.test(part)) {
        const human = flagLabels.get(part.toLowerCase());
        if (!human) { skip = true; break; }
        parts.push(human);
      } else parts.push(humanizeParamLabel(part));
    }
    if (skip) continue;
    const leaf = label.split(".").pop() ?? label;
    push(parts.join(" · "), withUnit(leftParams.get(label) ?? "—", leaf, left.code ?? ""), withUnit(rightParams.get(label) ?? "—", leaf, right.code ?? ""));
  }
  return rows;
}

function ValuePill({ value, differs }: { value: string; differs: boolean }) {
  if (value === "—") return <span className="tabular-nums text-[var(--fg-muted)] text-[12px]">—</span>;
  return <span className={`inline-block max-w-[168px] truncate rounded-full px-1.5 py-0.5 text-[12px] tabular-nums ${differs ? "bg-[var(--signal-soft)] text-[var(--signal-ink)]" : "text-[var(--fg)]"}`}>{value}</span>;
}
function VerdictCell({ label, verdict, status }: { label: string; verdict: WorkspaceVerdict; status?: WorkspaceStatus }) {
  const locked = status === "locked";
  return (
    <div className="min-w-0 rounded-[12px] bg-[var(--surface-alt)] px-3 py-2">
      <p className="truncate text-[12px] font-medium text-[var(--fg-muted)]">{label}</p>
      <p className="mt-1 flex flex-wrap items-center gap-1.5"><span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[12px] font-medium tabular-nums ${locked ? "bg-[var(--positive-soft)] text-[var(--positive)]" : "bg-[var(--surface)] text-[var(--fg-muted)]"}`}>{verdict.pill}</span><span className="min-w-0 truncate text-[12px] font-medium text-[var(--fg)]">{verdict.headline}</span><span className={`shrink-0 text-[12px] font-medium ${locked ? "text-[var(--positive)]" : "text-[var(--fg-muted)]"}`}>{locked ? "Locked" : "Exploring"}</span></p>
    </div>
  );
}

export function CompareModal({ open, workspaces, activeId, onClose, onSelect }: CompareModalProps) {
  const [leftId, setLeftId] = useState("");
  const [rightId, setRightId] = useState("");
  const [diffOnly, setDiffOnly] = useState(true);
  const [closing, setClosing] = useState(false);
  const [mounted, setMounted] = useState(open);
  const wasOpenRef = useRef(open);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Keep the sheet mounted for its 150ms ease-in exit after `open` flips
  // false (0ms under reduced motion), then unmount cleanly.
  useLayoutEffect(() => {
    if (open) { wasOpenRef.current = true; setMounted(true); setClosing(false); return; }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setMounted(false); return; }
    setClosing(true);
    const timer = window.setTimeout(() => { setMounted(false); setClosing(false); }, 150);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setDiffOnly(true);
    const sorted = [...workspaces].sort((a, b) => b.updatedAt - a.updatedAt);
    const active = workspaces.find((item) => item.id === activeId) ?? sorted[0];
    const peer = sorted.find((item) => item.id !== active?.id && item.scenarioId === active?.scenarioId) ?? sorted.find((item) => item.id !== active?.id);
    const activeIsFork = Boolean(active && /\(Plan [A-Z]\)$/.test(active.title));
    setLeftId(activeIsFork && peer ? peer.id : (active?.id ?? ""));
    setRightId(activeIsFork && peer ? (active?.id ?? "") : (peer?.id ?? active?.id ?? ""));
  }, [open, workspaces, activeId]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.querySelector<HTMLElement>("select")?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onClose(); return; }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter((el) => el.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus({ preventScroll: true }); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus({ preventScroll: true }); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("keydown", onKeyDown); previouslyFocused?.focus({ preventScroll: true }); };
  }, [open, onClose]);

  if (!mounted) return null;

  const left = workspaces.find((item) => item.id === leftId) ?? workspaces[0];
  const right = workspaces.find((item) => item.id === rightId) ?? workspaces.find((item) => item.id !== left?.id);
  const rows = left && right ? buildRows(left, right) : [];
  const differences = rows.filter((row) => row.differs).length;
  const visibleRows = diffOnly && differences > 0 ? rows.filter((row) => row.differs) : rows;
  const leftVerdict = left ? deriveWorkspaceVerdict(left) : null;
  const rightVerdict = right ? deriveWorkspaceVerdict(right) : null;
  const delta = left && right && leftVerdict && rightVerdict && left.scenarioId === right.scenarioId && leftVerdict.numericValue !== null && rightVerdict.numericValue !== null ? rightVerdict.numericValue - leftVerdict.numericValue : null;
  function openWorkspace(id: string): void { onSelect?.(id); onClose(); }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button type="button" aria-hidden="true" tabIndex={-1} onClick={onClose} data-closing={closing ? "true" : "false"} className="forma-scrim forma-backdrop-scrim absolute inset-0 cursor-default" />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Compare saved workspaces" data-closing={closing ? "true" : "false"} className={`forma-modal-sheet forma-glass-modal relative flex max-h-[82vh] w-full max-w-[760px] flex-col overflow-hidden rounded-[20px] border border-[var(--line-strong)] ${closing ? "pointer-events-none" : ""}`}>
        <header className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--fg)]">Compare workspaces</h2>
            <p className="mt-0.5 text-[12px] text-[var(--fg-muted)]">Side-by-side hypotheses, live state and patch history.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close compare dialog" className="forma-press forma-ghost inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)]"><X size={14} strokeWidth={1.8} aria-hidden="true" /></button>
        </header>

        {left && right ? (
          <>
            <div className="grid shrink-0 gap-2 px-4 py-3 sm:grid-cols-2">
              <label className="min-w-0 text-[13px] font-medium text-[var(--fg-muted)]">Workspace A<select value={left.id} onChange={(event) => { const next = event.target.value; setLeftId(next); if (workspaces.length >= 2 && next === rightId) setRightId(left.id); }} className={SELECT}>{workspaces.map((item) => (<option key={item.id} value={item.id}>{item.title}</option>))}</select></label>
              <label className="min-w-0 text-[13px] font-medium text-[var(--fg-muted)]">Workspace B<select value={right.id} onChange={(event) => { const next = event.target.value; setRightId(next); if (workspaces.length >= 2 && next === leftId) setLeftId(right.id); }} className={SELECT}>{workspaces.map((item) => (<option key={item.id} value={item.id}>{item.title}</option>))}</select></label>
            </div>

            {leftVerdict && rightVerdict ? (
              <div className="grid shrink-0 gap-2 px-4 pb-3 sm:grid-cols-2">
                <VerdictCell label={left.title} verdict={leftVerdict} status={left.status} />
                <VerdictCell label={right.title} verdict={rightVerdict} status={right.status} />
                {delta !== null ? (
                  <div className="flex justify-center sm:col-span-2"><span data-testid="compare-delta" className="inline-flex items-center rounded-full bg-[var(--signal-soft)] px-2.5 py-1 text-[12px] font-medium tabular-nums text-[var(--signal-ink)]">Plan B vs A: {formatSignedDelta(delta, rightVerdict.unit)}</span></div>
                ) : null}
              </div>
            ) : null}

            <div className="forma-scroll-shadows min-h-0 flex-1 overflow-auto overscroll-contain px-4 pb-3">
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="text-left text-[12px] font-medium text-[var(--fg-muted)]">
                    <th className="w-[34%] pb-2 pr-3 font-medium">Parameter</th>
                    <th className="w-[33%] pb-2 pr-3 font-medium"><span className="block truncate">A · {left.title}</span><span className="text-[12px] tabular-nums">{left.patchCount} patches</span></th>
                    <th className="w-[33%] pb-2 font-medium"><span className="block truncate">B · {right.title}</span><span className="text-[12px] tabular-nums">{right.patchCount} patches</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => (
                    <tr key={row.label}>
                      <th scope="row" className="border-t border-[var(--line)] py-1.5 pr-3 text-left font-normal text-[var(--fg-muted)]"><span className="block truncate">{row.label}</span></th>
                      <td className="border-t border-[var(--line)] py-1.5 pr-3"><ValuePill value={row.left} differs={row.differs} /></td>
                      <td className="border-t border-[var(--line)] py-1.5"><ValuePill value={row.right} differs={row.differs} /></td>
                    </tr>
                  ))}
                  {visibleRows.length === 0 ? (
                    <tr><td colSpan={3} className="border-t border-[var(--line)] py-3 text-center text-[var(--fg-muted)]">No differences — both plans match.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="text-[12px] tabular-nums text-[var(--fg-muted)]">{differences} {differences === 1 ? "difference" : "differences"}</span>
                <button type="button" aria-pressed={diffOnly} onClick={() => setDiffOnly((value) => !value)} className={`forma-press forma-ghost inline-flex h-7 items-center rounded-full px-2.5 text-[13px] font-medium ${diffOnly ? "bg-[var(--surface-alt)] text-[var(--fg)]" : "text-[var(--fg-muted)]"}`}>Changes only</button>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => openWorkspace(left.id)} className="forma-press forma-ghost inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[13px] font-medium text-[var(--fg)]">Open A<ArrowRight size={11} strokeWidth={1.8} aria-hidden="true" /></button>
                <button type="button" onClick={() => openWorkspace(right.id)} className="forma-press forma-ghost inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[13px] font-medium text-[var(--fg)]">Open B<ArrowRight size={11} strokeWidth={1.8} aria-hidden="true" /></button>
              </div>
            </footer>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
            <p className="text-[13px] font-medium text-[var(--fg)]">Nothing to compare yet</p>
            <p className="max-w-[36ch] text-[12px] leading-snug text-[var(--fg-muted)]">Save two workspaces — or duplicate one and tweak a hypothesis — to see them side by side.</p>
          </div>
        )}
      </div>
    </div>
  );
}
