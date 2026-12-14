import { Columns2, GitBranch, Lock, LockOpen } from "lucide-react";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import type { ContextLang } from "@/context/types";

export interface ModeSafetyBannerProps {
  workspace: SavedWorkspace;
  lang: ContextLang;
  hasComparable: boolean;
  onToggleLock: () => void;
  onCompare: () => void;
}

/** A Plan B fork keeps its origin intact; the title suffix is the durable local trace. */
export function isPlanBWorkspace(workspace: SavedWorkspace | undefined): boolean {
  if (!workspace) return false;
  if (/\(Plan [A-Z]\)/i.test(workspace.title)) return true;
  return "forkedFrom" in workspace && Boolean(workspace.forkedFrom);
}

const ACTION =
  "forma-mode-banner-action forma-press hover:bg-[var(--surface-hover)] hover:border-[var(--control-edge)]";

/** Calm atelier bars: read-only protection and Plan B simulation are never silent traps. */
export function ModeSafetyBanner({ workspace, lang, hasComparable, onToggleLock, onCompare }: ModeSafetyBannerProps) {
  const fr = lang === "fr";
  const locked = workspace.status === "locked";
  const planB = isPlanBWorkspace(workspace);
  return (
    <>
      <div
        className="forma-mode-banner"
        data-tone="locked"
        data-open={locked ? "true" : "false"}
        data-testid="mode-safety-locked"
        aria-hidden={!locked}
        inert={!locked}
      >
        <div className="forma-mode-banner-clip">
          <div className="forma-mode-banner-body">
            <Lock size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0" />
            <p className="min-w-0 flex-1">
              {fr ? "Mode lecture seule · Protégé contre les modifications accidentelles" : "Read-only mode · Protected from accidental edits"}
            </p>
            <button type="button" className={ACTION} onClick={onToggleLock}>
              <LockOpen size={13} strokeWidth={1.7} aria-hidden="true" />
              <span>{fr ? "Déverrouiller" : "Unlock"}</span>
            </button>
          </div>
        </div>
      </div>
      <div
        className="forma-mode-banner"
        data-tone="plan-b"
        data-open={planB ? "true" : "false"}
        data-testid="mode-safety-plan-b"
        aria-hidden={!planB}
        inert={!planB}
      >
        <div className="forma-mode-banner-clip">
          <div className="forma-mode-banner-body">
            <GitBranch size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0" />
            <p className="min-w-0 flex-1">
              {fr ? "Simulation Plan B · Votre espace d'origine reste intact" : "Plan B simulation · Your original space stays untouched"}
            </p>
            {hasComparable ? (
              <button type="button" className={ACTION} onClick={onCompare}>
                <Columns2 size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>{fr ? "Comparer à l'original" : "Compare with original"}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}
