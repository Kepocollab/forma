import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, X } from "lucide-react";
import { CompareSplitCanvas } from "@/components/CompareSplitCanvas";
import type { ContextLang } from "@/context/types";
import { areComparableWorkspaces, comparableWorkspaces, comparisonPair } from "@/engine/workspaceComparison";
import { compareForDisplay } from "./CompareInstruments";
import { AtelierSelect } from "./studio/AtelierSelect";
import { usePanelPresence } from "./studio/Popup";
import { formatSignedDelta, type WorkspaceVerdict } from "@/engine/workspaceVerdict";
import type { SavedWorkspace, WorkspaceStatus } from "@/engine/workspaceStore";

export type CompareWorkspace = SavedWorkspace;
export interface CompareModalProps {
  open: boolean; workspaces: CompareWorkspace[]; activeId?: string; lang?: ContextLang; onClose: () => void; onSelect?: (id: string) => void;
  onCreateVariant?: (id: string) => void;
}

const SELECT =
  "forma-focus-glow mt-1.5 min-h-11 w-full cursor-pointer rounded-[12px] border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3 text-[14px] max-sm:text-[16px] font-medium text-[var(--fg)] outline-none transition-colors duration-200 focus-visible:border-[var(--signal)]";
const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function shortPlanLabel(title: string): string {
  const match = /\((Plan\s+[A-Za-z0-9]+)\)/i.exec(title);
  if (match?.[1]) return match[1];
  const trimmed = title.trim();
  return trimmed.length <= 20 ? trimmed : `${trimmed.slice(0, 19).trimEnd()}…`;
}

function slotStyle(index: number): CSSProperties {
  return { "--slot-index": Math.min(index, 10) } as CSSProperties;
}

function deltaToneClass(delta: number): string {
  if (delta > 0) return "bg-[var(--positive-soft)] text-[var(--positive)]";
  if (delta < 0) return "bg-[var(--prism-warm-soft)] text-[var(--prism-warm)]";
  return "bg-[var(--surface-alt)] text-[var(--fg-muted)]";
}

function ValuePill({ value, differs }: { value: string; differs: boolean }) {
  if (value === "—") return <span className="inline-block py-0.5 text-[14px] tabular-nums text-[var(--fg-muted)]">—</span>;
  return (
    <span className={`inline-block max-w-full break-words rounded-[10px] py-0.5 text-[14px] tabular-nums transition-colors duration-200 ${
      differs ? "bg-[var(--signal-soft)] px-2 text-[var(--signal-ink)]" : "text-[var(--fg)]"
    }`}>
      {value}
    </span>
  );
}

function VerdictCell({ label, verdict, status, lang, slot }: { label: string; verdict: WorkspaceVerdict; status?: WorkspaceStatus; lang: ContextLang; slot: number }) {
  const locked = status === "locked";
  const caption = verdict.headline.endsWith(": " + verdict.pill)
    ? verdict.headline.slice(0, -verdict.pill.length - 2) : verdict.headline;
  return (
    <div style={slotStyle(slot)} className="min-w-0 rounded-[14px] bg-[var(--surface-alt)] px-3.5 py-3 transition-colors duration-200 sm:px-4">
      <p className="flex flex-wrap items-baseline justify-between gap-2 text-[12px] font-medium text-[var(--fg-muted)]">
        <span className="truncate font-semibold text-[var(--fg)]" title={label}>{label}</span>
        {locked && <span className="shrink-0 text-[var(--positive)]">{lang === "fr" ? "Verrouillé" : "Locked"}</span>}
      </p>
      <p className="mt-1 flex flex-col gap-0.5">
        {verdict.pill && <span className="text-[22px] font-semibold tracking-tight tabular-nums text-[var(--fg)] sm:text-[26px]">{verdict.pill}</span>}
        <span className="text-[12px] text-[var(--fg-muted)]" title={caption}>{caption}</span>
      </p>
    </div>
  );
}

export function CompareModal({ open, workspaces, activeId, lang = "en", onClose, onSelect, onCreateVariant }: CompareModalProps) {
  const [leftId, setLeftId] = useState("");
  const [rightId, setRightId] = useState("");
  const [diffOnly, setDiffOnly] = useState(true);
  const mounted = usePanelPresence(open, 220);
  const closing = !open;
  const close = useEffectEvent(onClose);
  const wasOpenRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Keep valid comparable pairs intact; re-pair cleanly if a peer is added or removed.
  useLayoutEffect(() => {
    if (!open) { wasOpenRef.current = false; return; }
    const leftWs = workspaces.find((w) => w.id === leftId);
    const rightWs = workspaces.find((w) => w.id === rightId);
    const keepLeft = wasOpenRef.current;
    if (keepLeft && leftWs && (rightWs ? areComparableWorkspaces(leftWs, rightWs) : comparableWorkspaces(workspaces, leftWs).length === 0)) return;
    wasOpenRef.current = true;
    setDiffOnly(true);
    const [original, variant] = comparisonPair(workspaces, keepLeft ? (leftWs?.id ?? activeId) : activeId);
    setLeftId(original?.id ?? "");
    setRightId(variant?.id ?? "");
  }, [open, workspaces, activeId, leftId, rightId]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const pane = dialogRef.current;
    (pane?.querySelector<HTMLElement>('[role="combobox"]') ?? pane?.querySelector("button"))?.focus({ preventScroll: true });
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
  const comparablePeers = useMemo(() => (left ? comparableWorkspaces(workspaces, left) : []), [workspaces, left]);
  const right = comparablePeers.find((item) => item.id === rightId) ?? comparablePeers[0];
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
  const leftTag = left ? shortPlanLabel(left.title) : "";
  const rightTag = right ? shortPlanLabel(right.title) : "";
  return (
    <div inert={closing} className="fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button type="button" aria-hidden="true" tabIndex={-1} onClick={onClose} data-closing={closing ? "true" : "false"} className="forma-scrim forma-backdrop-scrim absolute inset-0 cursor-default" />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={fr ? "Comparer les espaces enregistrés" : "Compare saved workspaces"} data-closing={closing ? "true" : "false"} className={`forma-modal-sheet forma-glass-modal relative flex max-h-[90dvh] w-full max-w-[780px] flex-col overflow-hidden rounded-[24px] border border-[var(--line-strong)] ${closing ? "pointer-events-none" : ""}`}>
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--fg)]">{fr ? "Comparer les espaces" : "Compare workspaces"}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label={fr ? "Fermer la comparaison" : "Close compare dialog"} className="forma-press forma-ghost inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)]"><X size={16} strokeWidth={1.8} aria-hidden="true" /></button>
        </header>

        {left ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]">
              <div className="grid shrink-0 gap-3 px-4 py-3.5 sm:grid-cols-2 sm:px-5">
                <div className="min-w-0 text-[12px] font-medium text-[var(--fg-muted)]">{fr ? "Base de référence" : "Baseline"}
                  <AtelierSelect className={SELECT} ariaLabel={fr ? "Base de référence" : "Baseline"} value={left.id}
                    options={workspaces.map((item) => ({ value: item.id, label: item.title }))}
                    onChange={(next) => {
                      setLeftId(next);
                      const nextLeft = workspaces.find((item) => item.id === next);
                      const peers = nextLeft ? comparableWorkspaces(workspaces, nextLeft) : [];
                      if (!peers.some((item) => item.id === rightId)) setRightId(peers[0]?.id ?? "");
                    }} />
                </div>
                <div className="min-w-0 text-[12px] font-medium text-[var(--fg-muted)]">{fr ? "Variante comparée" : "Compared option"}
                  <AtelierSelect className={SELECT} ariaLabel={fr ? "Variante comparée" : "Compared option"} value={right?.id ?? ""}
                    disabled={comparablePeers.length === 0}
                    options={comparablePeers.map((item) => ({ value: item.id, label: item.title }))}
                    placeholder={fr ? "Aucune variante comparable" : "No comparable option"} onChange={setRightId} />
                </div>
              </div>

              {right ? (
                <>
                  {comparison?.summary && (
                    <div role="status" data-testid="compare-impact" style={slotStyle(0)}
                      className="forma-reveal mx-4 mb-3 flex flex-col gap-0.5 rounded-[14px] bg-[var(--signal-soft)] px-3.5 py-2.5 sm:mx-5 sm:px-4">
                      <span className="text-[12px] font-medium text-[var(--fg-muted)]">{leftTag} → {rightTag}</span>
                      <p className="text-[14px] font-medium tabular-nums text-[var(--signal-ink)]">{comparison.summary}</p>
                    </div>
                  )}
                  {!comparison?.tools && leftVerdict && rightVerdict ? (
                    <div className="grid shrink-0 grid-cols-1 min-[380px]:grid-cols-2 gap-2.5 px-4 pb-3.5 sm:px-5">
                      <VerdictCell label={left.title} verdict={leftVerdict} status={left.status} lang={lang} slot={0} />
                      <VerdictCell label={right.title} verdict={rightVerdict} status={right.status} lang={lang} slot={1} />
                      {delta !== null ? (
                        <div style={slotStyle(2)} className="forma-reveal min-[380px]:col-span-2 flex justify-center pt-0.5">
                          <span data-testid="compare-delta" className={`forma-mask-roll inline-flex items-center rounded-full px-4 py-1.5 text-[14px] font-semibold tabular-nums transition-colors duration-200 ${deltaToneClass(delta)}`}>
                            {rightTag} vs {leftTag}: {formatSignedDelta(delta, rightVerdict.unit)}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <CompareSplitCanvas key={left.id + ":" + right.id} left={left} right={right} lang={lang} />

                  <div className="px-4 pb-3.5 sm:px-5">
                    {visibleRows.length > 0 ? (
                      <table className="w-full table-fixed border-collapse text-[14px]">
                        <thead>
                          <tr className="text-left text-[12px] font-medium text-[var(--fg-muted)]">
                            <th className="w-[34%] pb-2 pr-3 font-medium">{fr ? "Paramètre" : "Parameter"}</th>
                            <th className="w-[33%] truncate pb-2 pr-3 font-medium" title={left.title}>{left.title}</th>
                            <th className="w-[33%] truncate pb-2 font-medium" title={right.title}>{right.title}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleRows.map((row, i) => (
                            <tr key={row.label + i} style={slotStyle(i + 2)} className="forma-reveal transition-colors duration-150">
                              <th scope="row" className="border-t border-[var(--line)] py-2 pr-3 text-left text-[14px] font-normal text-[var(--fg-muted)]"><span className="block break-words">{row.label}</span></th>
                              <td className="border-t border-[var(--line)] py-2 pr-3 align-middle"><ValuePill value={row.left} differs={row.differs} /></td>
                              <td className="border-t border-[var(--line)] py-2 align-middle"><ValuePill value={row.right} differs={row.differs} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <div className="flex flex-col items-center gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--surface-alt)] px-4 py-5 text-center">
                        <p className="text-[14px] text-[var(--fg-muted)]">
                          {!comparison || !rows.length
                            ? (fr ? "Aucune valeur comparable." : "No comparable values.")
                            : (fr ? "Aucun écart parmi les valeurs comparées." : "No differences in the values compared.")}
                        </p>
                        {diffOnly && rows.length > 0 ? (
                          <button type="button" onClick={() => setDiffOnly(false)}
                            className="forma-press forma-focus-glow inline-flex min-h-11 items-center rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-4 text-[13px] font-medium text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)]">
                            {fr ? "Afficher tous les paramètres" : "Show all parameters"}
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-10 text-center" data-testid="compare-no-peer">
                  <p className="text-[14px] font-medium text-[var(--fg)]">{fr ? `Aucune variante comparable pour « ${left.title} ».` : `No comparable plan yet for "${left.title}".`}</p>
                  <p className="max-w-[38ch] text-[12px] leading-snug text-[var(--fg-muted)]">{fr ? "Crée un Plan B pour comparer deux versions du même outil côte à côte." : "Create Plan B to compare two versions of this tool side by side."}</p>
                  {onCreateVariant && (
                    <button type="button" data-testid="compare-create-variant" onClick={() => onCreateVariant(left.id)}
                      className="forma-press mt-1 inline-flex min-h-11 items-center rounded-full bg-[var(--accent)] px-4 text-[14px] font-medium text-[var(--accent-fg)]">
                      {fr ? "Créer Plan B" : "Create Plan B"}
                    </button>
                  )}
                </div>
              )}
            </div>

            {right ? (
              <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] tabular-nums text-[var(--fg-muted)]">{differences} {fr ? (differences === 1 ? "différence" : "différences") : (differences === 1 ? "difference" : "differences")}</span>
                  {rows.length > 0 && (
                    <button type="button" aria-pressed={diffOnly} onClick={() => setDiffOnly((value) => !value)} className={`forma-press forma-ghost inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-3.5 text-[14px] font-medium transition-colors duration-200 ${diffOnly ? "bg-[var(--surface-alt)] text-[var(--fg)]" : "text-[var(--fg-muted)]"}`}>{fr ? "Différences uniquement" : "Changes only"}</button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => openWorkspace(left.id)} className="forma-press forma-ghost inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--surface-alt)] px-3.5 text-[14px] font-medium text-[var(--fg)] transition-colors duration-200 hover:bg-[var(--surface-hover)]">{fr ? `Ouvrir ${leftTag}` : `Open ${leftTag}`}<ArrowRight size={13} strokeWidth={1.8} aria-hidden="true" /></button>
                  <button type="button" onClick={() => openWorkspace(right.id)} className="forma-press forma-ghost inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--surface-alt)] px-3.5 text-[14px] font-medium text-[var(--fg)] transition-colors duration-200 hover:bg-[var(--surface-hover)]">{fr ? `Ouvrir ${rightTag}` : `Open ${rightTag}`}<ArrowRight size={13} strokeWidth={1.8} aria-hidden="true" /></button>
                </div>
              </footer>
            ) : null}
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
            <p className="text-[14px] font-medium text-[var(--fg)]">{fr ? "Rien à comparer pour l’instant" : "Nothing to compare yet"}</p>
            <p className="max-w-[36ch] text-[12px] leading-snug text-[var(--fg-muted)]">{fr ? "Enregistre deux espaces — ou duplique-en un et ajuste une hypothèse — pour les comparer côte à côte." : "Save two workspaces — or duplicate one and tweak a hypothesis — to see them side by side."}</p>
          </div>
        )}
      </div>
    </div>
  );
}
