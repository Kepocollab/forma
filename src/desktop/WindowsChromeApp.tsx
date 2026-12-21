import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, JSX, RefObject } from "react";
import { ArrowLeft, ArrowRight, BookOpen, ExternalLink, FileText, Globe, Lock, MapPin, Plus, RotateCw, Search, ShieldAlert, X } from "lucide-react";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import type { ChromeFaviconKind, ChromeTabState } from "./desktopTypes";
import {
  CHROME_DAILY_NOTES_URL, CHROME_NEWTAB_URL, CHROME_UI_COPY, CHROME_WORD_COLORS, chromeBookmarks, chromeHistoryMeta, createChromeTab,
  deriveTabTitle, detectFaviconKind, formatAddressDisplay, isLikelyFrameBlocked, isLiveChromeUrl,
  navigateChromeTab, resolveChromeTarget, wikipediaSearchUrl,
} from "./chromeSites";
import { DailyNotesSheet } from "./DailyNotesSheet";
import type { RealChromeBridge } from "./useRealChrome";
import { resolveLiveOmnibox, useRealChrome } from "./useRealChrome";
import { LiveChromeView } from "./LiveChromeView";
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
  const activeTabIdRef = useRef(seed.id), [reloadSeq, setReloadSeq] = useState(0), [mounted, setMounted] = useState(false);
  const activate = useCallback((id: string) => { activeTabIdRef.current = id; setLocalActiveTabId(id); }, []);
  const patchActive = useCallback((update: (tab: ChromeTabState) => ChromeTabState) => { setLocalTabs((prev) => prev.map((tab) => (tab.id === activeTabIdRef.current ? update(tab) : tab))); }, []);
  const preserveLiveUrl = useCallback((url: string, title?: string) => { patchActive((tab) => (tab.url === CHROME_NEWTAB_URL ? navigateChromeTab(tab, url, lang, title) : tab)); }, [lang, patchActive]);
  const real = useRealChrome(mounted, onCloseWindow, preserveLiveUrl);
  const { status: realStatus, openUrl: sendRealOpen, newTab: realNewTab, selectTab: realSelectTab, closeTab: realCloseTab, back: realBack, forward: realForward, reload: realReload } = real;
  const live = realStatus === "live", localActive = localTabs.find((tab) => tab.id === localActiveTabId) ?? localTabs[0] ?? seed;
  const connect = useCallback(() => setMounted(true), []), disconnect = useCallback(() => setMounted(false), []);
  const openUrl = useCallback((url: string, title?: string) => {
    const resolved = resolveChromeTarget(url, lang).url;
    if (realStatus !== "offline" && resolved !== CHROME_DAILY_NOTES_URL && resolved !== CHROME_NEWTAB_URL) sendRealOpen(resolved);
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
    if (trimmed && trimmed !== CHROME_DAILY_NOTES_URL && trimmed !== CHROME_NEWTAB_URL && realStatus !== "offline") sendRealOpen(resolveLiveOmnibox(trimmed));
    if (live) return;
    setReloadSeq((seq) => seq + 1); patchActive((tab) => navigateChromeTab(tab, trimmed || CHROME_NEWTAB_URL, lang));
  }, [lang, live, patchActive, realStatus, sendRealOpen]);
  const go = useCallback((delta: 1 | -1) => {
    if (live) { if (delta === -1) realBack(); else realForward(); return; }
    setReloadSeq((seq) => seq + 1);
    patchActive((tab) => {
      const historyIndex = tab.historyIndex + delta, url = tab.history[historyIndex];
      return url ? { ...tab, ...chromeHistoryMeta(url, lang), url, historyIndex, loading: isLiveChromeUrl(url) } : tab;
    });
  }, [lang, live, patchActive, realBack, realForward]);
  const goBack = useCallback(() => go(-1), [go]), goForward = useCallback(() => go(1), [go]);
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
  return { tabs, activeTabId, activeTab, openUrl, newTab, selectTab, closeTab, navigateActive, goBack, goForward, reload, markLoaded, reloadSeq, realChrome: real, connect, disconnect };
}
const TAB_EXIT_MS = 170;
const isReducedMotion = (): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export function ChromeTabStrip({ controller, lang }: { controller: ChromeController; lang: Lang }): JSX.Element {
  const copy = CHROME_UI_COPY[lang];
  const roving = useRovingHighlight(".wd-ch-tab:not([data-closing='true'])");
  const { containerRef: stripRef, clear: clearRoving } = roving;
  const [closingIds, setClosingIds] = useState<readonly string[]>([]);
  const timersRef = useRef(new Map<string, number>()), closeRef = useRef(controller.closeTab);
  closeRef.current = controller.closeTab;
  const prevLeftsRef = useRef(new Map<string, number>()), prevKeysRef = useRef<string | null>(null), flipAnimsRef = useRef<Animation[]>([]);
  const tabKeys = controller.tabs.map((t) => t.id).join("|");
  useEffect(() => { const timers = timersRef.current; return () => { timers.forEach((id) => window.clearTimeout(id)); timers.clear(); }; }, []);
  useLayoutEffect(() => {
    const host = stripRef.current; if (!host) return;
    for (const anim of flipAnimsRef.current) anim.cancel();
    flipAnimsRef.current = [];
    const changed = prevKeysRef.current !== null && prevKeysRef.current !== tabKeys;
    const reduced = isReducedMotion();
    const nextLefts = new Map<string, number>();
    for (const el of host.querySelectorAll<HTMLElement>("[data-ch-flip]")) {
      const key = el.dataset.chFlip; if (!key) continue;
      const left = el.getBoundingClientRect().left;
      nextLefts.set(key, left);
      const oldLeft = prevLeftsRef.current.get(key);
      if (changed && !reduced && oldLeft !== undefined && typeof el.animate === "function") {
        const dx = Math.round(oldLeft - left);
        if (Math.abs(dx) >= 1) flipAnimsRef.current.push(el.animate([{ transform: `translate3d(${dx}px, 0, 0)` }, { transform: "translate3d(0, 0, 0)" }], { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }));
      }
    }
    prevLeftsRef.current = nextLefts; prevKeysRef.current = tabKeys;
    if (changed) clearRoving();
    return () => { for (const anim of flipAnimsRef.current) anim.cancel(); flipAnimsRef.current = []; };
  }, [tabKeys, stripRef, clearRoving]);
  const handleCloseTab = (tabId: string) => {
    if (closingIds.includes(tabId)) return;
    const remaining = controller.tabs.filter((t) => !closingIds.includes(t.id));
    if (remaining.length <= 1 || isReducedMotion()) {
      const pending = [...closingIds];
      timersRef.current.forEach((id) => window.clearTimeout(id)); timersRef.current.clear();
      if (pending.length > 0) setClosingIds([]);
      for (const id of pending) closeRef.current(id);
      closeRef.current(tabId); return;
    }
    setClosingIds((prev) => [...prev, tabId]);
    timersRef.current.set(tabId, window.setTimeout(() => {
      timersRef.current.delete(tabId);
      setClosingIds((prev) => prev.filter((id) => id !== tabId));
      closeRef.current(tabId);
    }, TAB_EXIT_MS));
  };
  return (
    <div ref={roving.containerRef} className="wd-ch-tabstrip forma-roving-host" role="tablist" aria-label={lang === "fr" ? "Onglets" : "Tabs"}
      onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave} onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
      <RovingPill style={roving.pillStyle} className="wd-ch-tab-pill" />
      {controller.tabs.map((tab) => {
        const active = tab.id === controller.activeTabId, title = tab.title || deriveTabTitle(tab.url, lang), closing = closingIds.includes(tab.id);
        return (
          <div key={tab.id} className="wd-ch-tab" data-ch-flip={tab.id} data-active={active ? "true" : "false"} data-closing={closing ? "true" : "false"} aria-hidden={closing || undefined} inert={closing || undefined} {...HOLD}>
            <button type="button" role="tab" aria-selected={active} className="wd-ch-tab-select" title={title} {...HOLD} onClick={() => controller.selectTab(tab.id)}>
              <Favicon kind={tab.faviconKind} /><span className="wd-ch-tab-title">{title}</span>
            </button>
            <button type="button" className="wd-ch-tab-close" title={copy.closeTab} {...HOLD} aria-label={`${copy.closeTab}: ${title}`} onClick={() => handleCloseTab(tab.id)}>
              <X size={13} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <button type="button" className="wd-ch-newtab" data-ch-flip="newtab" title={copy.newTab} {...HOLD} aria-label={copy.newTab} onClick={controller.newTab}><Plus size={16} strokeWidth={2.2} aria-hidden="true" /></button>
      <div className="wd-ch-tabstrip-drag" aria-hidden="true" />
    </div>
  );
}
function ChromeOmnibox({ controller, lang }: { controller: ChromeController; lang: Lang }): JSX.Element {
  const { activeTab } = controller, copy = CHROME_UI_COPY[lang], displayed = formatAddressDisplay(activeTab.url);
  const [value, setValue] = useState(displayed), focusedRef = useRef(false), prevTabIdRef = useRef(activeTab.id);
  useEffect(() => {
    const tabChanged = prevTabIdRef.current !== activeTab.id; prevTabIdRef.current = activeTab.id;
    if (tabChanged || !focusedRef.current) setValue(displayed);
  }, [displayed, activeTab.id]);
  return (
    <form className="wd-ch-omnibox" role="search" onSubmit={(event) => { event.preventDefault(); controller.navigateActive(value.trim()); event.currentTarget.querySelector<HTMLInputElement>("input")?.blur(); }}>
      {activeTab.url.startsWith("https://") ? <Lock size={12} strokeWidth={2.2} className="wd-ch-omnibox-icon" aria-hidden="true" /> : <Search size={13} strokeWidth={2.2} className="wd-ch-omnibox-icon" aria-hidden="true" />}
      <input className="forma-field-flat" value={value} onChange={(event) => setValue(event.target.value)} onFocus={(event) => { if (!focusedRef.current) { focusedRef.current = true; event.currentTarget.select(); } }} onBlur={() => { focusedRef.current = false; }} placeholder={copy.address} aria-label={copy.address} spellCheck={false} autoComplete="off"
        onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setValue(displayed); event.currentTarget.blur(); } }} />
    </form>
  );
}
function ChromeNewTab({ controller, lang }: { controller: ChromeController; lang: Lang }): JSX.Element {
  const copy = CHROME_UI_COPY[lang], roving = useRovingHighlight(".wd-ch-shortcut");
  return (
    <div className="wd-ch-newtab-page"><div className="wd-ch-newtab-inner">
      <div className="wd-ch-wordmark" role="presentation" aria-hidden="true">{"Chrome".split("").map((letter, index) => <span key={index} style={{ color: CHROME_WORD_COLORS[index] }}>{letter}</span>)}</div>
      <form className="wd-ch-newtab-search" onSubmit={(event) => { event.preventDefault(); const q = String(new FormData(event.currentTarget).get("q") ?? "").trim(); if (q) controller.navigateActive(q); }}>
        <Search size={17} strokeWidth={2} aria-hidden="true" /><input className="forma-field-flat" name="q" placeholder={copy.search} aria-label={copy.search} autoComplete="off" spellCheck={false} />
      </form>
      <div ref={roving.containerRef} className="wd-ch-shortcuts forma-roving-host" role="group" aria-label={copy.shortcuts}
        onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave} onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
        <RovingPill style={roving.pillStyle} className="wd-ch-shortcut-pill" />
        {chromeBookmarks(lang).map((b) => (
          <button key={b.id} type="button" className="wd-ch-shortcut" title={b.title} onClick={() => controller.openUrl(b.url, b.title)}>
            <span className="wd-ch-shortcut-orb" style={{ "--wd-ch-accent": b.color } as CSSProperties}><Favicon kind={b.faviconKind} /></span><span>{b.shortLabel}</span>
          </button>
        ))}
      </div>
    </div></div>
  );
}
function LiveFrame({ controller, tab, frameRef }: { controller: ChromeController; tab: ChromeTabState; frameRef: RefObject<HTMLIFrameElement | null> }): JSX.Element {
  useEffect(() => { const watchdog = window.setTimeout(() => controller.markLoaded(tab.id), 12_000); return () => window.clearTimeout(watchdog); }, [controller.markLoaded, controller.reloadSeq, tab.id, tab.url]);
  return <div className="wd-ch-frame-wrap"><iframe ref={frameRef} key={`${tab.id}-${controller.reloadSeq}`} src={tab.url} title={tab.title} className="wd-ch-frame" onLoad={() => controller.markLoaded(tab.id)} referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" /></div>;
}
function ChromeBlocked({ controller, lang, tab, frameRef }: { controller: ChromeController; lang: Lang; tab: ChromeTabState; frameRef: RefObject<HTMLIFrameElement | null> }): JSX.Element {
  const copy = CHROME_UI_COPY[lang], [force, setForce] = useState(false), host = formatAddressDisplay(tab.url).split(/[/?#]/)[0] ?? tab.url;
  const noticePresent = usePanelPresence(!force, 190), exitPresent = usePanelPresence(force, 190);
  return (
    <>
      {force && <LiveFrame controller={controller} tab={tab} frameRef={frameRef} />}
      {noticePresent && (
        <div className="wd-ch-blocked" data-closing={force ? "true" : "false"} aria-hidden={force || undefined} inert={force || undefined}>
          <div className="wd-ch-blocked-card">
            <span className="wd-ch-blocked-icon" aria-hidden="true"><ShieldAlert size={22} strokeWidth={2} /></span><h2>{copy.blockedTitle}</h2>
            <p><strong className="wd-ch-blocked-host">{host}</strong> {copy.blockedBody}</p>
            <div className="wd-ch-blocked-actions">
              <button type="button" className="wd-ch-blocked-primary" onClick={() => controller.openUrl(wikipediaSearchUrl(host, lang))}><Search size={15} aria-hidden="true" />{copy.searchWiki}</button>
              <a className="wd-ch-blocked-secondary" href={tab.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" />{copy.openExternal}</a>
              <button type="button" className="wd-ch-blocked-try" onClick={() => setForce(true)}>{copy.tryAnyway}</button>
            </div>
          </div>
        </div>
      )}
      {exitPresent && (
        <button type="button" className="wd-ch-try-exit" data-closing={!force ? "true" : "false"} aria-hidden={!force || undefined} inert={!force || undefined} onClick={() => setForce(false)}>{copy.backToNotice}</button>
      )}
    </>
  );
}
export function WindowsChromeApp({ controller, lang, draggingWindow = false }: { controller: ChromeController; lang: Lang; draggingWindow?: boolean }): JSX.Element {
  const { activeTab, activeTabId, realChrome: real, connect, disconnect } = controller, copy = CHROME_UI_COPY[lang];
  const frameRef = useRef<HTMLIFrameElement | null>(null), viewRef = useRef<HTMLDivElement | null>(null), prevPlaceRef = useRef(`${activeTabId}:${activeTab.url}`), bootUrlRef = useRef(activeTab.url), { openUrl: queueLiveUrl } = real;
  const live = real.status === "live", realActive = live ? real.tabs.find((tab) => tab.id === real.activeTabId) ?? real.tabs[0] : undefined;
  const canBack = live ? realActive?.canBack === true : activeTab.historyIndex > 0, canForward = live ? realActive?.canForward === true : activeTab.historyIndex < activeTab.history.length - 1;
  const loading = live ? realActive?.loading === true : activeTab.loading, isNewTab = activeTab.url === CHROME_NEWTAB_URL, isDailyNotes = activeTab.url === CHROME_DAILY_NOTES_URL;
  useEffect(() => { const placeKey = `${activeTabId}:${activeTab.url}`; if (prevPlaceRef.current === placeKey) return; prevPlaceRef.current = placeKey; window.dispatchEvent(new CustomEvent("forma:link-place-change", { detail: { windowId: "chrome", tabId: activeTabId, url: activeTab.url } })); }, [activeTabId, activeTab.url]);
  useLinkProvider("chrome", {
    place: formatAddressDisplay(activeTab.url),
    read: () => {
      const dailyEl = isDailyNotes ? viewRef.current?.querySelector<HTMLElement>(".wd-daily-sheet") : null;
      const dailyTxt = (dailyEl?.innerText || dailyEl?.textContent || "").trim();
      const text = dailyTxt || realActive?.pageText?.trim() || (() => { try { return frameRef.current?.contentDocument?.body?.innerText?.trim() ?? ""; } catch { return ""; } })();
      const fr = lang === "fr";
      if (text) return `${fr ? "Page web :" : "Web page:"} ${activeTab.title}\n${fr ? "Adresse :" : "Address:"} ${activeTab.url}\n\n${text}`;
      return isNewTab ? "" : `${fr ? "Page web :" : "Web page:"} ${activeTab.title}\n${fr ? "Adresse :" : "Address:"} ${activeTab.url}`;
    },
  });
  useEffect(() => { connect(); const bootUrl = bootUrlRef.current; if (bootUrl && bootUrl !== CHROME_NEWTAB_URL && bootUrl !== CHROME_DAILY_NOTES_URL) queueLiveUrl(bootUrl); return () => disconnect(); }, [connect, disconnect, queueLiveUrl]);
  return (
    <div className="wd-ch">
      <div className="wd-ch-toolbar">
        <button type="button" className="wd-ch-tool" onClick={controller.goBack} disabled={!canBack} aria-label={copy.back} title={copy.back}><ArrowLeft size={16} strokeWidth={2.1} aria-hidden="true" /></button>
        <button type="button" className="wd-ch-tool" onClick={controller.goForward} disabled={!canForward} aria-label={copy.forward} title={copy.forward}><ArrowRight size={16} strokeWidth={2.1} aria-hidden="true" /></button>
        <button type="button" className="wd-ch-tool" onClick={controller.reload} aria-label={copy.reload} title={copy.reload}><RotateCw size={15} strokeWidth={2.1} className={loading ? "wd-ch-spin" : undefined} aria-hidden="true" /></button>
        <ChromeOmnibox controller={controller} lang={lang} />
      </div>
      <div ref={viewRef} className="wd-ch-viewport">
        <div className="wd-ch-progress" data-active={loading ? "true" : "false"} aria-hidden={loading ? undefined : true} role={loading ? "progressbar" : undefined} aria-label={loading ? copy.loading : undefined}><i /></div>
        {isDailyNotes ? <div style={{ height: "100%", overflow: "auto" }}><DailyNotesSheet lang={lang} /></div>
          : real.status === "offline" ? (
            isNewTab ? <ChromeNewTab controller={controller} lang={lang} />
              : isLikelyFrameBlocked(activeTab.url) ? <ChromeBlocked key={`${activeTab.id}-${activeTab.url}`} controller={controller} lang={lang} tab={activeTab} frameRef={frameRef} />
                : <LiveFrame key={activeTab.id} controller={controller} tab={activeTab} frameRef={frameRef} />
          ) : <LiveChromeView real={real} lang={lang} tabId={activeTabId} blocks={realActive?.pageBlocks} scrollY={realActive?.scrollY ?? 0} />}
        {draggingWindow && <div className="wd-ch-drag-shield" aria-hidden="true" />}
      </div>
    </div>
  );
}
