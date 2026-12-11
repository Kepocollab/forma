export interface QuickJumpWorkspace {
  id: string;
  title: string;
  verdict?: string;
}

export interface QuickJumpStripProps {
  savedWorkspaces: ReadonlyArray<QuickJumpWorkspace>;
  onSelectWorkspace: (id: string) => void;
}

/**
 * Quiet ⌘K quick-jump row: one scrollable line of saved-workspace pills
 * tucked above the expanded capsule. Selecting a pill jumps straight to
 * that workspace; the capsule retract is owned by `CommandDock`.
 */
export function QuickJumpStrip({ savedWorkspaces, onSelectWorkspace }: QuickJumpStripProps) {
  if (savedWorkspaces.length < 2) return null;
  return (
    <div
      data-testid="forma-quick-jump"
      role="group"
      aria-label="Jump to saved workspace"
      className="forma-scroll-x w-full overflow-x-auto overscroll-contain"
    >
      <div className="flex w-max min-w-full items-center gap-1 px-0.5 py-0.5">
        {savedWorkspaces.map((workspace) => {
          const label = workspace.title.trim().length > 0 ? workspace.title : workspace.id;
          return (
            <button
              key={workspace.id}
              type="button"
              onClick={() => onSelectWorkspace(workspace.id)}
              className="forma-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface-alt)] px-2.5 text-[13px] font-medium tracking-[-0.005em] text-[var(--fg-muted)] hover:border-[var(--line-strong)] hover:bg-[var(--surface)] hover:text-[var(--fg)]"
            >
              <span className="max-w-[180px] truncate text-[var(--fg)]">{label}</span>
              {workspace.verdict ? (
                <span className="max-w-[140px] truncate text-[12px] tabular-nums text-[var(--fg-muted)]">
                  {workspace.verdict}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
