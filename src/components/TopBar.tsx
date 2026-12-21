import { Settings2 } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { FormaMark } from "./FormaMark";
import { Popup } from "./studio/Popup";
import { DesktopModeButton, RealDesktopButton } from "./studio/DesktopModeButton";
import { ReplayIntroButton } from "./studio/ReplayIntroButton";
import { GitToolsMenu } from "./studio/GitToolsMenu";
import { GoogleWorkspaceMenu } from "./studio/GoogleWorkspaceMenu";
import type { MenuPage } from "./studio/WorkspaceMenu";
import type { ContextLang } from "@/context/types";
import type { LiveStatus, StreamMode } from "@/engine/types";

let workspaceMenuPromise: Promise<typeof import("./studio/WorkspaceMenu")> | null = null;
const preloadWorkspaceMenu = () => (workspaceMenuPromise ??= import("./studio/WorkspaceMenu"));
const LazyWorkspaceMenu = lazy(() => preloadWorkspaceMenu().then((m) => ({ default: m.WorkspaceMenu })));

export interface TopBarProps {
  theme: "light" | "dark";
  onToggleTheme: () => void;
  isStreaming?: boolean;
  mode: StreamMode;
  liveAvailable: boolean;
  liveStatus?: LiveStatus;
  onSelectModel?: (modelId: string) => void;
  onOpenConnectLive?: () => void;
  onLogoClick?: () => void;
  lang?: ContextLang;
  onLanguage?: () => void;
  onAddFiles?: (files: FileList) => void;
  onPasteTextAsSource?: (text: string, meta?: { title?: string; author?: string }) => void | boolean;
  onOpenPasteModal?: () => void;
  onOpenCalendar?: () => void;
  onLaunchDemo?: (prompt: string, origin: { x: number; y: number }) => void;
  desktopMode?: boolean;
  onToggleDesktopMode?: () => void;
}

export function TopBar(props: TopBarProps) {
  const { lang = "en", onLogoClick } = props;
  const [open, setOpen] = useState<MenuPage | null>(null);
  const [menuMounted, setMenuMounted] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const fr = lang === "fr";
  const label = fr ? "Réglages" : "Settings";
  const homeAria = fr ? "TRAIT · Accueil" : "TRAIT · Home";
  const previousMenu = useRef<MenuPage>("main");
  const menuPage: MenuPage = open ?? previousMenu.current;
  if (open !== null) previousMenu.current = open;
  useEffect(() => {
    if (open !== null) return;
    const timer = window.setTimeout(() => { previousMenu.current = "main"; }, 220);
    return () => window.clearTimeout(timer);
  }, [open]);
  const close = () => setOpen(null);

  return (
    <header className="fs-header" data-testid="space-header">
      <button className="fs-logo forma-press forma-focus-glow" data-testid="space-home" type="button" onClick={() => { close(); onLogoClick?.(); }} aria-label={homeAria}>
        <FormaMark size={21} isStreaming={Boolean(props.isStreaming)} />
        <span>TRAIT</span>
      </button>
      <div className="fs-actions">
        {!props.desktopMode && <ReplayIntroButton lang={lang} onHome goHome={() => { close(); onLogoClick?.(); }} />}
        <DesktopModeButton lang={lang} active={props.desktopMode} onClick={props.onToggleDesktopMode} />
        <RealDesktopButton lang={lang} theme={props.theme} onBeforeOpen={close} />
        <GitToolsMenu lang={lang} onLaunchDemo={props.onLaunchDemo} onBeforeOpen={close} />
        <GoogleWorkspaceMenu
          lang={lang}
          onAddFiles={props.onAddFiles}
          onPasteTextAsSource={props.onPasteTextAsSource}
          onOpenPasteModal={props.onOpenPasteModal}
          onOpenCalendar={props.onOpenCalendar}
          onLaunchDemo={props.onLaunchDemo}
          onBeforeOpen={close}
        />
        <button
          ref={moreRef}
          type="button"
          className="fs-icon gw-settings-btn forma-press forma-focus-glow"
          data-testid="space-more"
          aria-haspopup="dialog"
          aria-expanded={open !== null}
          aria-label={label}
          onPointerEnter={() => { void preloadWorkspaceMenu(); }}
          onFocus={() => { void preloadWorkspaceMenu(); }}
          onClick={() => { if (open !== null) { setOpen(null); return; } previousMenu.current = "main"; setMenuMounted(true); setOpen("main"); }}
        >
          <Settings2 size={18} aria-hidden="true" />
        </button>
        {menuMounted ? (
          <Popup anchor={moreRef} close={close} label={label} open={open !== null} page={menuPage}>
            <Suspense fallback={null}>
              <LazyWorkspaceMenu header={props} page={menuPage} go={setOpen} close={close} />
            </Suspense>
          </Popup>
        ) : null}
      </div>
    </header>
  );
}
