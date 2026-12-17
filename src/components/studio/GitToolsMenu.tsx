import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/gitMenu.css";
import { GitIcon, GitHubIcon } from "./GitBrandIcons";
import { Popup } from "./Popup";
import { link, unlink, useLinks } from "@/connectors/demo/links";
import { configureMonidKey, fetchMonidStatus, setMonidEnabled, type MonidStatus } from "@/engine/monidClient";
import {
  configureGitHubConnection, disconnectGitHubConnection, fetchGitHubStatus, fetchGitHubUserRepos, fetchGitStatus,
  type GitHubConnectionStatus, type GitHubUserRepo, type GitStatusPayload,
} from "@/engine/gitBridgeClient";

export interface GitToolsMenuProps {
  onBeforeOpen?: () => void;
  lang?: "fr" | "en";
}

const GIT_TOOLS = [
  { id: "github", label: "GitHub", Icon: GitHubIcon, ink: true },
  { id: "git", label: "Git", Icon: GitIcon, ink: false },
] as const;
const SOFT = "forma-press forma-focus-glow shrink-0 cursor-pointer rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--fg)] disabled:opacity-40";
const PRIMARY = "forma-press forma-focus-glow h-8 shrink-0 cursor-pointer rounded-full bg-[var(--accent)] px-3 text-[12px] font-medium text-[var(--accent-fg)] disabled:cursor-not-allowed disabled:opacity-40";
const PANEL = "mx-2 mb-1.5 flex flex-col gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface-alt)] p-2.5";
const ROW = "forma-focus-glow flex h-8 min-w-0 flex-1 items-center rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] px-2.5";
const INPUT = "w-full min-w-0 border-0 bg-transparent text-[12.5px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)]";
const NOTE = "min-w-0 text-[11.5px] leading-snug text-[var(--fg-muted)]";
const REPO_ROW = "forma-press forma-focus-glow flex min-h-[30px] items-center justify-between gap-2 rounded-[8px] px-2 text-left text-[12px] text-[var(--fg)] hover:bg-[var(--surface-hover)]";

export function GitToolsMenu({ onBeforeOpen, lang = "fr" }: GitToolsMenuProps) {
  const [open, setOpen] = useState(false);
  const [activePanel, setActivePanel] = useState<"monid" | "github" | "git" | null>(null);
  const [monid, setMonid] = useState<MonidStatus | "offline" | null>(null);
  const [monidKey, setMonidKey] = useState("");
  const [monidBusy, setMonidBusy] = useState(false);
  const [monidError, setMonidError] = useState(false);
  const [gh, setGh] = useState<GitHubConnectionStatus | null>(null);
  const [ghRepos, setGhRepos] = useState<readonly GitHubUserRepo[]>([]);
  const [ghName, setGhName] = useState("");
  const [ghBusy, setGhBusy] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);
  const [git, setGit] = useState<GitStatusPayload | null>(null);
  const links = useLinks();
  const fr = lang !== "en";
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const roving = useRovingHighlight(".fs-item");
  const { clear: clearRoving } = roving;

  useLayoutEffect(() => { if (!open) clearRoving(); }, [open, clearRoving]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const load = (force: boolean) => { fetchMonidStatus(undefined, force).then((s) => { if (alive) setMonid(s); }).catch(() => { if (alive) setMonid("offline"); }); };
    load(false);
    const onStatus = (e: Event) => { const detail = (e as CustomEvent<MonidStatus>).detail; if (detail) { if (alive) setMonid(detail); } else load(true); };
    window.addEventListener("forma:monid-status-changed", onStatus);
    return () => { alive = false; window.removeEventListener("forma:monid-status-changed", onStatus); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const ac = new AbortController();
    fetchGitHubStatus(ac.signal).then((s) => { if (!alive || !s) return; setGh(s); if (s.connected) link("github"); else unlink("github"); }).catch(() => {});
    fetchGitStatus(ac.signal).then((s) => { if (alive) setGit(s); }).catch(() => {});
    const onStatus = (e: Event) => {
      const detail = (e as CustomEvent<GitHubConnectionStatus>).detail;
      if (alive && detail) { setGh(detail); if (detail.connected) link("github"); else unlink("github"); }
    };
    window.addEventListener("forma:github-status-changed", onStatus);
    return () => { alive = false; ac.abort(); window.removeEventListener("forma:github-status-changed", onStatus); };
  }, [open]);

  useEffect(() => {
    if (!open || gh === null || !gh.connected) { setGhRepos([]); return; }
    let alive = true;
    fetchGitHubUserRepos(gh.username || undefined).then((repos) => { if (alive && repos) setGhRepos(repos); }).catch(() => {});
    return () => { alive = false; };
  }, [open, gh]);

  const monidStatus = monid !== null && monid !== "offline" ? monid : null;
  const monidReady = monidStatus?.configured ? monidStatus : null;
  const monidLabel = monid === null ? (fr ? "Vérification…" : "Checking…")
    : monid === "offline" || !monid.ok ? (fr ? "Hors ligne" : "Offline")
    : monid.configured ? `${fr ? "Prêt" : "Ready"} · ${monid.remaining}/${monid.dailyLimit}`
    : (fr ? "Inactif" : "Inactive");
  const runMonid = async (action: () => Promise<MonidStatus>) => {
    if (monidBusy) return;
    setMonidBusy(true); setMonidError(false);
    try { setMonid(await action()); setMonidKey(""); } catch { setMonidError(true); } finally { setMonidBusy(false); }
  };
  const monidAction = monidReady
    ? { label: fr ? "Désactiver" : "Disable", run: () => void runMonid(() => setMonidEnabled(false)) }
    : monidStatus?.hasEnvKey ? { label: fr ? "Réactiver .env" : "Use .env key", run: () => void runMonid(() => setMonidEnabled(true)) } : null;

  const connectGitHub = async (value?: string) => {
    const target = (value ?? ghName).trim();
    if (ghBusy || !target) return;
    setGhBusy(true); setGhError(null);
    try {
      const status = await configureGitHubConnection({ username: target });
      if (status === null) { setGhError(fr ? "Connexion refusée ou moteur injoignable." : "Connection rejected or engine offline."); return; }
      setGh(status); link("github"); setGhName("");
    } finally { setGhBusy(false); }
  };
  const disconnectGitHub = async () => {
    if (ghBusy) return;
    setGhBusy(true);
    try { const status = await disconnectGitHubConnection(); if (status !== null) setGh(status); unlink("github"); setGhRepos([]); setGhName(""); } finally { setGhBusy(false); }
  };
  const pickGitHubRepo = async (repo: GitHubUserRepo) => {
    if (ghBusy) return;
    setGhBusy(true);
    try { const status = await configureGitHubConnection({ defaultRepo: repo.fullName }); if (status !== null) setGh(status); } finally { setGhBusy(false); }
  };

  const closeMenu = () => { setOpen(false); setActivePanel(null); setMonidKey(""); setMonidError(false); setGhError(null); };
  const togglePanel = (id: "monid" | "github" | "git") => setActivePanel((prev) => (prev === id ? null : id));
  const toggle = () => { if (!open) { onBeforeOpen?.(); setOpen(true); } else closeMenu(); };

  return (
    <div className="gt-menu-wrap">
      <button ref={triggerRef} type="button" className="gt-trigger forma-press forma-focus-glow" data-testid="git-tools-trigger"
        aria-label="Git & GitHub" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={toggle}
        onKeyDown={(e) => { if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); onBeforeOpen?.(); setOpen(true); } }}>
        <span className="gt-cluster" aria-hidden="true">
          <img src="/monid-logo.png" alt="" width={18} height={18} className="gt-icon-monid" />
          <GitHubIcon size={19} className="gt-icon-github" />
          <GitIcon size={19} className="gt-icon-git" />
        </span>
      </button>

      <Popup open={open} anchor={triggerRef} close={closeMenu} align="end" kind="menu" label="Git & GitHub" id={menuId} testId="git-tools-popover">
        <div className="fs-menu forma-roving-host gt-menu-list" role="menu" aria-label="Git & GitHub" ref={roving.containerRef}
          onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave} onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
          <RovingPill style={roving.pillStyle} />
          <div className="fs-menu-page">
            <button type="button" role="menuitem" className="fs-item gt-item forma-press text-[14px]" data-testid="git-tools-monid" aria-expanded={activePanel === "monid"} onClick={() => togglePanel("monid")}>
              <span className="gt-item-icon"><img src="/monid-logo.png" alt="Monid" width={20} height={20} className="gt-item-monid-logo block h-5 w-5 rounded-[4px] object-contain" /></span>
              <span>Monid</span>
              <span className="cc-item-sub gt-monid-status" data-on={monidReady ? "" : undefined}>{monidLabel}</span>
            </button>
            <div className="gt-drawer-wrap" data-open={activePanel === "monid" ? "true" : "false"} aria-hidden={activePanel !== "monid"} inert={activePanel !== "monid" ? true : undefined}>
              <div className="gt-drawer-inner">
                <div className={`${PANEL} gt-monid-drawer`} data-testid={activePanel === "monid" ? "git-tools-monid-drawer" : undefined}>
                  <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); if (monidKey.trim().length >= 8) void runMonid(() => configureMonidKey(monidKey)); }}>
                    <label className={ROW}>
                      <input type="password" autoComplete="off" spellCheck={false} disabled={activePanel !== "monid"} value={monidKey} onChange={(e) => { setMonidKey(e.target.value); setMonidError(false); }} placeholder={monidReady ? (fr ? "Nouvelle clé…" : "New key…") : (fr ? "Clé API Monid…" : "Monid API key…")} aria-label={fr ? "Clé API Monid" : "Monid API key"} className={INPUT} />
                    </label>
                    {monidKey.trim().length === 0 && monidAction ? (
                      <button type="button" disabled={activePanel !== "monid" || monidBusy} onClick={monidAction.run} className={SOFT}>{monidAction.label}</button>
                    ) : (
                      <button type="submit" disabled={activePanel !== "monid" || monidBusy || monidKey.trim().length < 8} className={PRIMARY}>{fr ? "Valider" : "Save"}</button>
                    )}
                  </form>
                  {monidError && <span role="alert" className={NOTE}>{fr ? "Clé refusée ou serveur injoignable." : "Key rejected or server offline."}</span>}
                </div>
              </div>
            </div>

            {GIT_TOOLS.map(({ id, label, Icon, ink }) => {
              const on = id === "github" ? gh?.connected === true : links.has("git");
              const isActive = activePanel === id;
              return (
                <Fragment key={id}>
                  <button type="button" role="menuitem" className="fs-item gt-item forma-press text-[14px]" data-testid={`git-tools-${id}`} aria-expanded={isActive} onClick={() => togglePanel(id)}>
                    <span className="gt-item-icon"><Icon size={20} className={ink ? "gt-icon-github" : undefined} /></span>
                    <span>{label}</span>
                    <span className="cc-item-sub" data-on={on ? "" : undefined}>
                      {id === "github" ? (gh?.connected ? (gh.username ? `@${gh.username}` : gh.defaultRepo) : (fr ? "Connecter" : "Connect")) : (git ? git.repoName : (fr ? "Aucun dépôt" : "No repo"))}
                    </span>
                  </button>
                  <div className="gt-drawer-wrap" data-open={isActive ? "true" : "false"} aria-hidden={!isActive} inert={!isActive ? true : undefined}>
                    <div className="gt-drawer-inner">
                      {id === "github" ? (
                        <div className={PANEL} data-testid={isActive ? "git-tools-github-panel" : undefined}>
                          {gh?.connected ? (
                            <>
                              <div className="flex items-center justify-between gap-2">
                                <span className="min-w-0 truncate text-[12.5px] font-medium text-[var(--fg)]">{gh.username ? `@${gh.username}` : gh.defaultRepo}</span>
                                <button type="button" disabled={!isActive || ghBusy} onClick={() => void disconnectGitHub()} className={SOFT}>{fr ? "Déconnecter" : "Disconnect"}</button>
                              </div>
                              {ghRepos.length > 0 && (
                                <div className="flex max-h-[168px] flex-col gap-0.5 overflow-y-auto" role="listbox" aria-label={fr ? "Vos dépôts GitHub" : "Your GitHub repos"}>
                                  {ghRepos.map((repo) => (
                                    <button key={repo.fullName} type="button" role="option" aria-selected={gh.defaultRepo === repo.fullName} disabled={!isActive || ghBusy} onClick={() => void pickGitHubRepo(repo)} className={`${REPO_ROW}${gh.defaultRepo === repo.fullName ? " bg-[var(--surface-hover)] font-medium" : ""}`}>
                                      <span className="min-w-0 truncate">{repo.fullName}</span>
                                      <span className="num shrink-0 text-[11px] text-[var(--fg-muted)]">★ {repo.stars}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </>
                          ) : (
                            <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void connectGitHub(); }}>
                              <label className={ROW}>
                                <input value={ghName} disabled={!isActive} onChange={(e) => { setGhName(e.target.value); setGhError(null); }} autoComplete="off" spellCheck={false} placeholder={fr ? "Pseudo ou owner/repo…" : "Username or owner/repo…"} aria-label={fr ? "Pseudo GitHub ou dépôt" : "GitHub username or repo"} className={INPUT} />
                              </label>
                              <button type="submit" disabled={!isActive || ghBusy || !ghName.trim()} className={PRIMARY}>{fr ? "Connecter" : "Connect"}</button>
                            </form>
                          )}
                          {ghError && <span role="alert" className={NOTE}>{ghError}</span>}
                        </div>
                      ) : (
                        <div className={PANEL} data-testid={isActive ? "git-tools-git-panel" : undefined}>
                          {git ? (
                            <div className="gt-git-head">
                              <strong className="gt-git-repo">{git.repoName}</strong>
                              <span className="gt-git-branch">{git.branch}</span>
                              {links.has("git") ? (
                                <button type="button" disabled={!isActive} onClick={() => unlink("git")} className={SOFT}>{fr ? "Déconnecter" : "Disconnect"}</button>
                              ) : (
                                <button type="button" disabled={!isActive} onClick={() => link("git")} className={PRIMARY}>{fr ? "Connecter" : "Connect"}</button>
                              )}
                            </div>
                          ) : (
                            <span className={NOTE}>{fr ? "Aucun dépôt Git local détecté." : "No local Git repository detected."}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </Fragment>
              );
            })}
          </div>
        </div>
      </Popup>
    </div>
  );
}
