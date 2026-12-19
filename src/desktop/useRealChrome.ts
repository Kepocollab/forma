import { useCallback, useEffect, useRef, useState } from "react";
import type { ChromeBookmark } from "./chromeSites";
import { isNativeWebview } from "@/utils/nativeFetch";

export type RealChromeStatus = "connecting" | "live" | "offline";
export type RealChromeMouseAction = "move" | "down" | "up";
export type RealChromeButton = "left" | "middle" | "right";
export interface RealChromeBlock {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly kind?: "field" | "line" | "zone" | "media";
}
export interface RealChromeTab { id: string; url: string; title: string; loading: boolean; canBack: boolean; canForward: boolean; scrollY: number; pageText: string; pageBlocks: readonly RealChromeBlock[]; }
export interface RealChromeViewport { width: number; height: number; }
export interface RealChromeMouseInput { action: RealChromeMouseAction; x: number; y: number; button?: RealChromeButton; buttons?: number; clickCount?: number; }
export interface RealChromeWheelInput { x: number; y: number; deltaX: number; deltaY: number; }
export interface RealChromeKeyInput { action: "down" | "up"; key: string; code: string; keyCode: number; text?: string; modifiers?: number; }

export type RealChromeClientMessage =
  | { type: "navigate"; url: string } | { type: "newTab"; url?: string } | { type: "selectTab"; id: string } | { type: "closeTab"; id: string }
  | { type: "back" } | { type: "forward" } | { type: "reload" } | { type: "resize"; width: number; height: number; dpr: number }
  | ({ type: "mouse" } & RealChromeMouseInput) | ({ type: "wheel" } & RealChromeWheelInput)
  | ({ type: "key" } & RealChromeKeyInput) | { type: "paste"; text: string };

export interface RealChromeBridge {
  status: RealChromeStatus; tabs: RealChromeTab[]; activeTabId: string; viewport: RealChromeViewport; hasFrame: boolean;
  frameSize: RealChromeViewport | null; awaitingTabFrame: boolean;
  send: (payload: RealChromeClientMessage) => boolean; attachCanvas: (canvas: HTMLCanvasElement | null) => void;
  openUrl: (url: string) => void; navigate: (url: string) => void; newTab: (url?: string) => void;
  selectTab: (id: string) => void; closeTab: (id: string) => void; back: () => void; forward: () => void; reload: () => void;
  resize: (width: number, height: number) => void; mouse: (input: RealChromeMouseInput) => void;
  wheel: (input: RealChromeWheelInput) => void; key: (input: RealChromeKeyInput) => void; paste: (text: string) => void;
}

export const LIVE_BOOKMARKS: readonly ChromeBookmark[] = [
  { id: "duckduckgo", title: "DuckDuckGo", shortLabel: "DuckDuckGo", url: "https://duckduckgo.com/", faviconKind: "web", color: "#DE5833" },
  { id: "youtube", title: "YouTube", shortLabel: "YouTube", url: "https://www.youtube.com", faviconKind: "web", color: "#FF0033" },
  { id: "github", title: "GitHub", shortLabel: "GitHub", url: "https://github.com", faviconKind: "docs", color: "#24292F" },
  { id: "gmail", title: "Gmail", shortLabel: "Gmail", url: "https://mail.google.com", faviconKind: "web", color: "#EA4335" },
  { id: "wikipedia", title: "Wikipédia", shortLabel: "Wikipédia", url: "https://fr.wikipedia.org", faviconKind: "wiki", color: "#3F6285" },
  { id: "openstreetmap", title: "OpenStreetMap", shortLabel: "OpenStreetMap", url: "https://www.openstreetmap.org", faviconKind: "map", color: "#4F7A52" },
];

const CONNECT_TIMEOUT_MS = 4500;
const EMPTY_VIEWPORT: RealChromeViewport = { width: 1280, height: 720 };
const ADDRESS_INPUT = /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|(?:[\w-]+\.)+[a-z]{2,})(?::\d{2,5})?(?:[/?#]\S*)?$/i;
const LIVE_SHORTCUTS: Record<string, string> = {
  youtube: "https://www.youtube.com",
  github: "https://github.com",
  gmail: "https://mail.google.com",
  google: "https://www.google.com",
  reddit: "https://www.reddit.com",
  x: "https://x.com",
  twitter: "https://x.com",
  wikipedia: "https://fr.wikipedia.org",
  "wikipédia": "https://fr.wikipedia.org",
  maps: "https://www.openstreetmap.org",
  openstreetmap: "https://www.openstreetmap.org",
  figma: "https://www.figma.com",
  notion: "https://www.notion.so",
  chatgpt: "https://chatgpt.com",
  claude: "https://claude.ai",
  drive: "https://drive.google.com",
  calendar: "https://calendar.google.com",
  twitch: "https://www.twitch.tv",
  spotify: "https://open.spotify.com",
  linkedin: "https://www.linkedin.com",
  instagram: "https://www.instagram.com",
  vercel: "https://vercel.com",
};

export function resolveLiveOmnibox(raw: string): string {
  const input = raw.trim();
  try {
    if (/^https?:\/\//i.test(input)) return new URL(input).href;
    if (!/\s/.test(input) && ADDRESS_INPUT.test(input)) return new URL(`https://${input}`).href;
  } catch { /* fall through to shortcuts and search */ }
  const key = input.toLowerCase().replace(/\/+$/, "");
  const shortcut = Object.hasOwn(LIVE_SHORTCUTS, key) ? LIVE_SHORTCUTS[key] : undefined;
  if (shortcut) return shortcut;
  return `https://duckduckgo.com/?q=${encodeURIComponent(input)}`;
}
export function eventModifiers(event: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): number {
  return (event.altKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.metaKey ? 4 : 0) | (event.shiftKey ? 8 : 0);
}
export function keyText(event: KeyboardEvent): string | undefined {
  if (event.ctrlKey || event.metaKey) return undefined;
  if (event.key === "Enter") return "\r";
  return event.key.length === 1 ? event.key : undefined;
}
export function mouseButton(button: number): RealChromeButton { return button === 1 ? "middle" : button === 2 ? "right" : "left"; }

function isLocalChromeHost(): boolean {
  const cfg: unknown = import.meta.env.VITE_REAL_CHROME_WS_URL;
  if ((typeof cfg === "string" && cfg.trim().length > 0) || isNativeWebview()) return true;
  if (typeof window === "undefined") return false;
  return /^(?:localhost|127\.0\.0\.1|::1|\[::1\])$/i.test(window.location.hostname);
}
function resolveWsUrl(): string {
  const cfg: unknown = import.meta.env.VITE_REAL_CHROME_WS_URL;
  if (typeof cfg === "string" && cfg.trim().length > 0) return cfg.trim();
  return isNativeWebview() ? "ws://127.0.0.1:4321/ws-chrome" : `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws-chrome`;
}
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}
const BLOCK_KINDS = new Set<string>(["field", "line", "zone", "media"]);
function parseBlocks(value: unknown): readonly RealChromeBlock[] {
  if (!Array.isArray(value)) return [];
  const blocks: RealChromeBlock[] = [], clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
  for (const item of value.slice(0, 24)) {
    const b = asRecord(item);
    if (!b || typeof b.id !== "string" || typeof b.text !== "string" || !b.text.trim()) continue;
    const { x, y, w, h } = b;
    if (typeof x !== "number" || typeof y !== "number" || typeof w !== "number" || typeof h !== "number") continue;
    if (![x, y, w, h].every((n) => Number.isFinite(n))) continue;
    const kind = typeof b.kind === "string" && BLOCK_KINDS.has(b.kind) ? (b.kind as "field" | "line" | "zone" | "media") : undefined;
    blocks.push({ id: b.id, text: b.text.slice(0, 140), x: clamp(x, 0, 1), y: clamp(y, 0, 1), w: clamp(w, 0.01, 1), h: clamp(h, 0.01, 1), ...(kind ? { kind } : {}) });
  }
  return blocks;
}
function parseTabs(value: unknown): RealChromeTab[] {
  if (!Array.isArray(value)) return [];
  const tabs: RealChromeTab[] = [];
  for (const item of value) {
    const tab = asRecord(item);
    if (!tab || typeof tab.id !== "string" || typeof tab.url !== "string" || typeof tab.title !== "string") continue;
    const scrollY = typeof tab.scrollY === "number" && Number.isFinite(tab.scrollY) ? Math.max(0, Math.round(tab.scrollY)) : 0;
    tabs.push({ id: tab.id, url: tab.url, title: tab.title, loading: tab.loading === true, canBack: tab.canBack === true, canForward: tab.canForward === true, scrollY, pageText: typeof tab.pageText === "string" ? tab.pageText : "", pageBlocks: parseBlocks(tab.pageBlocks) });
  }
  return tabs;
}
function parseStateMessage(value: unknown): { activeTabId: string; viewport: RealChromeViewport; tabs: RealChromeTab[] } | null {
  const message = asRecord(value);
  if (!message || message.type !== "state" || typeof message.activeTabId !== "string") return null;
  const viewport = asRecord(message.viewport);
  const width = viewport?.width, height = viewport?.height;
  if (typeof width !== "number" || typeof height !== "number" || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  const roundedWidth = Math.round(width), roundedHeight = Math.round(height);
  if (roundedWidth <= 0 || roundedHeight <= 0) return null;
  return { activeTabId: message.activeTabId, viewport: { width: roundedWidth, height: roundedHeight }, tabs: parseTabs(message.tabs) };
}

export function useRealChrome(enabled: boolean, onWindowClosed?: () => void, onDisconnectUrl?: (url: string, title?: string) => void): RealChromeBridge {
  const [status, setStatus] = useState<RealChromeStatus>("connecting");
  const [tabs, setTabs] = useState<RealChromeTab[]>([]);
  const [activeTabId, setActiveTabId] = useState("");
  const [viewport, setViewport] = useState<RealChromeViewport>(EMPTY_VIEWPORT);
  const [hasFrame, setHasFrame] = useState(false);
  const [frameSize, setFrameSize] = useState<RealChromeViewport | null>(null);
  const [awaitingTabFrame, setAwaitingTabFrame] = useState(false);
  const statusRef = useRef<RealChromeStatus>("connecting"), socketRef = useRef<WebSocket | null>(null);
  const pendingUrlRef = useRef<string | null>(null), canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameSeqRef = useRef(0), hasFrameRef = useRef(false), frameSizeRef = useRef<RealChromeViewport | null>(null);
  const awaitingRef = useRef(false), tabFrameTimerRef = useRef(0), prevTabRef = useRef(""), lastLiveRef = useRef<{ url: string; title?: string } | null>(null);
  const onWindowClosedRef = useRef(onWindowClosed), onDisconnectRef = useRef(onDisconnectUrl);
  useEffect(() => { onWindowClosedRef.current = onWindowClosed; }, [onWindowClosed]);
  useEffect(() => { onDisconnectRef.current = onDisconnectUrl; }, [onDisconnectUrl]);
  const clearTabWait = useCallback(() => { window.clearTimeout(tabFrameTimerRef.current); tabFrameTimerRef.current = 0; if (awaitingRef.current) { awaitingRef.current = false; setAwaitingTabFrame(false); } }, []);
  const updateStatus = useCallback((next: RealChromeStatus) => { statusRef.current = next; setStatus(next); }, []);
  const attachCanvas = useCallback((canvas: HTMLCanvasElement | null) => { canvasRef.current = canvas; if (!canvas) frameSeqRef.current += 1; }, []);
  const paintFrame = useCallback(async (jpeg: Blob) => {
    const seq = ++frameSeqRef.current;
    try {
      const bitmap = await createImageBitmap(jpeg), canvas = canvasRef.current;
      if (seq !== frameSeqRef.current || !canvas) { bitmap.close(); return; }
      if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) { canvas.width = bitmap.width; canvas.height = bitmap.height; }
      const context = canvas.getContext("2d");
      if (!context) { bitmap.close(); return; }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const bw = bitmap.width, bh = bitmap.height;
      bitmap.close();
      if (!frameSizeRef.current || frameSizeRef.current.width !== bw || frameSizeRef.current.height !== bh) {
        frameSizeRef.current = { width: bw, height: bh }; setFrameSize({ width: bw, height: bh });
      }
      if (!hasFrameRef.current) { hasFrameRef.current = true; setHasFrame(true); }
      clearTabWait();
    } catch { /* drop corrupt or superseded frame */ }
  }, [clearTabWait]);

  useEffect(() => {
    frameSeqRef.current += 1; hasFrameRef.current = false; frameSizeRef.current = null; prevTabRef.current = ""; lastLiveRef.current = null;
    clearTabWait(); setHasFrame(false); setFrameSize(null); setTabs([]); setActiveTabId("");
    if (!enabled) { pendingUrlRef.current = null; updateStatus("connecting"); return; }
    if (!isLocalChromeHost()) { pendingUrlRef.current = null; updateStatus("offline"); return; }
    let disposed = false, opened = false, timer = 0;
    let socket: WebSocket | null = null;
    updateStatus("connecting");
    const fail = () => {
      if (disposed) return;
      window.clearTimeout(timer); pendingUrlRef.current = null; socketRef.current = null;
      if (socket) {
        socket.onopen = null; socket.onmessage = null; socket.onerror = null; socket.onclose = null;
        try { socket.close(); } catch { /* already closed */ }
        socket = null;
      }
      updateStatus("offline");
    };
    try { socket = new WebSocket(resolveWsUrl()); socket.binaryType = "arraybuffer"; } catch { updateStatus("offline"); return; }
    timer = window.setTimeout(() => { if (!opened) fail(); }, CONNECT_TIMEOUT_MS);
    socket.onopen = () => {
      if (disposed || !socket) return;
      opened = true; window.clearTimeout(timer); socketRef.current = socket; updateStatus("live");
      const pending = pendingUrlRef.current;
      if (pending) { pendingUrlRef.current = null; socket.send(JSON.stringify({ type: "navigate", url: pending })); }
    };
    socket.onmessage = (event: MessageEvent<unknown>) => {
      if (disposed) return;
      const data = event.data;
      if (typeof data === "string") {
        let message: unknown;
        try { message = JSON.parse(data); } catch { return; }
        if (asRecord(message)?.type === "windowClosed") { onWindowClosedRef.current?.(); return; }
        const parsed = parseStateMessage(message);
        if (parsed) {
          const active = parsed.tabs.find((t) => t.id === parsed.activeTabId);
          if (active && /^https?:\/\//i.test(active.url)) lastLiveRef.current = { url: active.url, title: active.title };
          if (prevTabRef.current && prevTabRef.current !== parsed.activeTabId) {
            window.clearTimeout(tabFrameTimerRef.current);
            awaitingRef.current = true; setAwaitingTabFrame(true);
            tabFrameTimerRef.current = window.setTimeout(() => { tabFrameTimerRef.current = 0; awaitingRef.current = false; setAwaitingTabFrame(false); }, 350);
          }
          prevTabRef.current = parsed.activeTabId;
          setTabs(parsed.tabs); setActiveTabId(parsed.activeTabId); setViewport(parsed.viewport);
        }
        return;
      }
      if (data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(data);
        if (bytes.length > 1 && (bytes[0] === 0x01 || bytes[0] === 0x02)) {
          void paintFrame(new Blob([data.slice(1)], { type: bytes[0] === 0x02 ? "image/png" : "image/jpeg" }));
        }
        return;
      }
      if (data instanceof Blob) {
        void data.arrayBuffer().then((buffer) => {
          if (disposed) return;
          const b0 = buffer.byteLength > 1 ? new Uint8Array(buffer)[0] : 0;
          if (b0 === 0x01 || b0 === 0x02) void paintFrame(new Blob([buffer.slice(1)], { type: b0 === 0x02 ? "image/png" : "image/jpeg" }));
        }).catch(() => undefined);
      }
    };
    socket.onerror = () => { if (!opened) fail(); };
    socket.onclose = () => {
      if (disposed) return;
      const wasOpen = opened && socketRef.current === socket;
      socketRef.current = null;
      if (wasOpen) {
        const saved = lastLiveRef.current;
        frameSeqRef.current += 1; hasFrameRef.current = false; frameSizeRef.current = null; pendingUrlRef.current = null;
        clearTabWait(); setHasFrame(false); setFrameSize(null);
        if (saved) onDisconnectRef.current?.(saved.url, saved.title);
        updateStatus("offline");
      }
      else if (!opened) fail();
    };
    return () => {
      disposed = true; frameSeqRef.current += 1; window.clearTimeout(timer); clearTabWait();
      if (socket) {
        socket.onopen = null; socket.onmessage = null; socket.onerror = null; socket.onclose = null;
        try { socket.close(); } catch { /* already closed */ }
      }
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [enabled, paintFrame, updateStatus, clearTabWait]);

  const send = useCallback((payload: RealChromeClientMessage): boolean => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try { socket.send(JSON.stringify(payload)); return true; } catch { return false; }
  }, []);

  const navigate = useCallback((url: string) => { send({ type: "navigate", url }); }, [send]);
  const openUrl = useCallback((url: string) => { if (!send({ type: "navigate", url }) && statusRef.current !== "offline") pendingUrlRef.current = url; }, [send]);
  const newTab = useCallback((url?: string) => { send(url ? { type: "newTab", url } : { type: "newTab" }); }, [send]);
  const selectTab = useCallback((id: string) => { send({ type: "selectTab", id }); }, [send]);
  const closeTab = useCallback((id: string) => { send({ type: "closeTab", id }); }, [send]);
  const back = useCallback(() => { send({ type: "back" }); }, [send]);
  const forward = useCallback(() => { send({ type: "forward" }); }, [send]);
  const reload = useCallback(() => { send({ type: "reload" }); }, [send]);
  const resize = useCallback((width: number, height: number) => { send({ type: "resize", width, height, dpr: Math.min(2, Math.max(1, window.devicePixelRatio || 1)) }); }, [send]);
  const mouse = useCallback((input: RealChromeMouseInput) => { send({ type: "mouse", ...input }); }, [send]);
  const wheel = useCallback((input: RealChromeWheelInput) => { send({ type: "wheel", ...input }); }, [send]);
  const key = useCallback((input: RealChromeKeyInput) => { send({ type: "key", ...input }); }, [send]);
  const paste = useCallback((text: string) => { send({ type: "paste", text }); }, [send]);

  return {
    status, tabs, activeTabId, viewport, hasFrame, frameSize, awaitingTabFrame, send, attachCanvas,
    openUrl, navigate, newTab, selectTab, closeTab, back, forward, reload,
    resize, mouse, wheel, key, paste,
  };
}
