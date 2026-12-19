/** Forma — real Google Chrome CDP streaming bridge (zero npm deps, 127.0.0.1 only). */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { attachWebSocketServer } from "./wsServer.mjs";
import { createTabManager, isScrollKey } from "./chromeBridgeTabs.mjs";

const HOST = "127.0.0.1", PORT = Number(process.env.FORMA_CHROME_PORT || 4321);
const IDLE_MS = Number(process.env.FORMA_CHROME_IDLE_MS || 60000), DEFAULT_URL = "https://duckduckgo.com/";
const viewport = { width: 1024, height: 640, dpr: 2 }, clients = new Set(), pendingCommands = [], pending = new Map();
let child = null, profileDir = null, cdpWs = null, nextCdpId = 0, ready = false, idleTimer = null, connectingPromise = null, commandChain = Promise.resolve();
const quiet = (p) => Promise.resolve(p).catch(() => null), numOr = (v, fb) => (Number.isFinite(Number(v)) ? Number(v) : fb);
const hostOf = (url) => { try { return new URL(url).hostname || url; } catch { return url; } };
const removeDir = (dir) => { if (!dir) return; try { rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 40 }); } catch {} };
const clearIdle = () => { if (idleTimer) clearTimeout(idleTimer); idleTimer = null; };
const safeUrl = (raw, fallback = null) => { if (typeof raw !== "string" || !raw.trim()) return fallback; try { const u = new URL(raw.trim()); return u.protocol === "http:" || u.protocol === "https:" ? u.href : fallback; } catch { return fallback; } };
function findChrome() {
  const c = [], home = os.homedir(); if (process.env.CHROME_BIN) c.push(process.env.CHROME_BIN);
  if (process.platform === "darwin") c.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", path.join(home, "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"), "/Applications/Chromium.app/Contents/MacOS/Chromium");
  else if (process.platform === "win32") { for (const b of [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA]) if (b) c.push(path.join(b, "Google", "Chrome", "Application", "chrome.exe"), path.join(b, "Microsoft", "Edge", "Application", "msedge.exe")); }
  else c.push("/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium");
  for (const bin of c) if (bin && existsSync(bin)) return bin;
  throw new Error("Google Chrome binary not found (set CHROME_BIN)");
}
function killTree(proc, signal) {
  if (!proc || !proc.pid) return;
  if (process.platform === "win32") { try { spawnSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" }); } catch {} try { proc.kill(); } catch {} return; }
  try { process.kill(-proc.pid, signal); } catch { try { proc.kill(signal); } catch {} }
}
function sendRaw(method, params = {}, sessionId) {
  if (!cdpWs || cdpWs.readyState !== 1) return null;
  const id = ++nextCdpId;
  try { cdpWs.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params })); return id; } catch { return null; }
}
const fire = (method, params = {}, sessionId) => { sendRaw(method, params, sessionId); };
function cdp(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = sendRaw(method, params, sessionId); if (id == null) return reject(new Error("CDP not connected"));
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
    pending.set(id, { resolve, reject, timer });
  });
}
function rejectPending(reason) { for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error(reason)); } pending.clear(); }
const applyMetrics = (tab) => (tab && tab.sessionId ? quiet(cdp("Emulation.setDeviceMetricsOverride", { width: viewport.width, height: viewport.height, screenWidth: viewport.width, screenHeight: viewport.height, deviceScaleFactor: viewport.dpr, mobile: false }, tab.sessionId)) : Promise.resolve());
async function stopStream(tab) { if (!tab) return; tab.streaming = false; if (tab.sessionId) await quiet(cdp("Page.stopScreencast", {}, tab.sessionId)); }
async function startStream(tab) { if (!tab || !tab.sessionId) return; const res = await quiet(cdp("Page.startScreencast", { format: "png", maxWidth: Math.round(viewport.width * viewport.dpr), maxHeight: Math.round(viewport.height * viewport.dpr), everyNthFrame: 1 }, tab.sessionId)); tab.streaming = res !== null; }
const snapshotJson = () => JSON.stringify({ type: "state", activeTabId: tabMgr.getActiveId(), viewport: { ...viewport }, tabs: tabMgr.serializeTabs() });
const broadcast = (msg) => { if (!clients.size) return; for (const c of clients) { try { c.sendText(msg); } catch {} } };
const pushState = () => broadcast(snapshotJson());
const tabMgr = createTabManager({ cdp, fire, quiet, hostOf, applyMetrics, stopStream, startStream, pushState, onWindowClosed: () => broadcast(JSON.stringify({ type: "windowClosed" })) });
function resetState() { ready = false; connectingPromise = null; clearIdle(); const ws = cdpWs; cdpWs = null; if (ws) { try { ws.close(); } catch {} } rejectPending("Chrome stopped"); tabMgr.reset(); pendingCommands.length = 0; }
function shutdownChrome() {
  const proc = child, dir = profileDir; child = null; profileDir = null; resetState();
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) { removeDir(dir); return; }
  killTree(proc, "SIGTERM"); const timer = setTimeout(() => { killTree(proc, "SIGKILL"); removeDir(dir); }, 1200); timer.unref?.();
  proc.once("exit", () => { clearTimeout(timer); removeDir(dir); });
}
const cleanupSync = () => { const proc = child, dir = profileDir; child = null; profileDir = null; clearIdle(); if (proc) killTree(proc, "SIGKILL"); removeDir(dir); };
function spawnChromeAndWait() {
  return new Promise((resolve, reject) => {
    profileDir = mkdtempSync(path.join(os.tmpdir(), "forma-chrome-"));
    const args = ["--headless=new", "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-extensions", "--disable-default-apps", "--disable-background-networking", "--disable-background-timer-throttling", "--window-size=1920,1200", "--force-device-scale-factor=2", "--high-dpi-support=1", "--mute-audio", "--remote-allow-origins=*", `--user-data-dir=${profileDir}`, "about:blank"];
    let proc, stderr = "", done = false, timer = null;
    const settle = (err, url) => { if (done) return; done = true; clearTimeout(timer); if (!err) return resolve(url); if (child === proc) child = null; killTree(proc, "SIGKILL"); reject(err); };
    try { proc = spawn(findChrome(), args, { stdio: ["ignore", "ignore", "pipe"], detached: process.platform !== "win32" }); } catch (err) { reject(err); return; }
    child = proc; timer = setTimeout(() => settle(new Error("Timed out waiting for Chrome DevTools")), 15000);
    proc.stderr.on("data", (chunk) => { if (done) return; stderr = (stderr + chunk.toString("utf8")).slice(-8192); const m = stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/\S+)/); if (m) settle(null, m[1]); });
    proc.once("error", (err) => settle(err));
    proc.once("exit", (code, signal) => { if (!done) return settle(new Error(`Chrome exited early (${code ?? signal})`)); if (child !== proc) return; const dir = profileDir; child = null; profileDir = null; resetState(); removeDir(dir); });
  });
}
function handleScreencastFrame(sessionId, params) {
  fire("Page.screencastFrameAck", { sessionId: params.sessionId }, sessionId);
  const tab = tabMgr.tabs.find((t) => t.sessionId === sessionId);
  if (!tab || tab.id !== tabMgr.getActiveId() || !clients.size || typeof params.data !== "string") return;
  const metaY = params.metadata && Number(params.metadata.scrollOffsetY);
  if (Number.isFinite(metaY) && Math.round(metaY) !== Math.round(tab.scrollY || 0)) tabMgr.scheduleScrollSync(tab);
  const img = Buffer.from(params.data, "base64"); if (img.length < 4) return;
  const frame = Buffer.allocUnsafe(img.length + 1); frame[0] = img[0] === 0x89 && img[1] === 0x50 ? 2 : 1; img.copy(frame, 1);
  for (const client of clients) if (client.bufferedAmount <= 4 * 1024 * 1024) { try { client.sendBinary(frame); } catch {} }
}
function connectCdp(url) {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket !== "function") { reject(new Error("Built-in WebSocket unavailable (Node 22+ required)")); return; }
    const ws = new WebSocket(url), timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error("CDP connect timeout")); }, 10000);
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("CDP socket failed")); }, { once: true });
    ws.addEventListener("open", () => {
      clearTimeout(timer); cdpWs = ws;
      ws.addEventListener("message", (event) => {
        if (typeof event.data !== "string") return; let msg; try { msg = JSON.parse(event.data); } catch { return; }
        if (msg.id !== undefined) {
          const entry = pending.get(msg.id); if (!entry) return;
          pending.delete(msg.id); clearTimeout(entry.timer);
          if (msg.error) entry.reject(new Error(msg.error.message || "CDP error")); else entry.resolve(msg.result || {}); return;
        }
        if (msg.method === "Page.screencastFrame") handleScreencastFrame(msg.sessionId, msg.params || {});
        else if (msg.method) tabMgr.handleCdpEvent(msg.method, msg.params || {}, msg.sessionId);
      });
      ws.addEventListener("close", () => { if (cdpWs !== ws) return; cdpWs = null; rejectPending("CDP socket closed"); if (child) shutdownChrome(); });
      resolve(ws);
    }, { once: true });
  });
}
async function resize(cmd) {
  const w = Math.round(Number(cmd.width)), h = Math.round(Number(cmd.height)); if (!Number.isFinite(w) || !Number.isFinite(h)) return;
  viewport.width = Math.min(2560, Math.max(320, w)); viewport.height = Math.min(1600, Math.max(240, h));
  viewport.dpr = Math.min(2, Math.max(1, numOr(cmd.dpr, viewport.dpr)));
  const tab = tabMgr.getActive();
  if (tab) { await stopStream(tab); await applyMetrics(tab); await startStream(tab); pushState(); await tabMgr.syncBlocks(tab); return; }
  pushState();
}
function handleInput(cmd) {
  const active = tabMgr.getActive(), sid = active && active.sessionId, ev = (m, p) => fire(m, p, sid);
  if (!sid || !active) return;
  if (cmd.type === "paste") { ev("Input.insertText", { text: String(cmd.text ?? "") }); return; }
  if (cmd.type === "wheel") { ev("Input.dispatchMouseEvent", { type: "mouseWheel", x: numOr(cmd.x, viewport.width / 2), y: numOr(cmd.y, viewport.height / 2), deltaX: numOr(cmd.deltaX, 0), deltaY: numOr(cmd.deltaY, 0) }); tabMgr.scheduleScrollSync(active); return; }
  if (cmd.type === "mouse") {
    const x = Number(cmd.x), y = Number(cmd.y); if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (cmd.action === "move") { ev("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: Number(cmd.buttons) || 0 }); return; }
    if (cmd.action !== "down" && cmd.action !== "up") return;
    const button = cmd.button === "right" || cmd.button === "middle" ? cmd.button : "left", mask = button === "right" ? 2 : button === "middle" ? 4 : 1, pressed = cmd.action === "down";
    ev("Input.dispatchMouseEvent", { type: pressed ? "mousePressed" : "mouseReleased", x, y, button, buttons: cmd.buttons !== undefined ? Number(cmd.buttons) || 0 : pressed ? mask : 0, clickCount: Number(cmd.clickCount) || 1 });
    if (!pressed) { tabMgr.scheduleScrollSync(active); tabMgr.scheduleMeta(active, 280); }
    return;
  }
  if (cmd.type !== "key") return;
  const modifiers = Number(cmd.modifiers) || 0, keyCode = Number(cmd.keyCode) || 0;
  const base = { key: typeof cmd.key === "string" ? cmd.key : "", code: typeof cmd.code === "string" ? cmd.code : "", windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers };
  if (cmd.action === "up") { ev("Input.dispatchKeyEvent", { ...base, type: "keyUp" }); return; }
  if (cmd.action !== "down") return;
  const text = typeof cmd.text === "string" ? cmd.text : "", noCtrlMeta = (modifiers & 6) === 0;
  if (text.length === 1 && text !== "\r" && noCtrlMeta) { ev("Input.insertText", { text }); if (isScrollKey(text)) tabMgr.scheduleScrollSync(active); return; }
  if (text === "\r" || base.key === "Enter") { ev("Input.dispatchKeyEvent", { ...base, type: "rawKeyDown", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }); ev("Input.dispatchKeyEvent", { ...base, type: "char", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }); tabMgr.scheduleMeta(active, 280); return; }
  ev("Input.dispatchKeyEvent", { ...base, type: "rawKeyDown" }); if (isScrollKey(base.key)) tabMgr.scheduleScrollSync(active);
}
async function runCommand(cmd) {
  if (!cmd || typeof cmd !== "object") return;
  const type = cmd.type;
  if (type === "mouse" || type === "wheel" || type === "key" || type === "paste") { handleInput(cmd); return; }
  if (type === "navigate" || type === "init") {
    const tab = tabMgr.getActive(), url = safeUrl(cmd.url); if (!tab || !url) return;
    tabMgr.clearTabPage(tab); tab.loading = true; tab.url = url; tab.title = hostOf(url); pushState();
    const res = await quiet(cdp("Page.navigate", { url }, tab.sessionId)); if (res && res.errorText) { tab.loading = false; tabMgr.scheduleMeta(tab, 80); }
  } else if (type === "newTab") await tabMgr.createTab(tabMgr.tabs.length ? safeUrl(cmd.url, DEFAULT_URL) : DEFAULT_URL, true);
  else if (type === "selectTab") { if (tabMgr.tabs.some((t) => t.id === cmd.id)) await tabMgr.activateTab(cmd.id); }
  else if (type === "closeTab") await tabMgr.closeTab(cmd.id);
  else if (type === "resize") await resize(cmd);
  else if (type === "reload") { const tab = tabMgr.getActive(); if (!tab) return; tabMgr.clearTabPage(tab); tab.loading = true; pushState(); await quiet(cdp("Page.reload", {}, tab.sessionId)); }
  else if (type === "back" || type === "forward") {
    const tab = tabMgr.getActive(); if (!tab) return;
    const hist = await quiet(cdp("Page.getNavigationHistory", {}, tab.sessionId)), entries = (hist && hist.entries) || [];
    const index = ((hist && hist.currentIndex) || 0) + (type === "back" ? -1 : 1); if (!hist || index < 0 || index >= entries.length) return;
    const entry = entries[index]; tabMgr.clearTabPage(tab); await quiet(cdp("Page.navigateToHistoryEntry", { entryId: entry.id }, tab.sessionId));
    tab.loading = true; tab.url = entry.url || tab.url; tab.title = entry.title || hostOf(tab.url); tab.canBack = index > 0; tab.canForward = index < entries.length - 1; pushState();
  }
}
const enqueue = (task) => (commandChain = commandChain.then(task).catch(() => {}));
const dispatch = (cmd) => enqueue(() => runCommand(cmd));
function goIdle() { clearIdle(); enqueue(async () => { if (!clients.size) await stopStream(tabMgr.getActive()); }); idleTimer = setTimeout(() => { idleTimer = null; if (!clients.size) shutdownChrome(); }, IDLE_MS); idleTimer.unref?.(); }
function resumeStream() { enqueue(async () => { if (!ready || !clients.size) return; const tab = tabMgr.getActive(); if (tab && !tab.streaming) await startStream(tab); }); }
function ensureSession() {
  if (ready) return Promise.resolve(); if (connectingPromise) return connectingPromise;
  connectingPromise = (async () => {
    await connectCdp(await spawnChromeAndWait());
    const info = await quiet(cdp("Target.getTargets")), stale = info ? (info.targetInfos || []).filter((t) => t.type === "page").map((t) => t.targetId) : [];
    const idx = pendingCommands.findIndex((c) => c && ["navigate", "newTab", "init"].includes(c.type) && (c.type === "newTab" || safeUrl(c.url)));
    const initialUrl = (idx >= 0 && (safeUrl(pendingCommands[idx].url) || DEFAULT_URL)) || DEFAULT_URL; if (idx >= 0) pendingCommands.splice(idx, 1);
    await tabMgr.createTab(initialUrl, true); for (const targetId of stale) fire("Target.closeTarget", { targetId });
    while (pendingCommands.length) await quiet(runCommand(pendingCommands.shift())); ready = true;
  })();
  connectingPromise.catch((err) => { console.error(`[chrome-bridge] launch failed: ${err && err.message ? err.message : err}`); shutdownChrome(); });
  return connectingPromise;
}
function handleConnection(client) {
  clients.add(client); clearIdle(); client.onClose(() => { clients.delete(client); if (!clients.size) goIdle(); });
  client.onMessage((raw, isBinary) => {
    if (isBinary || typeof raw !== "string") return; let cmd; try { cmd = JSON.parse(raw); } catch { return; }
    if (!cmd || typeof cmd !== "object") return; if (ready) dispatch(cmd); else { pendingCommands.push(cmd); ensureSession().catch(() => {}); }
  });
  if (ready) { if (!tabMgr.tabs.length) enqueue(async () => { if (!tabMgr.tabs.length) await tabMgr.createTab(DEFAULT_URL, true); }); try { client.sendText(snapshotJson()); } catch {} resumeStream(); }
  else ensureSession().catch(() => {});
}
const server = http.createServer((req, res) => {
  if (req.method === "GET" && (req.url || "/").split("?")[0] === "/health") {
    const body = JSON.stringify({ ok: true, mode: "real-chrome" });
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store", "content-length": Buffer.byteLength(body) }); res.end(body); return;
  }
  res.writeHead(404, { "content-type": "text/plain" }); res.end("Not found");
});
const wsBridge = attachWebSocketServer(server, { onConnection: handleConnection });
const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) { const stop = () => { try { wsBridge.close(); } catch {} try { server.close(); } catch {} cleanupSync(); process.exit(0); };
  server.on("error", (err) => { console.error(`[chrome-bridge] server error: ${err.message}`); cleanupSync(); process.exit(1); });
  server.listen(PORT, HOST, () => console.log(`[chrome-bridge] listening on http://${HOST}:${PORT} (real-chrome)`));
  process.on("SIGINT", stop); process.on("SIGTERM", stop); process.on("exit", cleanupSync); }
export { server, shutdownChrome };
