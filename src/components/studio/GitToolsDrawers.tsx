import { ExternalLink, FolderPlus, Loader2, Lock, RotateCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { GitHubIcon } from "./GitBrandIcons";
import type { GitHubConnectionStatus, GitHubUserRepo } from "@/engine/gitBridgeClient";
import type { LocalGitRepo } from "@/engine/gitDiscoveryClient";

const SOFT = "forma-press forma-focus-glow shrink-0 cursor-pointer rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--fg)] transition-colors duration-150 hover:bg-[var(--surface-hover)] disabled:opacity-40";
const PRIMARY = "forma-press forma-focus-glow inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-3 text-[12px] font-medium text-[var(--accent-fg)] transition-opacity duration-150 disabled:cursor-not-allowed disabled:opacity-40";
const PANEL = "gt-anim-panel mx-2 mb-1.5 flex flex-col gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface-alt)] p-2.5";
const ROW = "forma-focus-glow flex h-8 min-w-0 flex-1 items-center rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] px-2.5";
const INPUT = "w-full min-w-0 border-0 bg-transparent text-[12.5px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)]";
const NOTE = "min-w-0 text-[11.5px] leading-snug text-[var(--fg-muted)]";
const REPO_ROW = "gt-repo-row forma-focus-glow flex min-h-[30px] items-center justify-between gap-2 rounded-[8px] px-2 text-left text-[12px] text-[var(--fg)] hover:bg-[var(--surface-hover)]";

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
}

export function GitHubDrawer({
  active, fr, gh, repos, busy, error, device, showManual, manualName,
  onManualChange, onToggleManual, onOneClickConnect, onSwitchAccount, onManualSubmit, onDisconnect, onPickRepo,
}: GitHubDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const viewKey = gh?.connected ? "connected" : device ? "device" : "signin";
  useSmoothHeight(panelRef, `${active}:${viewKey}:${repos.length}:${showManual}:${Boolean(error)}`);
  useEffect(() => {
    if (active && showManual && !gh?.connected) {
      const id = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 120);
      return () => window.clearTimeout(id);
    }
  }, [active, showManual, gh?.connected]);

  return (
    <div ref={panelRef} className={PANEL} data-testid={active ? "git-tools-github-panel" : undefined}>
      <div key={viewKey} className="gt-view-swap flex flex-col gap-2">
        {gh?.connected ? (
          <>
            <div className="flex items-center justify-between gap-1.5">
              <span className="min-w-0 truncate text-[12.5px] font-medium text-[var(--fg)]">{gh.username ? `@${gh.username}` : gh.defaultRepo}</span>
              <div className="flex shrink-0 items-center gap-1">
                <button type="button" data-testid="github-switch-account" disabled={!active || busy} onClick={onSwitchAccount} className={SOFT}>{fr ? "Changer" : "Switch"}</button>
                <button type="button" disabled={!active || busy} onClick={onDisconnect} className={SOFT}>{fr ? "Déconnecter" : "Disconnect"}</button>
              </div>
            </div>
            {repos.length > 0 && (
              <div className="flex max-h-[188px] flex-col gap-0.5 overflow-y-auto" role="listbox" aria-label={fr ? "Vos dépôts GitHub" : "Your GitHub repos"}>
                {repos.map((repo) => (
                  <button key={repo.fullName} type="button" role="option" aria-selected={gh.defaultRepo === repo.fullName} disabled={!active || busy}
                    onClick={() => onPickRepo(repo)} className={`${REPO_ROW}${gh.defaultRepo === repo.fullName ? " bg-[var(--surface-hover)] font-medium" : ""}`}>
                    <span className="flex min-w-0 items-center gap-1.5 truncate">
                      {repo.isPrivate && <Lock size={11} strokeWidth={2} className="shrink-0 text-[var(--fg)] opacity-65" aria-hidden="true" />}
                      <span className="truncate">{repo.fullName}</span>
                    </span>
                    <span className="num shrink-0 text-[11px] text-[var(--fg)] opacity-75">★ {repo.stars}</span>
                  </button>
                ))}
              </div>
            )}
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
        ) : (
          <>
            <button type="button" data-testid="github-oneclick-connect" disabled={!active || busy} onClick={onOneClickConnect} className={`${PRIMARY} w-full`}>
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
                className="forma-press forma-focus-glow self-start rounded text-[11.5px] text-[var(--fg)] opacity-75 transition-opacity hover:opacity-100">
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
}

export function GitLocalDrawer({
  active, fr, connected, unavailable, repos, loading, error, onRefresh, onSelectRepo, onSelectCustomPath, onDisconnect,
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
        <span className={NOTE}>{fr ? "Git local disponible uniquement en mode local." : "Local Git is available only when running locally."}</span>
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
            <div className="flex max-h-[188px] flex-col gap-0.5 overflow-y-auto" role="listbox" aria-label={fr ? "Dépôts Git du PC" : "Local Git repos"}>
              {repos.map((repo) => (
                <button key={repo.path} type="button" role="option" aria-selected={repo.active && connected} disabled={!active}
                  title={repo.displayPath} onClick={() => onSelectRepo(repo)}
                  className={`${REPO_ROW}${repo.active && connected ? " bg-[var(--surface-hover)] font-medium" : ""}`}>
                  <span className="min-w-0 truncate">{repo.name}</span>
                  <span className="gt-git-branch shrink-0">
                    {repo.branch}{repo.dirtyCount > 0 ? ` · ${repo.dirtyCount}` : ""}
                  </span>
                </button>
              ))}
            </div>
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
          <div className="gt-git-actions">
            <button type="button" data-testid="git-add-folder" disabled={!active} onClick={() => setAdding((v) => !v)} className="gt-action-btn forma-focus-glow">
              <FolderPlus size={12.5} strokeWidth={2} aria-hidden="true" />
              <span>{adding ? (fr ? "Annuler" : "Cancel") : (fr ? "Autre dossier" : "Other folder")}</span>
            </button>
            <button type="button" data-testid="git-refresh-repos" disabled={!active || loading} onClick={onRefresh} className="gt-action-btn forma-focus-glow">
              <RotateCw size={12} strokeWidth={2} className={loading ? "animate-spin" : undefined} aria-hidden="true" />
              <span>{fr ? "Actualiser" : "Refresh"}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
