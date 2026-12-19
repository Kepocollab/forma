import { ExternalLink, FolderPlus, Loader2, Lock, RotateCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { GitHubIcon } from "./GitBrandIcons";
import type { GitHubConnectionStatus, GitHubUserRepo } from "@/engine/gitBridgeClient";
import type { LocalGitRepo } from "@/engine/gitDiscoveryClient";

const SOFT = "forma-press forma-focus-glow inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-3 text-[12px] font-medium text-[var(--fg)] transition-colors duration-150 hover:bg-[var(--surface-hover)] disabled:opacity-40";
const PRIMARY = "forma-press forma-focus-glow inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[12px] font-medium text-[var(--accent-fg)] transition-opacity duration-150 disabled:cursor-not-allowed disabled:opacity-40";
const PANEL = "gt-anim-panel mx-1.5 mt-2 mb-2.5 flex flex-col gap-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface-alt)] p-3";
const ROW = "forma-field-flat flex h-8 min-w-0 flex-1 items-center rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] px-2.5 transition-colors duration-150";
const INPUT = "w-full min-w-0 border-0 bg-transparent text-[12.5px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)]";
const NOTE = "min-w-0 text-[12px] leading-snug text-[var(--fg-muted)]";
const REPO_ROW = "gt-repo-row forma-focus-glow flex min-h-[34px] items-center justify-between gap-3 rounded-[8px] px-2.5 text-left text-[12.5px] text-[var(--fg)]";

function RovingGroup({
  active, selector, className, role, ariaLabel, children,
}: {
  active: boolean; selector: string; className: string; role?: "listbox"; ariaLabel?: string; children: ReactNode;
}) {
  const roving = useRovingHighlight(selector);
  const { clear } = roving;
  useLayoutEffect(() => { if (!active) clear(); }, [active, clear]);
  return (
    <div
      ref={roving.containerRef}
      role={role}
      aria-label={ariaLabel}
      className={`forma-roving-host ${className}`}
      onPointerMove={roving.onPointerMove}
      onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture}
      onBlurCapture={roving.onBlurCapture}
    >
      <RovingPill style={roving.pillStyle} className="gt-roving-pill" />
      {children}
    </div>
  );
}

const prefersReduced = (): boolean => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** Smoothly morphs container height via WAAPI whenever drawer view/list content changes. */
function useSmoothHeight(ref: RefObject<HTMLDivElement | null>, depKey: string): void {
  const prevH = useRef<number | null>(null);
  const animRef = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const nextH = el.scrollHeight;
    const fromH = prevH.current;
    prevH.current = nextH;
    if (fromH === null || Math.abs(fromH - nextH) < 2 || prefersReduced() || typeof el.animate !== "function") return;
    animRef.current?.cancel();
    animRef.current = el.animate(
      [{ height: `${fromH}px` }, { height: `${nextH}px` }],
      { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }, [ref, depKey]);
}

export interface DeviceFlowState { readonly userCode: string; readonly verificationUri: string; }

export interface GitHubDrawerProps {
  readonly active: boolean;
  readonly fr: boolean;
  readonly gh: GitHubConnectionStatus | null;
  readonly demoActive: boolean;
  readonly repos: readonly GitHubUserRepo[];
  readonly busy: boolean;
  readonly error: string | null;
  readonly device: DeviceFlowState | null;
  readonly showManual: boolean;
  readonly manualName: string;
  readonly onManualChange: (v: string) => void;
  readonly onToggleManual: () => void;
  readonly onOneClickConnect: () => void;
  readonly onSwitchAccount: () => void;
  readonly onManualSubmit: () => void;
  readonly onDisconnect: () => void;
  readonly onPickRepo: (repo: GitHubUserRepo) => void;
  readonly onTryDemo: (el: HTMLElement | null) => void;
  readonly onOpenDemoRepo: (repoName: string, el: HTMLElement | null) => void;
  readonly onExitDemo: () => void;
}

const DEMO_GH_REPOS = [
  { name: "portfolio-site", meta: "2 PR · ★ 42" },
  { name: "budget-cli", meta: "1 issue · ★ 7" },
  { name: "design-tokens", meta: "1 review · ★ 118" },
] as const;

export function GitHubDrawer({
  active, fr, gh, demoActive, repos, busy, error, device, showManual, manualName,
  onManualChange, onToggleManual, onOneClickConnect, onSwitchAccount, onManualSubmit, onDisconnect, onPickRepo,
  onTryDemo, onOpenDemoRepo, onExitDemo,
}: GitHubDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const viewKey = gh?.connected ? "connected" : demoActive ? "demo" : device ? "device" : "signin";
  useSmoothHeight(panelRef, `${active}:${viewKey}:${repos.length}:${showManual}:${Boolean(error)}`);
  useEffect(() => {
    if (active && showManual && !gh?.connected) {
      const id = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 120);
      return () => window.clearTimeout(id);
    }
  }, [active, showManual, gh?.connected]);

  return (
    <div ref={panelRef} className={PANEL} data-testid={active ? "git-tools-github-panel" : undefined}>
      <div key={viewKey} className="gt-view-swap flex flex-col gap-2.5">
        {gh?.connected ? (
          <>
            {repos.length > 0 ? (
              <RovingGroup active={active} selector=".gt-repo-row:not(:disabled)" role="listbox" ariaLabel={fr ? "Vos dépôts GitHub" : "Your GitHub repos"} className="flex max-h-[196px] flex-col gap-1 overflow-y-auto">
                {repos.map((repo) => (
                  <button key={repo.fullName} type="button" role="option" aria-selected={gh.defaultRepo === repo.fullName} disabled={!active || busy}
                    onClick={() => onPickRepo(repo)} className={`${REPO_ROW}${gh.defaultRepo === repo.fullName ? " gt-repo-selected font-medium" : ""}`}>
                    <span className="flex min-w-0 items-center gap-2 truncate">
                      {repo.isPrivate && <Lock size={12} strokeWidth={1.9} className="shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />}
                      <span className="truncate">{repo.fullName}</span>
                    </span>
                    <span className="num shrink-0 text-[12px] text-[var(--fg-muted)]">★ {repo.stars}</span>
                  </button>
                ))}
              </RovingGroup>
            ) : (
              <span className="px-2.5 text-[12.5px] font-medium text-[var(--fg)]">{gh.username ? `@${gh.username}` : gh.defaultRepo}</span>
            )}
            <RovingGroup active={active} selector=".gt-action-btn:not(:disabled)" className="gt-git-actions">
              <button type="button" data-testid="github-switch-account" disabled={!active || busy} onClick={onSwitchAccount} className="gt-action-btn forma-focus-glow">{fr ? "Changer" : "Switch"}</button>
              <button type="button" disabled={!active || busy} onClick={onDisconnect} className="gt-action-btn forma-focus-glow">{fr ? "Déconnecter" : "Disconnect"}</button>
            </RovingGroup>
          </>
        ) : device ? (
          <div className="flex items-center justify-between gap-2 rounded-[9px] border border-[var(--line-strong)] bg-[var(--surface)] px-2.5 py-1.5">
            <code className="num text-[13px] font-semibold tracking-wider text-[var(--fg)]">{device.userCode}</code>
            <a href={device.verificationUri} target="_blank" rel="noopener noreferrer"
              onClick={() => { void navigator.clipboard?.writeText(device.userCode).catch(() => {}); }}
              className={PRIMARY}>
              <span>{fr ? "Autoriser" : "Authorize"}</span>
              <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
            </a>
          </div>
        ) : demoActive ? (
          <>
            <RovingGroup active={active} selector=".gt-repo-row:not(:disabled)" role="listbox" ariaLabel={fr ? "Dépôts de démo" : "Sample repositories"} className="flex flex-col gap-1">
              {DEMO_GH_REPOS.map((repo) => (
                <button key={repo.name} type="button" role="option" aria-selected={false} disabled={!active}
                  onClick={(e) => onOpenDemoRepo(repo.name, e.currentTarget)} className={REPO_ROW}>
                  <span className="truncate">{repo.name}</span>
                  <span className="num shrink-0 text-[12px] text-[var(--fg-muted)]">{repo.meta}</span>
                </button>
              ))}
            </RovingGroup>
            <RovingGroup active={active} selector=".gt-action-btn:not(:disabled)" className="gt-git-actions">
              <button type="button" data-testid="github-demo-open" disabled={!active} onClick={(e) => onOpenDemoRepo("portfolio-site", e.currentTarget)} className="gt-action-btn forma-focus-glow">{fr ? "Ouvrir PR & issues" : "Open PRs & issues"}</button>
              <button type="button" data-testid="github-demo-exit" disabled={!active} onClick={onExitDemo} className="gt-action-btn forma-focus-glow">{fr ? "Quitter" : "Exit"}</button>
            </RovingGroup>
          </>
        ) : (
          <>
            <button type="button" data-testid="github-demo-btn" disabled={!active || busy} onClick={(e) => onTryDemo(e.currentTarget)} className={`${PRIMARY} w-full`}>
              <span>{fr ? "Essayer avec des données démo" : "Try with demo data"}</span>
            </button>
            <button type="button" data-testid="github-oneclick-connect" disabled={!active || busy} onClick={onOneClickConnect} className={`${SOFT} h-8 w-full gap-1.5`}>
              {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <GitHubIcon size={15} />}
              <span>{busy ? (fr ? "Connexion…" : "Connecting…") : (fr ? "Se connecter avec GitHub" : "Sign in with GitHub")}</span>
            </button>
            <div className="gt-sub-drawer" data-open={showManual ? "true" : "false"} aria-hidden={!showManual} inert={!showManual ? true : undefined}>
              <div className="gt-sub-inner">
                <form className="flex items-center gap-1.5 pt-0.5" onSubmit={(e) => { e.preventDefault(); onManualSubmit(); }}>
                  <label className={ROW}>
                    <input ref={inputRef} value={manualName} disabled={!active || !showManual} onChange={(e) => onManualChange(e.target.value)} autoComplete="off" spellCheck={false}
                      placeholder={fr ? "Pseudo ou owner/repo…" : "Username or owner/repo…"} aria-label={fr ? "Pseudo GitHub ou dépôt" : "GitHub username or repo"} className={INPUT} />
                  </label>
                  <button type="submit" disabled={!active || busy || !manualName.trim()} className={PRIMARY}>{fr ? "Valider" : "Save"}</button>
                </form>
              </div>
            </div>
            {!showManual && (
              <button type="button" disabled={!active || busy} onClick={onToggleManual}
                className="forma-press forma-focus-glow self-start rounded px-0.5 text-[12px] text-[var(--fg-muted)] transition-colors hover:text-[var(--fg)]">
                {fr ? "Autre compte / dépôt public" : "Other account / public repo"}
              </button>
            )}
          </>
        )}
      </div>
      {error && <span role="alert" className={NOTE}>{error}</span>}
    </div>
  );
}

export interface GitLocalDrawerProps {
  readonly active: boolean;
  readonly fr: boolean;
  readonly connected: boolean;
  readonly unavailable: boolean;
  readonly repos: readonly LocalGitRepo[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRefresh: () => void;
  readonly onSelectRepo: (repo: LocalGitRepo) => void;
  readonly onSelectCustomPath: (path: string) => void;
  readonly onDisconnect: () => void;
  readonly onTryDemo: (el: HTMLElement | null) => void;
  readonly onOpenDemoGit: (el: HTMLElement | null) => void;
}

export function GitLocalDrawer({
  active, fr, connected, unavailable, repos, loading, error, onRefresh, onSelectRepo, onSelectCustomPath, onDisconnect, onTryDemo, onOpenDemoGit,
}: GitLocalDrawerProps) {
  const [adding, setAdding] = useState(false);
  const [customPath, setCustomPath] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<HTMLInputElement>(null);
  useSmoothHeight(panelRef, `${active}:${unavailable}:${repos.length}:${connected}:${adding}:${Boolean(error)}`);
  useEffect(() => {
    if (active && adding) {
      const id = window.setTimeout(() => pathRef.current?.focus({ preventScroll: true }), 120);
      return () => window.clearTimeout(id);
    }
  }, [active, adding]);

  return (
    <div ref={panelRef} className={PANEL} data-testid={active ? "git-tools-git-panel" : undefined}>
      {unavailable ? (
        connected ? (
          <>
            <button type="button" disabled={!active} onClick={(e) => onOpenDemoGit(e.currentTarget)} className={`${REPO_ROW} gt-repo-selected w-full font-medium`}>
              <span className="truncate">portfolio-site</span>
              <span className="gt-git-branch shrink-0">main · 2</span>
            </button>
            <RovingGroup active={active} selector=".gt-action-btn:not(:disabled)" className="gt-git-actions">
              <button type="button" data-testid="git-demo-open" disabled={!active} onClick={(e) => onOpenDemoGit(e.currentTarget)} className="gt-action-btn forma-focus-glow">{fr ? "Ouvrir Commit Box" : "Open Commit Box"}</button>
              <button type="button" disabled={!active} onClick={onDisconnect} className="gt-action-btn forma-focus-glow">{fr ? "Quitter" : "Exit"}</button>
            </RovingGroup>
          </>
        ) : (
          <button type="button" data-testid="git-demo-btn" disabled={!active} onClick={(e) => onTryDemo(e.currentTarget)} className={`${PRIMARY} w-full`}>
            <span>{fr ? "Essayer avec des données démo" : "Try with demo data"}</span>
          </button>
        )
      ) : (
        <>
          <div className="gt-git-head">
            <strong className="gt-git-repo">
              {loading && repos.length === 0
                ? (fr ? "Recherche…" : "Scanning…")
                : fr ? `${repos.length} ${repos.length > 1 ? "dépôts" : "dépôt"}` : `${repos.length} ${repos.length === 1 ? "repo" : "repos"}`}
            </strong>
            {connected && (
              <button type="button" disabled={!active} onClick={onDisconnect} className={SOFT}>{fr ? "Déconnecter" : "Disconnect"}</button>
            )}
          </div>
          {repos.length > 0 ? (
            <RovingGroup active={active} selector=".gt-repo-row:not(:disabled)" role="listbox" ariaLabel={fr ? "Dépôts Git du PC" : "Local Git repos"} className="flex max-h-[196px] flex-col gap-1 overflow-y-auto">
              {repos.map((repo) => (
                <button key={repo.path} type="button" role="option" aria-selected={repo.active && connected} disabled={!active}
                  title={repo.displayPath} onClick={() => onSelectRepo(repo)}
                  className={`${REPO_ROW}${repo.active && connected ? " gt-repo-selected font-medium" : ""}`}>
                  <span className="min-w-0 truncate">{repo.name}</span>
                  <span className="gt-git-branch shrink-0">
                    {repo.branch}{repo.dirtyCount > 0 ? ` · ${repo.dirtyCount}` : ""}
                  </span>
                </button>
              ))}
            </RovingGroup>
          ) : !loading ? (
            <span className={NOTE}>{fr ? "Aucun dépôt Git détecté sur le PC." : "No local Git repository found."}</span>
          ) : null}
          <div className="gt-sub-drawer" data-open={adding ? "true" : "false"} aria-hidden={!adding} inert={!adding ? true : undefined}>
            <div className="gt-sub-inner">
              <form className="flex items-center gap-1.5 pb-1" onSubmit={(e) => { e.preventDefault(); if (customPath.trim()) { onSelectCustomPath(customPath.trim()); setCustomPath(""); setAdding(false); } }}>
                <label className={ROW}>
                  <input ref={pathRef} value={customPath} disabled={!active || !adding} onChange={(e) => setCustomPath(e.target.value)} autoComplete="off" spellCheck={false}
                    placeholder={fr ? "~/mon-projet…" : "~/my-project…"} aria-label={fr ? "Chemin du dépôt Git" : "Git folder path"} className={INPUT} />
                </label>
                <button type="submit" disabled={!active || !customPath.trim()} className={PRIMARY}>{fr ? "OK" : "Add"}</button>
              </form>
            </div>
          </div>
          {error && <span role="alert" className={NOTE}>{error}</span>}
          <RovingGroup active={active} selector=".gt-action-btn:not(:disabled)" className="gt-git-actions">
            <button type="button" data-testid="git-add-folder" disabled={!active} onClick={() => setAdding((v) => !v)} className="gt-action-btn forma-focus-glow">
              <FolderPlus size={12.5} strokeWidth={2} aria-hidden="true" />
              <span>{adding ? (fr ? "Annuler" : "Cancel") : (fr ? "Autre dossier" : "Other folder")}</span>
            </button>
            <button type="button" data-testid="git-refresh-repos" disabled={!active || loading} onClick={onRefresh} className="gt-action-btn forma-focus-glow">
              <RotateCw size={12} strokeWidth={2} className={loading ? "animate-spin" : undefined} aria-hidden="true" />
              <span>{fr ? "Actualiser" : "Refresh"}</span>
            </button>
          </RovingGroup>
        </>
      )}
    </div>
  );
}
