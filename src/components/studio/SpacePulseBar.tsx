import { memo, useEffect, useMemo, useState } from "react";
import { Check, Columns2, GitBranch, Lock, LockOpen, StickyNote } from "lucide-react";
import { comparableWorkspaces } from "@/engine/workspaceComparison";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { nextForkLabel } from "@/hooks/sessionHelpers";
import { formatShortcut } from "@/utils/platformShortcut";
import { KbdHint } from "./KbdHint";
import { ModeSafetyBanner } from "./ModeSafetyBanner";

export interface SpacePulseBarProps {
  workspace: SavedWorkspace;
  workspaces: SavedWorkspace[];
  note: string;
  lang: "en" | "fr";
  streaming?: boolean;
  onSaveNote: (text: string) => void;
  onFork: () => void;
  onCompare: () => void;
  onToggleLock: () => void;
}

const BTN =
  "forma-press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-transparent px-3 py-1.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-alt)] hover:text-[var(--fg)] disabled:pointer-events-none disabled:opacity-55";

/**
 * Quiet continuity strip above an active space: keeps the decision note,
 * Plan B/C branching, sibling comparison, and Locked status within one click.
 */
export const SpacePulseBar = memo(function SpacePulseBar({
  workspace,
  workspaces,
  note,
  lang,
  streaming = false,
  onSaveNote,
  onFork,
  onCompare,
  onToggleLock,
}: SpacePulseBarProps) {
  const fr = lang === "fr";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const locked = workspace.status === "locked";
  const hasComparable = useMemo(
    () => comparableWorkspaces(workspaces, workspace).length > 0,
    [workspaces, workspace],
  );
  const forkLabel = useMemo(
    () => nextForkLabel(workspace.title, workspaces.map((w) => w.title)),
    [workspace.title, workspaces],
  );
  const forkKey = formatShortcut({ alt: true, key: "B" });
  const compareKey = formatShortcut({ alt: true, key: "C" });

  useEffect(() => {
    if (streaming) setEditing(false);
    else if (!editing) setDraft(note);
  }, [note, editing, streaming, workspace.id]);

  useEffect(() => {
    if (savedAt === null) return;
    const timer = window.setTimeout(() => setSavedAt(null), 1600);
    return () => window.clearTimeout(timer);
  }, [savedAt]);

  function commit() {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed === note) return;
    onSaveNote(trimmed);
    setSavedAt(Date.now());
  }

  return (
    <>
      <ModeSafetyBanner workspace={workspace} lang={lang} hasComparable={hasComparable} onToggleLock={onToggleLock} onCompare={onCompare} />
    <div
      data-testid="space-pulse-bar"
      aria-busy={streaming || undefined}
      className="relative z-[1] mb-3 flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-[color:var(--line)] pb-2"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {editing && !streaming ? (
          <form
            className="flex min-w-0 flex-1 items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              commit();
            }}
          >
            <input
              type="text"
              autoFocus
              maxLength={140}
              value={draft}
              data-testid="space-note-input"
              aria-label={fr ? "Note de décision" : "Decision note"}
              placeholder={fr ? "Pourquoi cet espace compte demain…" : "Note why this space matters…"}
              onChange={(e) => setDraft(e.currentTarget.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setDraft(note);
                  setEditing(false);
                }
              }}
              className="forma-focus-glow h-11 min-w-0 flex-1 rounded-lg border border-[color:var(--line-strong)] bg-[var(--surface)] px-3 text-[13px] max-sm:text-[16px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)]"
            />
          </form>
        ) : (
          <button
            type="button"
            disabled={streaming}
            data-testid="space-note-btn"
            onClick={() => {
              setDraft(note);
              setEditing(true);
            }}
            className={`${BTN} h-11 min-w-0 max-w-full`}
          >
            <StickyNote size={13} strokeWidth={1.6} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{note || (fr ? "Ajouter une note" : "Add note")}</span>
          </button>
        )}
        <span className="forma-note-proof" role="status" aria-live="polite">
          {savedAt !== null ? (
            <>
              <Check size={12} strokeWidth={2} aria-hidden="true" />
              {fr ? "Enregistré" : "Saved"}
            </>
          ) : null}
        </span>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1">
        <button type="button" disabled={streaming} data-testid="space-quick-fork" onClick={onFork}
          title={`${forkLabel} (${forkKey})`} aria-keyshortcuts="Alt+B" className={BTN}>
          <GitBranch size={13} strokeWidth={1.6} aria-hidden="true" />
          <span>{forkLabel}</span>
          <KbdHint shortcut={{ alt: true, key: "B" }} />
        </button>
        {hasComparable ? (
          <button type="button" disabled={streaming} data-testid="space-quick-compare" onClick={onCompare}
            title={`${fr ? "Comparer" : "Compare"} (${compareKey})`} aria-keyshortcuts="Alt+C" className={BTN}>
            <Columns2 size={13} strokeWidth={1.6} aria-hidden="true" />
            <span>{fr ? "Comparer" : "Compare"}</span>
            <KbdHint shortcut={{ alt: true, key: "C" }} />
          </button>
        ) : null}
        <button
          type="button"
          disabled={streaming}
          data-testid="space-quick-lock"
          aria-pressed={locked}
          title={locked
            ? (fr ? "Déverrouiller · autoriser les modifications" : "Unlock · allow edits")
            : (fr ? "Verrouiller · protège des modifications accidentelles" : "Lock · protects against accidental edits")}
          onClick={onToggleLock}
          className={`${BTN} ${locked ? "border-[color:var(--line-strong)] bg-[var(--surface-alt)] text-[var(--fg)]" : ""}`}
        >
          {locked ? <Lock size={13} strokeWidth={1.7} aria-hidden="true" /> : <LockOpen size={13} strokeWidth={1.6} aria-hidden="true" />}
          <span>{locked ? (fr ? "Verrouillé" : "Locked") : (fr ? "Verrouiller" : "Lock")}</span>
        </button>
      </div>
    </div>
    </>
  );
});
