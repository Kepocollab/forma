import { useEffect, useState } from "react";
import { ArrowRight, X } from "lucide-react";

export interface CompareWorkspace {
  id: string;
  title: string;
  scenarioId: string;
  state: Record<string, unknown>;
  patchCount: number;
  updatedAt: number;
  code: string;
}

export interface CompareModalProps {
  open: boolean;
  workspaces: CompareWorkspace[];
  activeId?: string;
  onClose: () => void;
  onSelect?: (id: string) => void;
}

interface CompareRow {
  label: string;
  left: string;
  right: string;
  differs: boolean;
}

const SELECT =
  "mt-1 h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface-alt)] px-2 text-[12px] font-medium text-[var(--fg)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-1";

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? value.toLocaleString("en-US")
      : value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (typeof value === "string") {
    return value.length > 28 ? `${value.slice(0, 27)}…` : value;
  }
  if (Array.isArray(value)) return `${value.length} items`;
  return `${Object.keys(value).length} fields`;
}

function flattenState(
  state: Record<string, unknown>,
  prefix = "",
  out = new Map<string, string>(),
): Map<string, string> {
  for (const [key, value] of Object.entries(state)) {
    if (key.startsWith("__openui_")) continue;
    const label = `${prefix}${key.replace(/^\$/, "")}`;
    const nested = value !== null && typeof value === "object" && !Array.isArray(value);
    if (nested && prefix.length === 0) {
      flattenState(value as Record<string, unknown>, `${label}.`, out);
    } else {
      out.set(label, formatValue(value));
    }
  }
  return out;
}

function formatWhen(timestamp: number): string {
  const diff = Math.max(0, Date.now() - timestamp);
  if (diff < 60_000) return "Just now";
  const minutes = Math.round(diff / 60_000);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function lineCount(code: string): number {
  return code.split("\n").filter((line) => line.trim().length > 0).length;
}

function buildRows(left: CompareWorkspace, right: CompareWorkspace): CompareRow[] {
  const rows: CompareRow[] = [];
  const push = (label: string, l: string, r: string) =>
    rows.push({ label, left: l, right: r, differs: l !== r });

  push("Patches applied", String(left.patchCount), String(right.patchCount));
  push("OpenUI lines", String(lineCount(left.code)), String(lineCount(right.code)));
  push("Updated", formatWhen(left.updatedAt), formatWhen(right.updatedAt));

  const leftParams = flattenState(left.state);
  const rightParams = flattenState(right.state);
  const labels = [...new Set([...leftParams.keys(), ...rightParams.keys()])].sort((a, b) =>
    a.localeCompare(b),
  );
  for (const label of labels) {
    push(label, leftParams.get(label) ?? "—", rightParams.get(label) ?? "—");
  }
  return rows;
}

function ValuePill({ value, differs }: { value: string; differs: boolean }) {
  if (value === "—") {
    return <span className="tabular-nums text-[var(--fg-muted)]">—</span>;
  }
  return (
    <span
      className={`inline-block max-w-[168px] truncate rounded-full px-1.5 py-0.5 tabular-nums ${
        differs ? "bg-[var(--signal-soft)] text-[var(--signal-ink)]" : "text-[var(--fg)]"
      }`}
    >
      {value}
    </span>
  );
}

export function CompareModal({
  open,
  workspaces,
  activeId,
  onClose,
  onSelect,
}: CompareModalProps) {
  const [leftId, setLeftId] = useState("");
  const [rightId, setRightId] = useState("");

  useEffect(() => {
    if (!open) return;
    const sorted = [...workspaces].sort((a, b) => b.updatedAt - a.updatedAt);
    const fallbackLeft = workspaces.some((item) => item.id === activeId)
      ? (activeId as string)
      : (sorted[0]?.id ?? "");
    const fallbackRight = sorted.find((item) => item.id !== fallbackLeft)?.id ?? fallbackLeft;
    setLeftId((prev) => (workspaces.some((item) => item.id === prev) ? prev : fallbackLeft));
    setRightId((prev) => (workspaces.some((item) => item.id === prev) ? prev : fallbackRight));
  }, [open, workspaces, activeId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const left = workspaces.find((item) => item.id === leftId) ?? workspaces[0];
  const right =
    workspaces.find((item) => item.id === rightId) ??
    workspaces.find((item) => item.id !== left?.id);

  const rows = left && right ? buildRows(left, right) : [];
  const differences = rows.filter((row) => row.differs).length;

  function openWorkspace(id: string): void {
    onSelect?.(id);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        className="forma-scrim absolute inset-0 cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Compare saved workspaces"
        className="forma-reveal relative flex max-h-[82vh] w-full max-w-[760px] flex-col overflow-hidden rounded-[20px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-dock)]"
      >
        <header className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--fg)]">
              Compare workspaces
            </h2>
            <p className="mt-0.5 text-[11.5px] text-[var(--fg-muted)]">
              Side-by-side hypotheses, live state and patch history.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close compare dialog"
            className="forma-press forma-ghost inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)]"
          >
            <X size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </header>

        {left && right ? (
          <>
            <div className="grid shrink-0 gap-2 px-4 py-3 sm:grid-cols-2">
              <label className="min-w-0 text-[11px] font-medium text-[var(--fg-muted)]">
                Workspace A
                <select value={left.id} onChange={(event) => setLeftId(event.target.value)} className={SELECT}>
                  {workspaces.map((item) => (
                    <option key={item.id} value={item.id}>{item.title}</option>
                  ))}
                </select>
              </label>
              <label className="min-w-0 text-[11px] font-medium text-[var(--fg-muted)]">
                Workspace B
                <select value={right.id} onChange={(event) => setRightId(event.target.value)} className={SELECT}>
                  {workspaces.map((item) => (
                    <option key={item.id} value={item.id}>{item.title}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-4 pb-3">
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="text-left text-[10.5px] font-medium text-[var(--fg-muted)]">
                    <th className="w-[34%] pb-2 pr-3 font-medium">Parameter</th>
                    <th className="w-[33%] pb-2 pr-3 font-medium">
                      <span className="block truncate">A · {left.title}</span>
                      <span className="forma-mono text-[10px] tabular-nums">
                        {left.patchCount} patches
                      </span>
                    </th>
                    <th className="w-[33%] pb-2 font-medium">
                      <span className="block truncate">B · {right.title}</span>
                      <span className="forma-mono text-[10px] tabular-nums">
                        {right.patchCount} patches
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.label}>
                      <th
                        scope="row"
                        className="border-t border-[var(--line)] py-1.5 pr-3 text-left font-normal text-[var(--fg-muted)]"
                      >
                        <span className="block truncate">{row.label}</span>
                      </th>
                      <td className="border-t border-[var(--line)] py-1.5 pr-3">
                        <ValuePill value={row.left} differs={row.differs} />
                      </td>
                      <td className="border-t border-[var(--line)] py-1.5">
                        <ValuePill value={row.right} differs={row.differs} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] px-4 py-2.5">
              <span className="text-[11px] tabular-nums text-[var(--fg-muted)]">
                {differences} {differences === 1 ? "difference" : "differences"}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openWorkspace(left.id)}
                  className="forma-press forma-ghost inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--fg)]"
                >
                  Open A
                  <ArrowRight size={11} strokeWidth={1.8} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => openWorkspace(right.id)}
                  className="forma-press forma-ghost inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--fg)]"
                >
                  Open B
                  <ArrowRight size={11} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </div>
            </footer>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
            <p className="text-[13px] font-medium text-[var(--fg)]">Nothing to compare yet</p>
            <p className="max-w-[36ch] text-[12px] leading-snug text-[var(--fg-muted)]">
              Save two workspaces — or duplicate one and tweak a hypothesis — to see them side by
              side.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
