import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { CompareSplitCanvas } from "@/components/CompareSplitCanvas";
import type { ContextLang } from "@/context/types";
import { comparisonPair } from "@/engine/workspaceComparison";
import { compareForDisplay } from "./CompareInstruments";
import { usePanelPresence } from "./studio/Popup";
import { formatSignedDelta, type WorkspaceVerdict } from "@/engine/workspaceVerdict";
import type { SavedWorkspace, WorkspaceStatus } from "@/engine/workspaceStore";

export type CompareWorkspace = SavedWorkspace;
export interface CompareModalProps {
  open: boolean; workspaces: CompareWorkspace[]; activeId?: string; lang?: ContextLang; onClose: () => void; onSelect?: (id: string) => void;
}

const SELECT =
  "mt-1 h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface-alt)] px-2 text-[12px] font-medium text-[var(--fg)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-1";
const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function ValuePill({ value, differs }: { value: string; differs: boolean }) {
  if (value === "—") return <span className="tabular-nums text-[var(--fg-muted)] text-[12px]">—</span>;
  return <span className={`inline-block max-w-full break-words rounded-[8px] px-1.5 py-1 text-[13px] tabular-nums ${differs ? "bg-[var(--signal-soft)] text-[var(--signal-ink)]" : "text-[var(--fg)]"}`}>{value}</span>;
}
function VerdictCell({ label, verdict, status, lang }: { label: string; verdict: WorkspaceVerdict; status?: WorkspaceStatus; lang: ContextLang }) {
  const locked = status === "locked";
  const caption = verdict.headline.endsWith(": " + verdict.pill)
    ? verdict.headline.slice(0, -verdict.pill.length - 2) : verdict.headline;
  return (
    <div className="min-w-0 rounded-[12px] bg-[var(--surface-alt)] px-3 py-2">
      <p className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-medium text-[var(--fg-muted)]">
        <span className="truncate">{label}</span>
        <span className={locked ? "text-[var(--positive)]" : undefined}>{locked ? (lang === "fr" ? "Verrouillé" : "Locked") : (lang === "fr" ? "En cours" : "Exploring")}</span>
      </p>
      <p className="mt-1 flex flex-col gap-0.5">
        {verdict.pill && <span className="text-[20px] font-semibold tracking-tight tabular-nums text-[var(--fg)] sm:text-[30px]">{verdict.pill}</span>}
        <span className="text-[12px] text-[var(--fg-muted)]" title={caption}>{caption}</span>
      </p>
    </div>
  );
}

export function CompareModal({ open, workspaces, activeId, lang = "en", onClose, onSelect }: CompareModalProps) {
  const [leftId, setLeftId] = useState("");
  const [rightId, setRightId] = useState("");
  const [diffOnly, setDiffOnly] = useState(true);
  const mounted = usePanelPresence(open, 150);
  const closing = !open;
  const close = useEffectEvent(onClose);
  const wasOpenRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Autosave updates workspaces too. Keep the two choices until one really disappears.
  useLayoutEffect(() => {
    if (!open) { wasOpenRef.current = false; return; }
    if (wasOpenRef.current && workspaces.some(w => w.id === leftId)
      && workspaces.some(w => w.id === rightId) && leftId !== rightId) return;
    wasOpenRef.current = true;
    setDiffOnly(true);
    const [original, variant] = comparisonPair(workspaces, activeId);
    setLeftId(original?.id ?? "");
    setRightId(variant?.id ?? "");
  }, [open, workspaces, activeId, leftId, rightId]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const pane = dialogRef.current;
    (pane?.querySelector("select") ?? pane?.querySelector("button"))?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === "Escape") { event.preventDefault(); close(); return; }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter((el) => el.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (!dialogRef.current.contains(document.activeElement)) {
        event.preventDefault(); (event.shiftKey ? last : first)?.focus();
      } else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("keydown", onKeyDown); previouslyFocused?.focus({ preventScroll: true }); };
  }, [open]);

  const left = workspaces.find((item) => item.id === leftId) ?? workspaces[0];
  const right = workspaces.find((item) => item.id === rightId && item.id !== left?.id) ?? workspaces.find((item) => item.id !== left?.id);
  const comparison = useMemo(
    () => mounted && left && right ? compareForDisplay(left, right, lang === "fr") : null,
    [mounted, left, right, lang],
  );
  if (!mounted) return null;

  const { rows = [], leftVerdict, rightVerdict, delta = null } = comparison ?? {};
  const differences = rows.filter((row) => row.differs).length;
  const visibleRows = diffOnly ? rows.filter((row) => row.differs) : rows;
  function openWorkspace(id: string): void { onSelect?.(id); onClose(); }

  const fr = lang === "fr";
  return (
    <div inert={closing} className="fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button type="button" aria-hidden="true" tabIndex={-1} onClick={onClose} data-closing={closing ? "true" : "false"} className="forma-scrim forma-backdrop-scrim absolute inset-0 cursor-default" />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={fr ? "Comparer les espaces enregistrés" : "Compare saved workspaces"} data-closing={closing ? "true" : "false"} className={`forma-modal-sheet forma-glass-modal relative flex max-h-[90dvh] w-full max-w-[760px] flex-col overflow-hidden rounded-[20px] border border-[var(--line-strong)] ${closing ? "pointer-events-none" : ""}`}>
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--fg)]">{fr ? "Comparer les espaces" : "Compare workspaces"}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label={fr ? "Fermer la comparaison" : "Close compare dialog"} className="forma-press forma-ghost inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)]"><X size={14} strokeWidth={1.8} aria-hidden="true" /></button>
        </header>

        {left && right ? (
          <div className="min-h-0 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]">
            <div className="grid shrink-0 gap-2 px-4 py-3 sm:grid-cols-2">
              <label className="min-w-0 text-[13px] font-medium text-[var(--fg-muted)]">{fr ? "Espace A" : "Workspace A"}<select value={left.id} onChange={(event) => { const next = event.target.value; setLeftId(next); if (workspaces.length >= 2 && next === rightId) setRightId(left.id); }} className={SELECT}>{workspaces.map((item) => (<option key={item.id} value={item.id}>{item.title}</option>))}</select></label>
              <label className="min-w-0 text-[13px] font-medium text-[var(--fg-muted)]">{fr ? "Espace B" : "Workspace B"}<select value={right.id} onChange={(event) => { const next = event.target.value; setRightId(next); if (workspaces.length >= 2 && next === leftId) setLeftId(right.id); }} className={SELECT}>{workspaces.map((item) => (<option key={item.id} value={item.id}>{item.title}</option>))}</select></label>
            </div>

            {comparison?.summary && (
              <p role="status" data-testid="compare-impact"
                className="mx-4 mb-3 rounded-[14px] bg-[var(--signal-soft)] px-3 py-2 text-[15px] font-medium tabular-nums text-[var(--signal-ink)]">
                <span className="me-2 text-[12px]">A → B</span>{comparison.summary}
              </p>
            )}
            {!comparison?.tools && leftVerdict && rightVerdict ? (
              <div className="grid shrink-0 grid-cols-2 gap-2 px-4 pb-3">
                <VerdictCell label="Plan A" verdict={leftVerdict} status={left.status} lang={lang} />
                <VerdictCell label="Plan B" verdict={rightVerdict} status={right.status} lang={lang} />
                {delta !== null ? (
                  <div className="col-span-2 flex justify-center"><span data-testid="compare-delta" className="forma-mask-roll inline-flex items-center rounded-full bg-[var(--signal-soft)] px-4 py-1.5 text-[16px] font-semibold tabular-nums text-[var(--signal-ink)]">Plan B vs A: {formatSignedDelta(delta, rightVerdict.unit)}</span></div>
                ) : null}
              </div>
            ) : null}

            <CompareSplitCanvas key={left.id + ":" + right.id} left={left} right={right} lang={lang} />

            <div className="px-4 pb-3">
              <table className="w-full table-fixed border-collapse text-[13px]">
                <thead>
                  <tr className="text-left text-[12px] font-medium text-[var(--fg-muted)]">
                    <th className="w-[34%] pb-2 pr-3 font-medium">{fr ? "Paramètre" : "Parameter"}</th>
                    <th className="w-[33%] pb-2 pr-3 font-medium">Plan A</th>
                    <th className="w-[33%] pb-2 font-medium">Plan B</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row, i) => (
                    <tr key={row.label + i}>
                      <th scope="row" className="border-t border-[var(--line)] py-1.5 pr-3 text-left font-normal text-[var(--fg-muted)]"><span className="block break-words">{row.label}</span></th>
                      <td className="border-t border-[var(--line)] py-1.5 pr-3"><ValuePill value={row.left} differs={row.differs} /></td>
                      <td className="border-t border-[var(--line)] py-1.5"><ValuePill value={row.right} differs={row.differs} /></td>
                    </tr>
                  ))}
                  {visibleRows.length === 0 ? (
                    <tr><td colSpan={3} className="border-t border-[var(--line)] py-3 text-center text-[var(--fg-muted)]">{!comparison || !rows.length
                      ? (fr ? "Aucune valeur comparable." : "No comparable values.")
                      : (fr ? "Aucun écart parmi les valeurs comparées." : "No differences in the values compared.")}</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] tabular-nums text-[var(--fg-muted)]">{differences} {fr ? (differences === 1 ? "différence" : "différences") : (differences === 1 ? "difference" : "differences")}</span>
                <button type="button" aria-pressed={diffOnly} onClick={() => setDiffOnly((value) => !value)} className={`forma-press forma-ghost inline-flex h-7 items-center rounded-full px-2.5 text-[13px] font-medium ${diffOnly ? "bg-[var(--surface-alt)] text-[var(--fg)]" : "text-[var(--fg-muted)]"}`}>{fr ? "Différences uniquement" : "Changes only"}</button>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => openWorkspace(left.id)} className="forma-press forma-ghost inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[13px] font-medium text-[var(--fg)]">{fr ? "Ouvrir A" : "Open A"}<ArrowRight size={11} strokeWidth={1.8} aria-hidden="true" /></button>
                <button type="button" onClick={() => openWorkspace(right.id)} className="forma-press forma-ghost inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[13px] font-medium text-[var(--fg)]">{fr ? "Ouvrir B" : "Open B"}<ArrowRight size={11} strokeWidth={1.8} aria-hidden="true" /></button>
              </div>
            </footer>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
            <p className="text-[13px] font-medium text-[var(--fg)]">{fr ? "Rien à comparer pour l’instant" : "Nothing to compare yet"}</p>
            <p className="max-w-[36ch] text-[12px] leading-snug text-[var(--fg-muted)]">{fr ? "Enregistrez deux espaces — ou dupliquez-en un et ajustez une hypothèse — pour les comparer côte à côte." : "Save two workspaces — or duplicate one and tweak a hypothesis — to see them side by side."}</p>
          </div>
        )}
      </div>
    </div>
  );
}
