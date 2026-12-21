/**
 * Opt-in diagnostics for the native overlay (`FORMA_NATIVE_DIAG=1`): observes the DOM for
 * reveal, dock, chat `+` menu, tool drawing, linkable windows and link liquid transitions,
 * reporting them with frame-window stats through `diagSampler`. Never changes app behavior.
 */
import { createFrameSampler, createSnapshotter, emit, itemsOf, q, qa, r1, rectOf, type DiagWindow, type Rect } from "./diagSampler";
import { realWindowTargets } from "../link/windowTargets";

type ToolKind = "notebook" | "rich" | "outil";
interface ToolTrack { kind: ToolKind; toolId: string; state: string; renderedAt: number; drawStart: number; drawn: boolean }

const TOOL_SEL = ".nb-board-box, .rich-draw-card, .outil-frame";
const TOOL_CLOSE_SEL = '.nb-board-box .notebook-close-btn, .rich-draw-card > button[aria-label], .outil-frame .outil-close, [data-testid="widget-action-close"]';
const HIT_SEL = '[data-native-hit], .ns-handle, .ns-pop, .fs-popup, [data-testid="forma-home-input"], [data-testid="source-attach-btn"], .wd-win, .trait-hit';
let installed = false;

export function installNativeDiag(): void {
  const win = window as DiagWindow;
  if (installed || win.__FORMA_NATIVE_DIAG__ !== true) return;
  installed = true;
  const t0 = performance.now(), reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  emit("diag_ready", { vw: window.innerWidth, vh: window.innerHeight, dpr: window.devicePixelRatio, reduced, path: location.pathname }, t0);
  const sampler = createFrameSampler(), stats = sampler.stats;
  window.addEventListener("error", (e: ErrorEvent) => emit("js_error", { message: String(e.message ?? "").slice(0, 180), src: String(e.filename ?? "").slice(-80), line: e.lineno ?? 0 }));
  window.addEventListener("unhandledrejection", (e: PromiseRejectionEvent) => {
    const r = e.reason as unknown;
    emit("js_rejection", { reason: String(r instanceof Error ? `${r.name}: ${r.message}` : r).slice(0, 220) });
  });
  // WKWebView snapshots are opt-in separately (FORMA_LIVE_SNAPSHOTS=1); off keeps frame timing clean.
  const snap = win.__FORMA_NATIVE_SNAPSHOTS__ === true ? createSnapshotter() : (_name: string, _delayMs: number): void => undefined;

  let revealStart: number | null = null, curtainT: number | null = null, startSource = "none", revealDone = false, stageOpenT = 0, idleSent = false, warmStep = "";
  let lastHover: string | null = null, dockOpen = false, dockCloseStart: number | null = null, chatOpenNow = false, attachOpen = false, lastSources = "";
  const tools = new Map<Element, ToolTrack>(), wins = new Map<Element, string>();
  let linkPhase = "idle", linkActive = false, linkWinT = 0, lastPathLen = -1, lastCardText = "";

  const markReveal = (source: string, now: number): void => {
    if (revealStart !== null || revealDone) return;
    revealStart = now; startSource = source; emit("reveal_start", { source }, now);
    snap("burn", 520);
  };
  window.addEventListener("forma-launch", (e: Event) => {
    const detail = (e as CustomEvent<{ prompt?: string } | undefined>).detail, now = performance.now();
    emit("reveal_launch", { hasPrompt: Boolean(detail?.prompt) }, now); markReveal("launch", now);
  }, true);
  window.addEventListener("forma:link-read", (e: Event) => {
    const d = (e as CustomEvent<Record<string, unknown>>).detail ?? {};
    emit("link_read", { windowId: d.windowId, kind: d.kind, blocks: d.blocks, trusted: d.trusted, masked: d.masked, reason: d.reason, app: d.app, sample: d.sample });
  }, true);
  document.addEventListener("pointerover", (e: Event) => {
    const item = e.target instanceof Element ? e.target.closest(".ns-pop .ns-item") : null;
    if (!item) { lastHover = null; return; }
    const text = (item.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
    if (text && text !== lastHover) { lastHover = text; emit("dock_hover", { text }); }
  }, true);
  if (q('[data-testid="native-curtain"]')?.getAttribute("data-revealing") === "true") markReveal("curtain-missed", t0);

  const keyRects = (): Record<string, Rect | null> => ({
    orb: rectOf(q('[data-testid="desktop-companion-orb"]')), orb_hit: rectOf(q('[data-testid="desktop-companion-orb"] .trait-hit')),
    dock_handle: rectOf(q('[data-testid="native-dock-handle"]')), dock_popup: rectOf(q(".ns-pop:not([data-closing='true'])")),
    chat_slot: rectOf(q(".wd-desktop-chat-slot")), chat_bar: rectOf(q(".wd-desktop-chat-slot .forma-lq-bar")), chat_input: rectOf(q('[data-testid="forma-home-input"]')),
    attach_btn: rectOf(q('[data-testid="source-attach-btn"]')), attach_menu: rectOf(q('[data-testid="source-attach-menu"]:not([data-closing="true"])')), sources_tray: rectOf(q(".forma-lq-sources")),
    tool: rectOf(q(TOOL_SEL)), tool_close: rectOf(q(TOOL_CLOSE_SEL)), chrome_win: rectOf(q('.wd-win[data-app="chrome"]')),
    link_card: rectOf(q(".rp-card")), link_dock: rectOf(q(".rp-dock")), link_input: rectOf(q(".rp-dock input")), link_pin: rectOf(q(".rp-pin")),
  });

  const linkSnapshot = (from: number, now: number): Record<string, unknown> => {
    const svg = q<SVGSVGElement>(".lk-skin"), pathEl = svg?.querySelector<SVGPathElement>("g path") ?? null, targetEl = q(".wd-win[data-link-state]");
    const rootEl = document.documentElement;
    let pathLen = 0;
    if (pathEl) { try { const len = pathEl.getTotalLength(); pathLen = Number.isFinite(len) ? r1(len) : 0; } catch { pathLen = 0; } }
    const target = rootEl.dataset.linkTarget || targetEl?.getAttribute("data-app") || null;
    const kind = rootEl.dataset.linkKind || (targetEl ? "dom" : "");
    const app = rootEl.dataset.linkApp || "";
    return { phase: svg?.getAttribute("data-phase") ?? "idle", active: rootEl.dataset.linkActive === "true", skinPathLen: pathLen, target, kind, app,
      rects: { skin: rectOf(svg), card: rectOf(q(".rp-card")), dock: rectOf(q(".rp-dock")), hint: rectOf(q(".lk-hint[data-show]")) }, frames: stats(from, now) };
  };

  const targetSnapshot = (): Record<string, unknown> => {
    const hits: { sel: string; rect: Rect }[] = [];
    for (const el of qa(HIT_SEL)) {
      if (hits.length >= 80) break;
      const rect = rectOf(el);
      if (!rect) continue;
      const label = el.dataset.testid ?? el.dataset.app ?? (el.getAttribute("class") ?? "").split(/\s+/).slice(0, 2).join(".");
      hits.push({ sel: label || el.tagName.toLowerCase(), rect });
    }
    const pop = q(".ns-pop"), menu = q('[data-testid="source-attach-menu"]:not([data-closing="true"])'), svg = q(".lk-skin");
    return { rects: keyRects(), dock_open: q(".ns-root")?.dataset.open === "true", dock_items: itemsOf(pop, ".ns-item"), attach_items: itemsOf(menu, "button"), hits,
      real_windows: realWindowTargets().map((w) => ({ id: w.id, app: w.app ?? "", title: w.title, rect: [r1(w.rect.x), r1(w.rect.y), r1(w.rect.w), r1(w.rect.h)] })),
      real_ax: document.documentElement.dataset.realAx ?? "",
      link: { active: document.documentElement.dataset.linkActive === "true", phase: svg?.getAttribute("data-phase") ?? "idle", target: document.documentElement.dataset.linkTarget ?? "", app: document.documentElement.dataset.linkApp ?? "", card: (q(".rp-card")?.innerText ?? "").trim().replace(/\s+/g, " ").slice(0, 200) },
      canvas: qa<HTMLElement>('[data-testid^="trait-"], [data-testid="link-canvas-slot"]').slice(0, 12).map((el) => ({ id: el.dataset.testid ?? "", motion: Boolean(el.closest('[data-auto-motion="true"]')), ink: el.dataset.canvasInk ?? "", text: (el.innerText ?? "").trim().replace(/\s+/g, " ").slice(0, 120) })),
      windows: qa<HTMLElement>(".wd-win[data-link-window]").map((el) => ({ app: el.dataset.app ?? "", title: el.dataset.linkTitle ?? "", rect: rectOf(el) })) };
  };

  const check = (now: number): void => {
    // 1. Reveal: curtain data-revealing="true" → desktop stage mounted.
    const curtain = q('[data-testid="native-curtain"]'), stage = q('[data-testid="native-desktop-stage"]');
    // Curtain only (after Masquer / relaunch): reset so the next reveal is tracked too.
    if (!stage && revealDone && curtain) {
      revealDone = false; idleSent = false; revealStart = null; curtainT = null; startSource = "none"; warmStep = "";
    }
    // Cover-time prewarm progress (stage mounted masked under the snapshot; testid only at open).
    const warm = q<HTMLElement>("[data-warm]")?.dataset.warm ?? "";
    if (warm && curtain?.getAttribute("data-revealing") === "true" && !revealDone) {
      if (warm !== warmStep) {
        warmStep = warm;
        const from = revealStart ?? now;
        emit("stage_warm", { step: warm, from: r1(from), to: r1(now), frames: stats(from, now) }, now);
      }
    } else if (!warm && warmStep && revealDone) warmStep = "";
    if (curtain?.getAttribute("data-revealing") === "true" && curtainT === null) { curtainT = now; markReveal("curtain", now); }
    if (stage && !revealDone) {
      revealDone = true; stageOpenT = now;
      const from = revealStart ?? now;
      emit("reveal_done", { startSource, durationMs: revealStart === null ? null : r1(now - from), curtainMs: curtainT === null ? null : r1(now - curtainT), frames: stats(from, now) }, now);
      emit("stage_open", { rects: keyRects(), hasCurtain: Boolean(curtain) }, now);
      snap("reveal_open", 950);
      window.setTimeout(() => {
        if (idleSent) return;
        idleSent = true;
        emit("idle_frames", { from: r1(stageOpenT), to: r1(stageOpenT + 700), frames: stats(stageOpenT, stageOpenT + 700), dpr: window.devicePixelRatio, reduced });
      }, 780);
    }

    // 2. Dock (.ns-pop) open/close, including an exit phase kept mounted with data-closing.
    const root = q(".ns-root"), pop = q(".ns-pop"), closing = pop?.getAttribute("data-closing") === "true";
    const dockShown = Boolean(pop && root?.dataset.open !== "false" && !closing);
    if (dockShown) {
      if (!dockOpen) {
        dockOpen = true; dockCloseStart = null;
        emit("dock_open", { rect: rectOf(pop), items: itemsOf(pop, ".ns-item") }, now);
        snap("dock_open", 470);
        window.setTimeout(() => emit("dock_open_frames", { from: r1(now), to: r1(now + 350), frames: stats(now, now + 350) }), 360);
      }
    } else if (dockOpen) {
      if (dockCloseStart === null) dockCloseStart = now;
      const exitMs = r1(now - dockCloseStart), begun = dockCloseStart;
      if (!pop || exitMs > 600) {
        emit("dock_close", { animated: exitMs >= 60, exitMs }, now);
        window.setTimeout(() => emit("dock_close_frames", { from: r1(begun), to: r1(begun + 350), frames: stats(begun, begun + 350) }), Math.max(0, Math.round(begun + 360 - now)));
        dockOpen = false; dockCloseStart = null;
      }
    }

    // 3. Chat composer, `+` attach menu and sources tray.
    const lq = q(".wd-desktop-chat-slot .forma-lq"), chatInput = q('[data-testid="forma-home-input"]'), chatPhase = lq?.dataset.phase ?? "";
    const chatShown = Boolean(chatInput && rectOf(chatInput) && lq?.dataset.open !== "false");
    if (chatShown && !chatOpenNow) {
      chatOpenNow = true;
      const attach = q('[data-testid="source-attach-btn"]'), r = keyRects();
      emit("chat_open", { has_attach_btn: Boolean(attach && rectOf(attach)), placeholder: chatInput?.getAttribute("placeholder") ?? "", phase: chatPhase, rects: { chat_input: r.chat_input, attach_btn: r.attach_btn, chat_bar: r.chat_bar, chat_slot: r.chat_slot } }, now);
      snap("chat_open", 460);
    } else if (!chatShown && chatOpenNow) { chatOpenNow = false; emit("chat_close", { phase: chatPhase || "closed" }, now); }
    const menu = q('[data-testid="source-attach-menu"]'), menuShown = Boolean(menu && menu.getAttribute("data-closing") !== "true" && rectOf(menu));
    if (menuShown && !attachOpen) {
      attachOpen = true;
      const options = itemsOf(menu, "button");
      emit("attach_menu", { items: options.map((o) => o.text), options, rect: rectOf(menu) }, now);
      snap("attach_menu", 280);
    } else if (!menuShown && attachOpen) { attachOpen = false; emit("attach_menu_close", {}, now); }
    const tray = q(".forma-lq-sources"), trayText = tray && rectOf(tray) ? (tray.innerText ?? "").trim().replace(/\s+/g, " ").slice(0, 400) : "";
    if (trayText && trayText !== lastSources) {
      lastSources = trayText;
      const chips = Array.from(new Set(qa<HTMLElement>(".forma-lq-sources .fc-source-chip, .forma-lq-sources [role='listitem']", tray ?? document).map((el) => (el.innerText ?? "").trim().replace(/\s+/g, " ").slice(0, 80)).filter(Boolean)));
      emit("sources_after_attach", { text: trayText, chips, count: chips.length || 1, rect: rectOf(tray) }, now);
      snap("sources_attached", 520);
    } else if (!trayText && lastSources) lastSources = "";

    // 4. OpenUI tools: rendered → drawing → drawn.
    const seenTools = new Set<Element>();
    for (const el of qa<HTMLElement>(TOOL_SEL)) {
      const rect = rectOf(el);
      if (!rect) continue;
      seenTools.add(el);
      const kind: ToolKind = el.classList.contains("nb-board-box") ? "notebook" : el.classList.contains("rich-draw-card") ? "rich" : "outil";
      const toolId = el.dataset.outilId ?? (kind === "notebook" ? "notebook" : kind === "rich" ? "rich-surface" : "outil");
      const holder = kind === "rich" ? el.closest<HTMLElement>("[data-draw-state]") ?? el : el;
      let tr = tools.get(el);
      if (!tr) {
        const initial = kind === "notebook" ? (reduced || el.dataset.restored === "true" ? "drawn" : "pending") : holder.dataset.drawState ?? "pending";
        tr = { kind, toolId, state: initial, renderedAt: now, drawStart: now, drawn: false };
        tools.set(el, tr);
        emit("tool_rendered", { kind, toolId, rect, drawState: initial }, now);
      }
      let next = tr.state;
      if (kind === "notebook") {
        if (reduced || el.dataset.restored === "true") next = "drawn";
        else if (document.documentElement.dataset.formaNotebookDrawing === "true") next = "drawing";
        else next = tr.state === "pending" && now - tr.renderedAt < 420 ? "pending" : "drawn";
      } else next = holder.dataset.drawState ?? "pending";
      if (next !== tr.state) {
        if (next === "pending" || next === "drawing") { if (tr.state === "drawn") tr.drawStart = now; tr.drawn = false; }
        tr.state = next;
        emit("tool_state", { kind, toolId, drawState: next, rect }, now);
      }
      if (tr.state === "drawn" && !tr.drawn) {
        tr.drawn = true;
        const rawMs = Number(holder.dataset.drawMs ?? el.dataset.drawMs ?? NaN);
        emit("tool_drawn", { kind, toolId, rect, drawMs: r1(now - tr.drawStart), totalMs: r1(now - tr.renderedAt), drawMsAttr: Number.isFinite(rawMs) ? rawMs : null, frames: stats(tr.drawStart, now) }, now);
        snap("tool_drawn", 240);
      }
    }
    for (const [el, tr] of tools) if (!seenTools.has(el)) { tools.delete(el); emit("tool_removed", { kind: tr.kind, toolId: tr.toolId }, now); }

    // 5. Linkable windows.
    const seenWins = new Set<Element>();
    for (const el of qa<HTMLElement>(".wd-win[data-link-window]")) {
      if (el.dataset.closing === "true" || el.dataset.minimized === "true") continue;
      const rect = rectOf(el);
      if (!rect) continue;
      seenWins.add(el);
      if (!wins.has(el)) {
        const app = el.dataset.app ?? el.dataset.linkWindow ?? "window";
        wins.set(el, app);
        emit("window_open", { app, winId: el.dataset.linkWindow ?? app, title: el.dataset.linkTitle ?? "", rect, bar: rectOf(el.querySelector(".wd-win-bar")) }, now);
        snap("window_open", 420);
      }
    }
    for (const [el, app] of wins) if (!seenWins.has(el)) { wins.delete(el); emit("window_close", { app }, now); }

    // 6. Link liquid layer (hover / linked / repères card).
    const svg = q(".lk-skin"), phase = svg?.getAttribute("data-phase") ?? "idle", active = document.documentElement.dataset.linkActive === "true";
    if (phase !== linkPhase) {
      const prev = linkPhase;
      linkPhase = phase; linkWinT = now; lastPathLen = -1;
      if (phase === "hover" || phase === "linked" || prev === "hover" || prev === "linked") emit("link_layer", linkSnapshot(linkWinT, now), now);
      if (phase === "linked") {
        const linkedAt = now;
        window.setTimeout(() => emit("link_frames", { phase: "linked", from: r1(linkedAt), to: r1(linkedAt + 700), frames: stats(linkedAt, linkedAt + 700) }), 760);
        window.setTimeout(() => snap("link_active", 0), 1400);
      }
    }
    if (active !== linkActive) { linkActive = active; emit(active ? "link_active" : "link_inactive", { active, ...linkSnapshot(linkWinT, now) }, now); }
    if (phase === "linked" || phase === "hover") {
      const snapNow = linkSnapshot(linkWinT, now), curLen = typeof snapNow.skinPathLen === "number" ? snapNow.skinPathLen : 0;
      const card = q(".rp-card"), cardText = card ? (card.innerText ?? "").trim().replace(/\s+/g, " ").slice(0, 400) : "";
      let changed = false;
      if (Math.abs(curLen - lastPathLen) >= 3) { lastPathLen = curLen; changed = true; }
      if (cardText !== lastCardText) {
        lastCardText = cardText; changed = true;
        if (cardText) { emit("link_card", { text: cardText, title: q(".rp-t")?.textContent ?? "", rect: rectOf(card) }, now); if (phase === "linked") snap("link_card", 550); }
      }
      if (changed) emit("link_layer", snapNow, now);
    }
  };

  // Structural/state attributes only (no style/class noise), checked on a single rAF loop.
  let dirty = true, lastCheck = 0, lastBeat = t0;
  const mo = new MutationObserver(() => { dirty = true; });
  mo.observe(document.documentElement, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ["data-revealing", "data-closing", "data-open", "data-draw-state", "data-phase", "data-link-active", "data-forma-notebook-drawing", "data-restored", "data-app", "data-link-state", "data-testid", "data-outil-id", "data-warm"],
  });
  const tick = (now: number): void => {
    sampler.push(now);
    const cap = revealStart !== null && !revealDone ? 12 : 70;
    if ((dirty || now - lastCheck >= 300) && now - lastCheck >= cap) { dirty = false; lastCheck = now; check(now); }
    if (now - lastBeat >= 500) {
      const from = lastBeat; lastBeat = now;
      emit("heartbeat_frames", { from: r1(from), to: r1(now), frames: stats(from, now) }, now);
      emit("targets", targetSnapshot(), now);
    }
    window.requestAnimationFrame(tick);
  };
  window.requestAnimationFrame(tick);
}
