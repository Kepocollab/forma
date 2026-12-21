import { ChevronDown } from "lucide-react";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import "@/styles/gitMenu.css";
import { GitIcon, GitHubIcon, MonidIcon } from "./GitBrandIcons";
import { GridRevealRow } from "./GridRevealRow";
import { Popup } from "./Popup";
import { link, unlink, useLinks } from "@/connectors/demo/links";
import { configureMonidKey, fetchMonidStatus, setMonidEnabled, type MonidStatus } from "@/engine/monidClient";
import {
  configureGitHubConnection, disconnectGitHubConnection, fetchGitHubStatus, fetchGitHubUserRepos,
  type GitHubConnectionStatus, type GitHubUserRepo,
} from "@/engine/gitBridgeClient";
import {
  discoverLocalGitRepos, pollGitHubOAuth, selectLocalGitRepo, startGitHubOAuth, type LocalGitRepo,
} from "@/engine/gitDiscoveryClient";
import { GitHubDrawer, GitLocalDrawer, type DeviceFlowState } from "./GitToolsDrawers";
import { markOfflinePromptHint } from "@/desktop/desktopOverlayPlacement";

export interface GitToolsMenuProps {
  onBeforeOpen?: () => void;
  onLaunchDemo?: (prompt: string, origin: { x: number; y: number }) => void;
  lang?: "fr" | "en";
}

const GIT_TOOLS = [
  { id: "github", label: "GitHub", Icon: GitHubIcon, ink: true },
  { id: "git", label: "Git", Icon: GitIcon, ink: false },
] as const;
const SOFT = "forma-press forma-focus-glow inline-flex h-8 max-sm:min-h-11 [@media(pointer:coarse)]:min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-3 text-[12px] font-medium text-[var(--fg)] transition-colors duration-150 hover:bg-[var(--surface-hover)] disabled:opacity-40";
const PRIMARY = "forma-press forma-focus-glow inline-flex h-8 max-sm:min-h-11 [@media(pointer:coarse)]:min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--accent)] px-3.5 text-[12px] font-medium text-[var(--accent-fg)] disabled:cursor-not-allowed disabled:opacity-40";
const PANEL = "mx-1.5 mt-2 mb-2.5 flex flex-col rounded-[12px] border border-[var(--line)] bg-[var(--surface-alt)] p-3";
const ROW = "forma-field-flat flex h-8 max-sm:min-h-11 [@media(pointer:coarse)]:min-h-11 min-w-0 flex-1 items-center rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] px-2.5 transition-colors duration-150";
const INPUT = "w-full min-w-0 border-0 bg-transparent text-[12.5px] max-sm:text-[16px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)]";
const NOTE = "min-w-0 text-[12px] leading-snug text-[var(--fg-muted)]";

export function GitToolsMenu({ onBeforeOpen, onLaunchDemo, lang = "en" }: GitToolsMenuProps) {
  const [open, setOpen] = useState(false);
  const [activePanel, setActivePanel] = useState<"monid" | "github" | "git" | null>(null);
  const [monid, setMonid] = useState<MonidStatus | "offline" | null>(null);
  const [monidKey, setMonidKey] = useState("");
  const [monidBusy, setMonidBusy] = useState(false);
  const [monidError, setMonidError] = useState(false);
  const [gh, setGh] = useState<GitHubConnectionStatus | null>(null);
  const [ghRepos, setGhRepos] = useState<readonly GitHubUserRepo[]>([]);
  const [ghName, setGhName] = useState("");
  const [ghManual, setGhManual] = useState(false);
  const [ghDevice, setGhDevice] = useState<DeviceFlowState | null>(null);
  const [ghBusy, setGhBusy] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);
  const [localRepos, setLocalRepos] = useState<readonly LocalGitRepo[]>([]);
  const [gitUnavailable, setGitUnavailable] = useState(false);
  const [gitLoading, setGitLoading] = useState(false);
  const [gitError, setGitError] = useState<string | null>(null);
  const links = useLinks();
  const fr = lang !== "en";
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pollRef = useRef<number | null>(null);
  const roving = useRovingHighlight(".fs-item");
  const { clear: clearRoving } = roving;

  const stopPoll = useCallback(() => { if (pollRef.current !== null) { window.clearInterval(pollRef.current); pollRef.current = null; } }, []);
  useLayoutEffect(() => { if (!open) clearRoving(); }, [open, clearRoving]);
  useEffect(() => () => stopPoll(), [stopPoll]);

  const refreshLocalGit = useCallback((signal?: AbortSignal) => {
    setGitLoading(true);
    void discoverLocalGitRepos(signal).then((res) => {
      if (signal?.aborted) return;
      if (res) { setLocalRepos(res.repos); setGitUnavailable(false); } else setGitUnavailable(true);
    }).finally(() => { if (!signal?.aborted) setGitLoading(false); });
  }, []);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const load = (force: boolean) => { fetchMonidStatus(undefined, force).then((s) => { if (alive) setMonid(s); }).catch(() => { if (alive) setMonid("offline"); }); };
    load(false);
    const onStatus = (e: Event) => { const d = (e as CustomEvent<MonidStatus>).detail; if (d) { if (alive) setMonid(d); } else load(true); };
    window.addEventListener("forma:monid-status-changed", onStatus);
    return () => { alive = false; window.removeEventListener("forma:monid-status-changed", onStatus); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const ac = new AbortController();
    fetchGitHubStatus(ac.signal).then((s) => { if (!alive || !s) return; setGh(s); if (s.connected) link("github"); else unlink("github"); }).catch(() => {});
    refreshLocalGit(ac.signal);
    const onStatus = (e: Event) => { const d = (e as CustomEvent<GitHubConnectionStatus>).detail; if (alive && d) { setGh(d); if (d.connected) link("github"); else unlink("github"); } };
    window.addEventListener("forma:github-status-changed", onStatus);
    return () => { alive = false; ac.abort(); window.removeEventListener("forma:github-status-changed", onStatus); };
  }, [open, refreshLocalGit]);

  useEffect(() => {
    if (!open || gh === null || !gh.connected) { setGhRepos([]); return; }
    let alive = true;
    const userArg = gh.hasToken || gh.hasEnvToken ? undefined : (gh.username || undefined);
    fetchGitHubUserRepos(userArg).then((repos) => { if (alive && repos) setGhRepos(repos); }).catch(() => {});
    return () => { alive = false; };
  }, [open, gh]);

  const monidStatus = monid !== null && monid !== "offline" ? monid : null;
  const monidReady = monidStatus?.configured ? monidStatus : null;
  const monidLabel = monid === null ? (fr ? "Vérification…" : "Checking…")
    : monid === "offline" || !monid.ok ? (fr ? "Hors ligne" : "Offline")
    : monid.configured ? `${fr ? "Prêt" : "Ready"} · ${monid.remaining}/${monid.dailyLimit}` : (fr ? "Inactif" : "Inactive");
  const runMonid = async (action: () => Promise<MonidStatus>) => {
    if (monidBusy) return;
    setMonidBusy(true); setMonidError(false);
    try { setMonid(await action()); setMonidKey(""); } catch { setMonidError(true); } finally { setMonidBusy(false); }
  };
  const monidAction = monidReady
    ? { label: fr ? "Désactiver" : "Disable", run: () => void runMonid(() => setMonidEnabled(false)) }
    : monidStatus?.hasEnvKey ? { label: fr ? "Réactiver" : "Reconnect", run: () => void runMonid(() => setMonidEnabled(true)) } : null;

  const beginDevicePoll = (userCode: string, verificationUri: string, intervalSec: number) => {
    setGhDevice({ userCode, verificationUri });
    pollRef.current = window.setInterval(() => {
      void pollGitHubOAuth().then((p) => {
        if (p.mode === "connected") { stopPoll(); setGhDevice(null); setGh(p.status); link("github"); }
        else if (p.mode === "expired") { stopPoll(); setGhDevice(null); setGhError(fr ? "Code expiré, réessaie." : "Code expired, retry."); }
      });
    }, intervalSec * 1000);
  };
  const oneClickGitHub = async (preferBrowser = false) => {
    if (ghBusy) return;
    setGhBusy(true); setGhError(null); stopPoll();
    try {
      const res = await startGitHubOAuth({ preferBrowser });
      if (!res) { setGhError(fr ? "Moteur injoignable." : "Engine offline."); return; }
      if (res.mode === "connected") { setGh(res.status); link("github"); setGhDevice(null); setGhManual(false); return; }
      if (res.mode === "device") { beginDevicePoll(res.userCode, res.verificationUri, res.interval); return; }
      setGhManual(true);
    } finally { setGhBusy(false); }
  };
  const switchGitHubAccount = async () => {
    if (ghBusy) return;
    stopPoll(); setGhDevice(null); setGhError(null); setGhBusy(true);
    try {
      const cleared = await disconnectGitHubConnection();
      if (cleared !== null) setGh(cleared);
      unlink("github"); setGhRepos([]); setGhName("");
      const res = await startGitHubOAuth({ preferBrowser: true });
      if (res?.mode === "device") beginDevicePoll(res.userCode, res.verificationUri, res.interval);
      else setGhManual(true);
    } finally { setGhBusy(false); }
  };
  const connectGitHubManual = async () => {
    const target = ghName.trim();
    if (ghBusy || !target) return;
    setGhBusy(true); setGhError(null);
    try {
      const status = await configureGitHubConnection({ username: target });
      if (status === null) { setGhError(fr ? "Compte introuvable ou moteur injoignable." : "Account not found or engine offline."); return; }
      setGh(status); link("github"); setGhName(""); setGhManual(false);
    } finally { setGhBusy(false); }
  };
  const disconnectGitHub = async () => {
    if (ghBusy) return;
    stopPoll(); setGhDevice(null); setGhBusy(true);
    try { const status = await disconnectGitHubConnection(); if (status !== null) setGh(status); unlink("github"); setGhRepos([]); setGhName(""); } finally { setGhBusy(false); }
  };
  const pickGitHubRepo = async (repo: GitHubUserRepo) => {
    if (ghBusy) return;
    setGhBusy(true);
    try { const status = await configureGitHubConnection({ defaultRepo: repo.fullName }); if (status !== null) setGh(status); } finally { setGhBusy(false); }
  };
  const pickLocalGit = async (rawPath: string, custom: boolean) => {
    setGitError(null);
    const picked = await selectLocalGitRepo(rawPath);
    if (!picked) { setGitError(custom ? (fr ? "Ce dossier n'est pas un dépôt Git." : "Folder is not a Git repository.") : (fr ? "Dépôt Git introuvable." : "Git repo not found.")); return; }
    link("git");
    if (custom) refreshLocalGit();
    else setLocalRepos((prev) => prev.map((r) => ({ ...r, active: r.path === picked.activePath })));
  };

  const launchDemo = (prompt: string, el?: HTMLElement | null) => {
    const r = (el ?? triggerRef.current)?.getBoundingClientRect();
    markOfflinePromptHint(prompt);
    closeMenu();
    onLaunchDemo?.(prompt, r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : { x: 640, y: 120 });
  };
  const closeMenu = () => { stopPoll(); setOpen(false); setActivePanel(null); setMonidKey(""); setMonidError(false); setGhError(null); setGhDevice(null); };
  const togglePanel = (id: "monid" | "github" | "git") => setActivePanel((prev) => (prev === id ? null : id));
  const toggle = () => { if (!open) { onBeforeOpen?.(); setOpen(true); } else closeMenu(); };
  const activeLocal = localRepos.find((r) => r.active) ?? localRepos[0];
  const ghDemo = !gh?.connected && links.has("github");
  const gitDemo = gitUnavailable && links.has("git");

  return (
    <div className="gt-menu-wrap">
      <button ref={triggerRef} type="button" className="gt-trigger forma-press forma-focus-glow" data-testid="git-tools-trigger"
        aria-label="Git & GitHub" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={toggle}
        onKeyDown={(e) => { if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); onBeforeOpen?.(); setOpen(true); } }}>
        <span className="gt-cluster" aria-hidden="true">
          <MonidIcon size={18} className="gt-icon-monid gt-monid-mark" />
          <GitHubIcon size={19} className="gt-icon-github" />
          <GitIcon size={19} className="gt-icon-git" />
        </span>
      </button>

      <Popup open={open} anchor={triggerRef} close={closeMenu} align="end" kind="menu" label="Git & GitHub" id={menuId} testId="git-tools-popover">
        <div className="fs-menu forma-roving-host gt-menu-list" role="menu" aria-label="Git & GitHub" ref={roving.containerRef}
          onPointerMove={(e) => { if ((e.target as Element | null)?.closest(".gt-drawer-wrap")) { roving.onPointerLeave(e); return; } roving.onPointerMove(e); }}
          onPointerLeave={roving.onPointerLeave} onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
          <RovingPill style={roving.pillStyle} />
          <div className="fs-menu-page">
            {monidReady && (
              <>
                <button type="button" role="menuitem" className="fs-item gt-item forma-press text-[14px]" data-testid="git-tools-monid" aria-expanded={activePanel === "monid"} onClick={() => togglePanel("monid")}>
                  <span className="gt-item-icon"><MonidIcon size={19} className="gt-item-monid-logo gt-monid-mark" /></span>
                  <span className="gt-item-label">Monid</span>
                  <span className="gt-item-sub gt-monid-status" data-on=""><LiquidValue text={monidLabel} /></span>
                  <ChevronDown size={14} strokeWidth={1.9} aria-hidden="true" className="gt-item-arrow" />
                </button>
                <div className="gt-drawer-wrap" data-open={activePanel === "monid" ? "true" : "false"} aria-hidden={activePanel !== "monid"} inert={activePanel !== "monid" ? true : undefined}>
                  <div className="gt-drawer-inner">
                    <div className={`${PANEL} gt-monid-drawer`} data-testid={activePanel === "monid" ? "git-tools-monid-drawer" : undefined}>
                      <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (monidKey.trim().length >= 8) void runMonid(() => configureMonidKey(monidKey)); }}>
                        <label className={ROW}>
                          <input type="password" autoComplete="off" spellCheck={false} disabled={activePanel !== "monid"} value={monidKey} onChange={(e) => { setMonidKey(e.target.value); setMonidError(false); }} placeholder={monidReady ? (fr ? "Nouvelle clé…" : "New key…") : (fr ? "Clé API Monid…" : "Monid API key…")} aria-label={fr ? "Clé API Monid" : "Monid API key"} className={INPUT} />
                        </label>
                        {monidKey.trim().length === 0 && monidAction ? (
                          <button type="button" disabled={activePanel !== "monid" || monidBusy} onClick={monidAction.run} className={SOFT}>{monidAction.label}</button>
                        ) : (
                          <button type="submit" disabled={activePanel !== "monid" || monidBusy || monidKey.trim().length < 8} className={PRIMARY}>{fr ? "Valider" : "Save"}</button>
                        )}
                      </form>
                      <GridRevealRow open={monidError} innerClassName="pt-2">
                        <span role={(monidError && "alert") || undefined} className={`block ${NOTE}`}>{fr ? "Clé refusée ou serveur injoignable." : "Key rejected or server offline."}</span>
                      </GridRevealRow>
                    </div>
                  </div>
                </div>
              </>
            )}

            {GIT_TOOLS.map(({ id, label, Icon, ink }) => {
              const on = id === "github" ? (gh?.connected === true || ghDemo) : links.has("git");
              const isActive = activePanel === id;
              const sub = id === "github"
                ? (gh?.connected ? (gh.username ? `@${gh.username}` : gh.defaultRepo) : ghDemo ? (fr ? "Démo" : "Demo") : (fr ? "Essayer" : "Try"))
                : (gitUnavailable ? (gitDemo ? (fr ? "Démo" : "Demo") : (fr ? "Essayer" : "Try")) : activeLocal ? activeLocal.name : (fr ? "Détecter" : "Detect"));
              return (
                <Fragment key={id}>
                  <button type="button" role="menuitem" className="fs-item gt-item forma-press text-[14px]" data-testid={`git-tools-${id}`} aria-expanded={isActive} onClick={() => togglePanel(id)}>
                    <span className="gt-item-icon"><Icon size={19} className={ink ? "gt-icon-github" : undefined} /></span>
                    <span className="gt-item-label">{label}</span>
                    <span className="gt-item-sub" data-on={on ? "" : undefined}>{sub}</span>
                    <ChevronDown size={14} strokeWidth={1.9} aria-hidden="true" className="gt-item-arrow" />
                  </button>
                  <div className="gt-drawer-wrap" data-open={isActive ? "true" : "false"} aria-hidden={!isActive} inert={!isActive ? true : undefined}>
                    <div className="gt-drawer-inner">
                      {id === "github" ? (
                        <GitHubDrawer active={isActive} fr={fr} gh={gh} demoActive={ghDemo} repos={ghRepos} busy={ghBusy} error={ghError} device={ghDevice}
                          showManual={ghManual} manualName={ghName} onManualChange={(v) => { setGhName(v); setGhError(null); }}
                          onToggleManual={() => setGhManual(true)} onOneClickConnect={() => void oneClickGitHub(false)}
                          onSwitchAccount={() => void switchGitHubAccount()}
                          onManualSubmit={() => void connectGitHubManual()} onDisconnect={() => void disconnectGitHub()}
                          onPickRepo={(r) => void pickGitHubRepo(r)}
                          onTryDemo={(el) => { link("github"); launchDemo(fr ? "pull requests github" : "Show my GitHub repo and pull requests", el); }}
                          onOpenDemoRepo={(repoName, el) => launchDemo(fr ? `pull requests github ${repoName}` : `pull requests github ${repoName}`, el)}
                          onExitDemo={() => unlink("github")} />
                      ) : (
                        <GitLocalDrawer active={isActive} fr={fr} connected={links.has("git")} unavailable={gitUnavailable} repos={localRepos} loading={gitLoading}
                          error={gitError} onRefresh={() => refreshLocalGit()} onSelectRepo={(r) => void pickLocalGit(r.path, false)}
                          onSelectCustomPath={(p) => void pickLocalGit(p, true)} onDisconnect={() => unlink("git")}
                          onTryDemo={(el) => { link("git"); launchDemo(fr ? "préparer un commit" : "git commit", el); }}
                          onOpenDemoGit={(el) => launchDemo(fr ? "préparer un commit" : "git commit", el)} />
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
