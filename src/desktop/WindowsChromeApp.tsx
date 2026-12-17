import { useCallback, useEffect, useRef, useState } from "react";
import type { ClipboardEvent as RClipboardEvent, CSSProperties, JSX, KeyboardEvent as RKeyboardEvent, PointerEvent as RPointerEvent } from "react";
import { ArrowLeft, ArrowRight, BookOpen, ExternalLink, FileText, Globe, Lock, MapPin, Plus, RotateCw, Search, ShieldAlert, X } from "lucide-react";
import type { ChromeFaviconKind, ChromeTabState } from "./desktopTypes";
import {
  CHROME_NEWTAB_URL, CHROME_UI_COPY, CHROME_WORD_COLORS, chromeBookmarks, chromeHistoryMeta, createChromeTab,
  deriveTabTitle, detectFaviconKind, formatAddressDisplay, isLikelyFrameBlocked, isLiveChromeUrl,
  navigateChromeTab, resolveChromeTarget, wikipediaSearchUrl,
} from "./chromeSites";
import type { RealChromeBlock, RealChromeBridge } from "./useRealChrome";
import { eventModifiers, keyText, mouseButton, resolveLiveOmnibox, useRealChrome } from "./useRealChrome";
import { useLinkProvider } from "./link/linkProviders";
import "@/styles/windowsChrome.css";

type Lang = "fr" | "en";
const FAV_ICONS = { wiki: Globe, map: MapPin, web: FileText, docs: BookOpen } as const;
const stopDrag = (event: { stopPropagation: () => void }): void => event.stopPropagation();
const HOLD = { onPointerDown: stopDrag, onMouseDown: stopDrag };

function Favicon({ kind }: { kind: ChromeFaviconKind }): JSX.Element {
  if (kind === "newtab") return <span className="wd-ch-fav wd-ch-chrome-mark" aria-hidden="true" />;
  const Icon = FAV_ICONS[kind];
  return <Icon size={14} strokeWidth={2} className="wd-ch-fav" data-kind={kind} aria-hidden="true" />;
}
export interface ChromeController {
  tabs: ChromeTabState[]; activeTabId: string; activeTab: ChromeTabState; reloadSeq: number;
  openUrl: (url: string, title?: string) => void; navigateActive: (rawInput: string) => void;
  newTab: () => void; selectTab: (id: string) => void; closeTab: (id: string) => void;
  goBack: () => void; goForward: () => void; reload: () => void; markLoaded: (tabId: string) => void;
  realChrome: RealChromeBridge; connect: () => void; disconnect: () => void;
}

export function useChromeController(lang: Lang, onCloseWindow?: () => void): ChromeController {
  const [seed] = useState(() => createChromeTab(lang));
  const [localTabs, setLocalTabs] = useState<ChromeTabState[]>(() => [seed]), [localActiveTabId, setLocalActiveTabId] = useState(seed.id);
  const activeTabIdRef = useRef(seed.id);
  const [reloadSeq, setReloadSeq] = useState(0), [mounted, setMounted] = useState(false);
  const real = useRealChrome(mounted, onCloseWindow);
  const { status: realStatus, openUrl: sendRealOpen, newTab: realNewTab, selectTab: realSelectTab, closeTab: realCloseTab, back: realBack, forward: realForward, reload: realReload } = real;
  const live = realStatus === "live";
  const localActive = localTabs.find((tab) => tab.id === localActiveTabId) ?? localTabs[0] ?? seed;
  const activate = useCallback((id: string) => { activeTabIdRef.current = id; setLocalActiveTabId(id); }, []);
  const patchActive = useCallback((update: (tab: ChromeTabState) => ChromeTabState) => { setLocalTabs((prev) => prev.map((tab) => (tab.id === activeTabIdRef.current ? update(tab) : tab))); }, []);
  const connect = useCallback(() => setMounted(true), []);
  const disconnect = useCallback(() => setMounted(false), []);
  const openUrl = useCallback((url: string, title?: string) => {
    if (realStatus !== "offline") sendRealOpen(resolveChromeTarget(url, lang).url);
    if (live) return;
    setReloadSeq((seq) => seq + 1); patchActive((tab) => navigateChromeTab(tab, url, lang, title));
  }, [lang, live, patchActive, realStatus, sendRealOpen]);
  const newTab = useCallback(() => {
    if (live) { realNewTab(); return; }
    const tab = createChromeTab(lang); setLocalTabs((prev) => [...prev, tab]); activate(tab.id);
  }, [activate, lang, live, realNewTab]);
  const selectTab = useCallback((id: string) => {
    if (live) { realSelectTab(id); return; }
    if (id === activeTabIdRef.current) return;
    setLocalTabs((prev) => prev.map((tab) => (tab.id === id && isLiveChromeUrl(tab.url) ? { ...tab, loading: true } : tab))); activate(id);
  }, [activate, live, realSelectTab]);
  const closeTab = useCallback((id: string) => {
    if (live) { realCloseTab(id); return; }
    const index = localTabs.findIndex((tab) => tab.id === id), next = localTabs.filter((tab) => tab.id !== id);
    if (index < 0) return;
    if (next.length === 0) { const tab = createChromeTab(lang); setLocalTabs([tab]); activate(tab.id); onCloseWindow?.(); return; }
    const neighbour = id === activeTabIdRef.current ? (next[Math.min(index, next.length - 1)] ?? next[0]) : null;
    if (neighbour) { activate(neighbour.id); setLocalTabs(next.map((tab) => (tab.id === neighbour.id && isLiveChromeUrl(tab.url) ? { ...tab, loading: true } : tab))); return; }
    setLocalTabs(next);
  }, [activate, lang, live, localTabs, onCloseWindow, realCloseTab]);
  const navigateActive = useCallback((rawInput: string) => {
    const trimmed = rawInput.trim();
    if (trimmed && realStatus !== "offline") sendRealOpen(resolveLiveOmnibox(trimmed));
    if (live) return;
    setReloadSeq((seq) => seq + 1); patchActive((tab) => navigateChromeTab(tab, trimmed || CHROME_NEWTAB_URL, lang));
  }, [lang, live, patchActive, realStatus, sendRealOpen]);
  const go = useCallback((delta: 1 | -1) => {
    if (live) { if (delta === -1) realBack(); else realForward(); return; }
    setReloadSeq((seq) => seq + 1);
    patchActive((tab) => {
      const historyIndex = tab.historyIndex + delta, url = tab.history[historyIndex];
      if (!url) return tab;
      return { ...tab, ...chromeHistoryMeta(url, lang), url, historyIndex, loading: isLiveChromeUrl(url) };
    });
  }, [lang, live, patchActive, realBack, realForward]);
  const reload = useCallback(() => {
    if (live) { realReload(); return; }
    if (localActive.url === CHROME_NEWTAB_URL) return;
    setReloadSeq((seq) => seq + 1); patchActive((tab) => ({ ...tab, loading: isLiveChromeUrl(tab.url) }));
  }, [live, localActive.url, patchActive, realReload]);
  const markLoaded = useCallback((tabId: string) => { setLocalTabs((prev) => prev.map((tab) => (tab.id === tabId && tab.loading ? { ...tab, loading: false } : tab))); }, []);
  const realTabs: ChromeTabState[] = real.tabs.map((tab) => ({ id: tab.id, title: tab.title.trim() || deriveTabTitle(tab.url, lang), url: tab.url, history: [], historyIndex: 0, loading: tab.loading, faviconKind: detectFaviconKind(tab.url) }));
  const liveTabs = live && realTabs.length > 0, tabs = liveTabs ? realTabs : localTabs;
  const activeTabId = liveTabs ? (realTabs.some((tab) => tab.id === real.activeTabId) ? real.activeTabId : (realTabs[0]?.id ?? localActiveTabId)) : localActiveTabId;
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0] ?? seed;
  return { tabs, activeTabId, activeTab, openUrl, newTab, selectTab, closeTab, navigateActive, goBack: () => go(-1), goForward: () => go(1), reload, markLoaded, reloadSeq, realChrome: real, connect, disconnect };
}
export function ChromeTabStrip({ controller, lang }: { controller: ChromeController; lang: Lang }): JSX.Element {
  const copy = CHROME_UI_COPY[lang];
  return (
    <div className="wd-ch-tabstrip" role="tablist" aria-label={lang === "fr" ? "Onglets" : "Tabs"}>
      {controller.tabs.map((tab) => {
        const active = tab.id === controller.activeTabId, title = tab.title || deriveTabTitle(tab.url, lang);
        return (
          <div key={tab.id} className="wd-ch-tab" data-active={active ? "true" : "false"} {...HOLD}>
            <button type="button" role="tab" aria-selected={active} className="wd-ch-tab-select" title={title} {...HOLD} onClick={() => controller.selectTab(tab.id)}>
              <Favicon kind={tab.faviconKind} /><span className="wd-ch-tab-title">{title}</span>
            </button>
            <button type="button" className="wd-ch-tab-close" title={copy.closeTab} {...HOLD} aria-label={`${copy.closeTab}: ${title}`} onClick={() => controller.closeTab(tab.id)}>
              <X size={13} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <button type="button" className="wd-ch-newtab" title={copy.newTab} {...HOLD} aria-label={copy.newTab} onClick={controller.newTab}><Plus size={16} strokeWidth={2.2} aria-hidden="true" /></button>
      <div className="wd-ch-tabstrip-drag" aria-hidden="true" />
    </div>
  );
}
function ChromeOmnibox({ controller, lang }: { controller: ChromeController; lang: Lang }): JSX.Element {
  const { activeTab } = controller, copy = CHROME_UI_COPY[lang];
  const displayed = formatAddressDisplay(activeTab.url);
  const [value, setValue] = useState(displayed), focusedRef = useRef(false);
  useEffect(() => setValue(displayed), [displayed, activeTab.id]);
  return (
    <form className="wd-ch-omnibox" role="search" onSubmit={(event) => { event.preventDefault(); controller.navigateActive(value.trim()); event.currentTarget.querySelector<HTMLInputElement>("input")?.blur(); }}>
      {activeTab.url.startsWith("https://")
        ? <Lock size={12} strokeWidth={2.2} className="wd-ch-omnibox-icon" aria-hidden="true" />
        : <Search size={13} strokeWidth={2.2} className="wd-ch-omnibox-icon" aria-hidden="true" />}
      <input value={value} onChange={(event) => setValue(event.target.value)} onFocus={(event) => { if (!focusedRef.current) { focusedRef.current = true; event.currentTarget.select(); } }} onBlur={() => { focusedRef.current = false; }} placeholder={copy.address} aria-label={copy.address} spellCheck={false} autoComplete="off"
        onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setValue(displayed); event.currentTarget.blur(); } }} />
    </form>
  );
}

function ChromeNewTab({ controller, lang }: { controller: ChromeController; lang: Lang }): JSX.Element {
  const copy = CHROME_UI_COPY[lang];
  return (
    <div className="wd-ch-newtab-page"><div className="wd-ch-newtab-inner">
      <h1 className="wd-ch-wordmark" aria-label="Chrome">{"Chrome".split("").map((letter, index) => <span key={index} aria-hidden="true" style={{ color: CHROME_WORD_COLORS[index] }}>{letter}</span>)}</h1>
      <form className="wd-ch-newtab-search" onSubmit={(event) => { event.preventDefault(); const query = String(new FormData(event.currentTarget).get("q") ?? "").trim(); if (query) controller.navigateActive(query); }}>
        <Search size={17} strokeWidth={2} aria-hidden="true" />
        <input name="q" placeholder={copy.search} aria-label={copy.search} autoComplete="off" spellCheck={false} />
      </form>
      <div className="wd-ch-shortcuts" role="group" aria-label={copy.shortcuts}>
        {chromeBookmarks(lang).map((bookmark) => (
          <button key={bookmark.id} type="button" className="wd-ch-shortcut" title={bookmark.title} onClick={() => controller.openUrl(bookmark.url, bookmark.title)}>
            <span className="wd-ch-shortcut-orb" style={{ "--wd-ch-accent": bookmark.color } as CSSProperties}><Favicon kind={bookmark.faviconKind} /></span><span>{bookmark.shortLabel}</span>
          </button>
        ))}
      </div>
    </div></div>
  );
}

function LiveFrame({ controller, tab }: { controller: ChromeController; tab: ChromeTabState }): JSX.Element {
  useEffect(() => { const watchdog = window.setTimeout(() => controller.markLoaded(tab.id), 12_000); return () => window.clearTimeout(watchdog); }, [controller.markLoaded, controller.reloadSeq, tab.id, tab.url]);
  return <div className="wd-ch-frame-wrap"><iframe key={`${tab.id}-${controller.reloadSeq}`} src={tab.url} title={tab.title} className="wd-ch-frame" onLoad={() => controller.markLoaded(tab.id)} referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" /></div>;
}

function ChromeBlocked({ controller, lang, tab }: { controller: ChromeController; lang: Lang; tab: ChromeTabState }): JSX.Element {
  const copy = CHROME_UI_COPY[lang], [force, setForce] = useState(false);
  const host = formatAddressDisplay(tab.url).split(/[/?#]/)[0] ?? tab.url;
  if (force) return <><LiveFrame controller={controller} tab={tab} /><button type="button" className="wd-ch-try-exit" onClick={() => setForce(false)}>{copy.backToNotice}</button></>;
  return (
    <div className="wd-ch-blocked"><div className="wd-ch-blocked-card">
      <span className="wd-ch-blocked-icon" aria-hidden="true"><ShieldAlert size={22} strokeWidth={2} /></span>
      <h2>{copy.blockedTitle}</h2>
      <p><strong className="wd-ch-blocked-host">{host}</strong> {copy.blockedBody}</p>
      <div className="wd-ch-blocked-actions">
        <button type="button" className="wd-ch-blocked-primary" onClick={() => controller.openUrl(wikipediaSearchUrl(host, lang))}><Search size={15} aria-hidden="true" />{copy.searchWiki}</button>
        <a className="wd-ch-blocked-secondary" href={tab.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" />{copy.openExternal}</a>
        <button type="button" className="wd-ch-blocked-try" onClick={() => setForce(true)}>{copy.tryAnyway}</button>
      </div>
    </div></div>
  );
}

function LiveChromeView({ real, lang, blocks, scrollY = 0 }: { real: RealChromeBridge; lang: Lang; blocks?: readonly RealChromeBlock[]; scrollY?: number }): JSX.Element {
  const wrapRef = useRef<HTMLDivElement | null>(null), lastMoveRef = useRef(0);
  const { attachCanvas, viewport, hasFrame, status, resize, mouse, wheel, key: sendKeyEvent, paste } = real;
  const copy = CHROME_UI_COPY[lang];
  const toPoint = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return { x: Math.round(((clientX - rect.left) * viewport.width) / rect.width), y: Math.round(((clientY - rect.top) * viewport.height) / rect.height) };
  };
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || status === "offline") return;
    let timer = 0, settle = 0;
    const push = () => {
      const w = Math.round(wrap.clientWidth), h = Math.round(wrap.clientHeight);
      if (w > 0 && h > 0) resize(w, h);
    };
    const schedule = () => {
      window.clearTimeout(timer); window.clearTimeout(settle);
      const morphing = Boolean(wrap.closest('.wd-win[data-morphing="true"]'));
      timer = window.setTimeout(push, morphing ? 380 : 90);
      settle = window.setTimeout(push, morphing ? 460 : 380);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(wrap);
    if (status === "live") { push(); settle = window.setTimeout(push, 300); }
    return () => { window.clearTimeout(timer); window.clearTimeout(settle); observer.disconnect(); };
  }, [resize, status]);
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = toPoint(event.clientX, event.clientY);
      if (point) wheel({ ...point, deltaX: event.deltaX, deltaY: event.deltaY });
    };
    wrap.addEventListener("wheel", onWheel, { passive: false });
    return () => wrap.removeEventListener("wheel", onWheel);
  });
  const sendMouse = (action: "move" | "down" | "up", event: RPointerEvent<HTMLCanvasElement>): void => {
    const point = toPoint(event.clientX, event.clientY);
    if (!point) return;
    mouse({ action, ...point, button: mouseButton(event.button), buttons: event.buttons, clickCount: action === "down" ? Math.max(1, event.detail) : undefined });
  };
  const onPointerMove = (event: RPointerEvent<HTMLCanvasElement>): void => {
    const now = performance.now();
    if (now - lastMoveRef.current < 16) return;
    lastMoveRef.current = now; sendMouse("move", event);
  };
  const onPointerDown = (event: RPointerEvent<HTMLCanvasElement>): void => { event.currentTarget.focus({ preventScroll: true }); try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic */ } sendMouse("down", event); };
  const onPointerUp = (event: RPointerEvent<HTMLCanvasElement>): void => { try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* noop */ } sendMouse("up", event); };
  const sendKey = (action: "down" | "up", event: RKeyboardEvent<HTMLCanvasElement>): void => {
    if (action === "down" && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v") return;
    event.preventDefault(); event.stopPropagation();
    sendKeyEvent({ action, key: event.key, code: event.code || event.key, keyCode: event.keyCode || 0, text: action === "down" ? keyText(event.nativeEvent) : undefined, modifiers: eventModifiers(event) });
  };
  const onPaste = (event: RClipboardEvent<HTMLCanvasElement>): void => { event.preventDefault(); const text = event.clipboardData.getData("text"); if (text) paste(text); };
  const bootLabel = status === "connecting" ? (lang === "fr" ? "Connexion à Google Chrome…" : "Connecting to Google Chrome…") : copy.loading;
  return (
    <div ref={wrapRef} className="wd-ch-live-wrap">
      <canvas ref={attachCanvas} className="wd-ch-live-canvas" tabIndex={0} aria-label={lang === "fr" ? "Page Google Chrome en direct" : "Live Google Chrome page"}
        onMouseDown={(event) => { event.preventDefault(); event.currentTarget.focus({ preventScroll: true }); }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onPaste={onPaste}
        onContextMenu={(event) => event.preventDefault()} onKeyDown={(event) => sendKey("down", event)} onKeyUp={(event) => sendKey("up", event)} />
      <div className="wd-ch-live-blocks" data-scroll-y={scrollY} aria-hidden="true">{blocks?.map((b) => <span key={b.id} className="wd-ch-live-block" data-link-block={b.id} data-link-kind={b.kind ?? "zone"} data-link-text={b.text} style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }} />)}</div>
      <div className="wd-ch-live-boot" data-visible={hasFrame ? "false" : "true"} role="status" aria-live="polite">
        <span className="wd-ch-live-spinner" aria-hidden="true" /><span>{bootLabel}</span>
      </div>
    </div>
  );
}

export function WindowsChromeApp({ controller, lang, draggingWindow = false }: {
  controller: ChromeController; lang: Lang; draggingWindow?: boolean;
}): JSX.Element {
  const { activeTab } = controller, { realChrome: real, connect, disconnect } = controller, copy = CHROME_UI_COPY[lang];
  const live = real.status === "live", realActive = live ? real.tabs.find((tab) => tab.id === real.activeTabId) ?? real.tabs[0] : undefined;
  const canBack = live ? realActive?.canBack === true : activeTab.historyIndex > 0;
  const canForward = live ? realActive?.canForward === true : activeTab.historyIndex < activeTab.history.length - 1;
  const loading = live ? realActive?.loading === true : activeTab.loading;
  const isNewTab = activeTab.url === CHROME_NEWTAB_URL;
  useLinkProvider("chrome", {
    place: formatAddressDisplay(activeTab.url),
    read: () => {
      const text = realActive?.pageText?.trim() || (() => {
        try { return document.querySelector<HTMLIFrameElement>(".wd-ch-frame")?.contentDocument?.body?.innerText?.trim() ?? ""; } catch { return ""; }
      })();
      if (text) return `Page web : ${activeTab.title}\nAdresse : ${activeTab.url}\n\n${text}`;
      return isNewTab ? "" : `Page web : ${activeTab.title}\nAdresse : ${activeTab.url}`;
    },
  });
  const bootUrlRef = useRef(activeTab.url), { openUrl: queueLiveUrl } = real;
  useEffect(() => {
    connect();
    const bootUrl = bootUrlRef.current;
    if (bootUrl && bootUrl !== CHROME_NEWTAB_URL) queueLiveUrl(bootUrl);
    return () => disconnect();
  }, [connect, disconnect, queueLiveUrl]);
  return (
    <div className="wd-ch">
      <div className="wd-ch-toolbar">
        <button type="button" className="wd-ch-tool" onClick={controller.goBack} disabled={!canBack} aria-label={copy.back} title={copy.back}><ArrowLeft size={16} strokeWidth={2.1} aria-hidden="true" /></button>
        <button type="button" className="wd-ch-tool" onClick={controller.goForward} disabled={!canForward} aria-label={copy.forward} title={copy.forward}><ArrowRight size={16} strokeWidth={2.1} aria-hidden="true" /></button>
        <button type="button" className="wd-ch-tool" onClick={controller.reload} aria-label={copy.reload} title={copy.reload}><RotateCw size={15} strokeWidth={2.1} className={loading ? "wd-ch-spin" : undefined} aria-hidden="true" /></button>
        <ChromeOmnibox controller={controller} lang={lang} />
      </div>
      <div className="wd-ch-viewport">
        <div className="wd-ch-progress" data-active={loading ? "true" : "false"} aria-hidden={loading ? undefined : true} role={loading ? "progressbar" : undefined} aria-label={loading ? copy.loading : undefined}><i /></div>
        {real.status === "offline" ? (
          isNewTab ? <ChromeNewTab controller={controller} lang={lang} />
            : isLikelyFrameBlocked(activeTab.url)
              ? <ChromeBlocked key={`${activeTab.id}-${activeTab.url}`} controller={controller} lang={lang} tab={activeTab} />
              : <LiveFrame controller={controller} tab={activeTab} />
        ) : <LiveChromeView real={real} lang={lang} blocks={realActive?.pageBlocks} scrollY={realActive?.scrollY ?? 0} />}
        {draggingWindow && <div className="wd-ch-drag-shield" aria-hidden="true" />}
      </div>
    </div>
  );
}
