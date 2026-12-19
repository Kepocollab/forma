/**
 * Tab state, monotonic anti-race block/meta syncing, scroll triggers, and CDP event routing
 * for Forma's real Google Chrome bridge. Zero npm dependencies.
 */
import { PAGE_BLOCKS_EXPR, PAGE_EXTRACT_EXPR } from "./chromePageExtract.mjs";

const SCROLL_KEYS = new Set([" ", "Space", "PageDown", "PageUp", "Home", "End", "ArrowUp", "ArrowDown"]);
const clamp01 = (v, fb) => { const n = Number(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fb; };
const round4 = (v) => Math.round(v * 10000) / 10000;

export function normalizeBlocks(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 24).map((b, i) => {
    const o = b && typeof b === "object" ? b : {};
    const x = round4(clamp01(o.x, 0)), y = round4(clamp01(o.y, 0));
    const w = round4(Math.min(Math.max(0.01, clamp01(o.w, 0.01)), Math.max(0.01, 1 - x)));
    const h = round4(Math.min(Math.max(0.01, clamp01(o.h, 0.01)), Math.max(0.01, 1 - y)));
    const kind = o.kind === "field" || o.kind === "line" || o.kind === "zone" || o.kind === "media" ? o.kind : "zone";
    const text = typeof o.text === "string" ? o.text.slice(0, 140) : "";
    return { id: typeof o.id === "string" && o.id ? o.id : `cb${i + 1}`, text, x, y, w, h, kind };
  }).filter((b) => b.text);
}

export function isScrollKey(key) {
  return SCROLL_KEYS.has(key);
}

function docRouteKey(url) {
  if (!url) return "";
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}${u.search}`;
  } catch {
    const hash = url.indexOf("#");
    return hash >= 0 ? url.slice(0, hash) : url;
  }
}

export function createTabManager({ cdp, fire, quiet, hostOf, pushState, stopStream, startStream, applyMetrics, onWindowClosed }) {
  const tabs = [];
  let activeTabId = null;

  const getActive = () => tabs.find((t) => t.id === activeTabId) || null;
  const clearTabTimers = (tab) => {
    clearTimeout(tab.metaTimer);
    clearTimeout(tab.scrollTimer);
    clearTimeout(tab.scrollSettle);
    clearTimeout(tab.scrollInertia);
    clearTimeout(tab.hydrateTimer);
    tab.metaTimer = tab.scrollTimer = tab.scrollSettle = tab.scrollInertia = tab.hydrateTimer = null;
  };
  const clearTabPage = (tab) => {
    clearTabTimers(tab);
    tab.navSeq = (tab.navSeq || 0) + 1;
    tab.blockSeq = (tab.blockSeq || 0) + 1;
    tab.pageBlocks = [];
    tab.pageText = "";
    tab.scrollY = 0;
  };
  const reset = () => {
    for (const tab of tabs) clearTabTimers(tab);
    tabs.length = 0;
    activeTabId = null;
  };
  const serializeTabs = () => tabs.map(({ id, url, title, loading, canBack, canForward, pageText, pageBlocks, scrollY }) => ({
    id, url, title, loading, canBack, canForward,
    pageText: pageText || "",
    pageBlocks: Array.isArray(pageBlocks) ? pageBlocks : [],
    scrollY: Number(scrollY) || 0,
  }));

  async function syncBlocks(tab) {
    if (!tab || !tab.sessionId || !tabs.includes(tab)) return;
    const navSeq = tab.navSeq || 0;
    const blockSeq = (tab.blockSeq || 0) + 1;
    tab.blockSeq = blockSeq;
    const res = await quiet(cdp("Runtime.evaluate", { expression: PAGE_BLOCKS_EXPR, returnByValue: true }, tab.sessionId));
    const val = res && res.result && res.result.value;
    if (!val || typeof val !== "object" || !tabs.includes(tab)) return;
    if ((tab.navSeq || 0) !== navSeq || (tab.blockSeq || 0) !== blockSeq) return;
    if (Array.isArray(val.blocks)) tab.pageBlocks = normalizeBlocks(val.blocks);
    tab.scrollY = Number.isFinite(Number(val.scrollY)) ? Math.round(Number(val.scrollY)) : 0;
    pushState();
  }

  function scheduleScrollSync(tab) {
    if (!tab || !tab.sessionId || !tabs.includes(tab)) return;
    if (!tab.scrollTimer) { tab.scrollTimer = setTimeout(() => { tab.scrollTimer = null; void syncBlocks(tab); }, 60); tab.scrollTimer.unref?.(); }
    clearTimeout(tab.scrollSettle);
    tab.scrollSettle = setTimeout(() => { tab.scrollSettle = null; void syncBlocks(tab); }, 110);
    tab.scrollSettle.unref?.();
    clearTimeout(tab.scrollInertia);
    tab.scrollInertia = setTimeout(() => { tab.scrollInertia = null; void syncBlocks(tab); }, 280);
    tab.scrollInertia.unref?.();
  }

  async function refreshMeta(tab) {
    if (!tab || !tab.sessionId || !tabs.includes(tab)) return;
    const navSeq = tab.navSeq || 0;
    const hist = await quiet(cdp("Page.getNavigationHistory", {}, tab.sessionId));
    const entries = (hist && hist.entries) || [], index = (hist && hist.currentIndex) || 0, entry = entries[index];
    if (!hist || !tabs.includes(tab) || (tab.navSeq || 0) !== navSeq) return;
    if (entry) {
      if (entry.url && entry.url.startsWith("chrome-error:")) {
        clearTabPage(tab);
        tab.url = entry.url;
        if (entry.title) tab.title = entry.title;
        pushState();
        return;
      }
      if (entry.url) tab.url = entry.url;
      if (entry.title) tab.title = entry.title;
    }
    tab.canBack = index > 0;
    tab.canForward = index < entries.length - 1;
    const blockSeq = (tab.blockSeq || 0) + 1;
    tab.blockSeq = blockSeq;
    const pageRes = await quiet(cdp("Runtime.evaluate", { expression: PAGE_EXTRACT_EXPR, returnByValue: true }, tab.sessionId));
    if (!tabs.includes(tab) || (tab.navSeq || 0) !== navSeq) return;
    const pageVal = pageRes && pageRes.result && pageRes.result.value;
    if (typeof pageVal === "string") tab.pageText = pageVal;
    else if (pageVal && typeof pageVal === "object") {
      if (typeof pageVal.text === "string") tab.pageText = pageVal.text;
      // Only commit blocks/scrollY if no newer scroll/resize sync superseded this extract.
      if ((tab.blockSeq || 0) === blockSeq) {
        tab.pageBlocks = normalizeBlocks(pageVal.blocks);
        if (Number.isFinite(Number(pageVal.scrollY))) tab.scrollY = Math.round(Number(pageVal.scrollY));
      }
    }
    pushState();
  }

  const scheduleMeta = (tab, delay) => {
    clearTimeout(tab.metaTimer);
    tab.metaTimer = setTimeout(() => { tab.metaTimer = null; void refreshMeta(tab); }, delay);
    tab.metaTimer.unref?.();
  };
  const scheduleHydrate = (tab, delay = 900) => {
    clearTimeout(tab.hydrateTimer);
    tab.hydrateTimer = setTimeout(() => { tab.hydrateTimer = null; void refreshMeta(tab); }, delay);
    tab.hydrateTimer.unref?.();
  };

  function handleCdpEvent(method, params, sessionId) {
    const tab = tabs.find((t) => t.sessionId === sessionId);
    if (!tab) return;
    const frame = params.frame, main = !tab.mainFrameId || !params.frameId || params.frameId === tab.mainFrameId;
    if (method === "Page.frameNavigated" && frame && !frame.parentId) {
      tab.mainFrameId = frame.id;
      const nextUrl = frame.url || "";
      if (nextUrl && nextUrl !== tab.url) { clearTabPage(tab); tab.url = nextUrl; pushState(); }
      scheduleMeta(tab, 70);
    } else if (method === "Page.loadEventFired") {
      tab.loading = false; void refreshMeta(tab); scheduleHydrate(tab, 900);
    } else if (method === "Page.frameStartedLoading" && main) {
      if (!tab.loading) { tab.loading = true; pushState(); }
    } else if (method === "Page.frameStoppedLoading" && main) {
      tab.loading = false; scheduleMeta(tab, 60); scheduleHydrate(tab, 900);
    } else if (method === "Page.navigatedWithinDocument" && main) {
      const nextUrl = params.url || "";
      if (nextUrl && docRouteKey(nextUrl) !== docRouteKey(tab.url)) {
        clearTabPage(tab); tab.url = nextUrl; pushState(); scheduleMeta(tab, 70);
      } else {
        if (nextUrl) tab.url = nextUrl;
        scheduleScrollSync(tab);
      }
    }
  }

  async function activateTab(id) {
    const next = tabs.find((t) => t.id === id), prev = tabs.find((t) => t.id === activeTabId);
    if (!next) return;
    if (prev && prev.id !== next.id) await stopStream(prev);
    activeTabId = next.id;
    await quiet(cdp("Target.activateTarget", { targetId: next.id }));
    await quiet(cdp("Page.bringToFront", {}, next.sessionId));
    await applyMetrics(next);
    await stopStream(next);
    await startStream(next);
    pushState();
    await syncBlocks(next);
  }

  async function createTab(url, activate) {
    let targetId, sessionId;
    try { ({ targetId } = await cdp("Target.createTarget", { url })); ({ sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true })); }
    catch { if (targetId) fire("Target.closeTarget", { targetId }); return null; }
    const tab = {
      id: targetId, sessionId, url, title: hostOf(url), loading: true, canBack: false, canForward: false,
      streaming: false, mainFrameId: null, pageText: "", pageBlocks: [], scrollY: 0, navSeq: 0, blockSeq: 0,
      metaTimer: null, hydrateTimer: null, scrollTimer: null, scrollSettle: null, scrollInertia: null,
    };
    tabs.push(tab);
    await quiet(cdp("Page.enable", {}, sessionId));
    const rs = await quiet(cdp("Runtime.evaluate", { expression: "location.href + '|' + document.readyState", returnByValue: true }, sessionId));
    if (rs && rs.result && typeof rs.result.value === "string" && rs.result.value.endsWith("|complete") && !rs.result.value.startsWith("about:blank")) tab.loading = false;
    await applyMetrics(tab);
    if (activate) await activateTab(tab.id); else pushState();
    scheduleMeta(tab, 80);
    return tab;
  }

  async function closeTab(id) {
    const index = tabs.findIndex((t) => t.id === id);
    if (index === -1) return;
    const tab = tabs[index], wasActive = activeTabId === id;
    clearTabTimers(tab);
    tabs.splice(index, 1);
    if (!tabs.length) {
      activeTabId = null;
      await quiet(cdp("Target.closeTarget", { targetId: id }));
      onWindowClosed();
      return;
    }
    const neighbor = tabs[index] || tabs[index - 1];
    if (wasActive) activeTabId = null;
    await quiet(cdp("Target.closeTarget", { targetId: id }));
    if (wasActive && neighbor) await activateTab(neighbor.id); else pushState();
  }

  return {
    tabs, getActiveId: () => activeTabId, getActive, reset, serializeTabs,
    clearTabPage, syncBlocks, scheduleScrollSync, scheduleMeta, handleCdpEvent,
    activateTab, createTab, closeTab,
  };
}
