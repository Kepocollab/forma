import { animateFlyToExplorer, emitSaveNoteToDownloads, formatLooseSheetMarkdown } from "@/desktop/savedNotes";
import { saveLooseSheetCreation } from "./notebookSave";

const TOTAL_LOOPS = 11;
const isReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

export interface TearRefs {
  shell: HTMLDivElement | null;
  paper: HTMLDivElement | null;
  perf: HTMLDivElement | null;
  underShadow: HTMLDivElement | null;
  wires: readonly (HTMLDivElement | null)[];
}

function popSpiralLoop(refs: TearRefs, idx: number): void {
  const wire = refs.wires[idx];
  if (wire && typeof wire.animate === "function") {
    wire.animate(
      [
        { transform: "translate3d(1.5px, 2.5px, 0)" },
        { transform: "translate3d(-2.5px, -1.5px, 0)", offset: 0.45 },
        { transform: "translate3d(0, 0, 0)" },
      ],
      { duration: 190, easing: "cubic-bezier(.22, 1, .36, 1)" },
    );
  }
  if (!refs.shell) return;
  const fleck = document.createElement("span");
  fleck.className = "nb-tear-fleck";
  fleck.style.top = `${(5 + (idx / (TOTAL_LOOPS - 1)) * 90).toFixed(1)}%`;
  refs.shell.appendChild(fleck);
  const dx = 8 + Math.random() * 14;
  const dy = 6 + Math.random() * 14;
  if (typeof fleck.animate === "function") {
    const anim = fleck.animate(
      [
        { transform: "translate3d(0, 0, 0) rotate(0deg) scale(1)", opacity: 0.9 },
        { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${(Math.random() * 70 - 35).toFixed(0)}deg) scale(0.45)`, opacity: 0 },
      ],
      { duration: 300, easing: "cubic-bezier(.22, 1, .36, 1)", fill: "forwards" },
    );
    const drop = () => fleck.remove();
    anim.onfinish = drop; anim.oncancel = drop;
  } else {
    fleck.remove();
  }
}

function applyTearPose(refs: TearRefs, p: number, dx: number, poppedCount: number): void {
  const c = Math.max(0, Math.min(1, p));
  const ripFrac = poppedCount / TOTAL_LOOPS;
  if (refs.perf) {
    refs.perf.style.opacity = c > 0.015 ? "1" : "0";
    refs.perf.style.transform = `scaleY(${Math.max(ripFrac, c * 0.95).toFixed(3)})`;
  }
  if (refs.underShadow) refs.underShadow.style.opacity = (c * 0.52).toFixed(2);
  refs.wires.forEach((w, i) => {
    if (!w) return;
    if (i === poppedCount && c > 0.02) {
      const t = Math.max(0, Math.min(1, c * TOTAL_LOOPS - poppedCount));
      w.style.transform = `translate3d(${(t * 1.4).toFixed(1)}px, ${(t * 2.0).toFixed(1)}px, 0)`;
    } else if (w.style.transform) {
      w.style.transform = "";
    }
  });
  if (refs.paper) {
    refs.paper.style.transformOrigin = "16px 88%";
    const tx = c * 18 + dx * 0.18;
    const ty = c * 28;
    const rz = c * 7.5 + Math.max(-3, Math.min(5, dx * 0.025));
    refs.paper.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotate(${rz.toFixed(2)}deg)`;
  }
}

function resetTearPose(refs: TearRefs): void {
  if (refs.paper) {
    refs.paper.style.transform = "";
    refs.paper.style.opacity = "1";
    refs.paper.style.transformOrigin = "";
    refs.paper.style.boxShadow = "";
  }
  if (refs.perf) { refs.perf.style.opacity = "0"; refs.perf.style.transform = "scaleY(0)"; }
  if (refs.underShadow) refs.underShadow.style.opacity = "0";
  refs.wires.forEach((w) => { if (w) w.style.transform = ""; });
}

/** Spawns a draggable loose paper sheet after the 11th spiral loop pops free. */
export function spawnLooseNotebookSheet(title: string, previewLines: string[], clientX: number, clientY: number, initDx: number, lang: "fr" | "en" = "fr"): void {
  const fr = lang !== "en";
  const sheet = document.createElement("div");
  sheet.className = "nb-torn-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-label", title || (fr ? "Feuille détachée" : "Loose sheet"));
  const head = document.createElement("div");
  head.className = "flex items-center justify-between gap-2 border-b border-[var(--paper-line)] pb-1.5 mb-1.5";
  const label = document.createElement("span");
  label.className = "truncate font-semibold text-[13.5px] text-[var(--fg)]";
  label.style.fontFamily = "var(--font-editorial)";
  label.textContent = title || "Note";
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "notebook-close-btn";
  closeBtn.setAttribute("aria-label", fr ? "Fermer la feuille" : "Close sheet");
  closeBtn.textContent = "×";
  head.append(label, closeBtn);
  const body = document.createElement("div");
  body.className = "whitespace-pre-line text-[12px] leading-5 text-[var(--fg-muted)]";
  body.textContent = previewLines.slice(0, 4).join("\n");
  sheet.append(head, body);
  document.body.appendChild(sheet);

  let activeMenu: HTMLDivElement | null = null;
  let cleanupMenu: (() => void) | null = null;
  let cleanupDrag: (() => void) | null = null;
  let raf = 0;
  const closeMenu = (immediate = false) => {
    cleanupMenu?.(); cleanupMenu = null;
    const menu = activeMenu; activeMenu = null;
    if (!menu) return;
    if (immediate || isReducedMotion()) { menu.remove(); return; }
    menu.dataset.closing = "true";
    menu.style.pointerEvents = "none";
    window.setTimeout(() => menu.remove(), 170);
  };

  closeBtn.addEventListener("click", () => {
    closeMenu(true);
    cleanupDrag?.(); cleanupDrag = null;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    const saved = formatLooseSheetMarkdown(title, previewLines);
    const reduced = isReducedMotion();
    if (saved) {
      emitSaveNoteToDownloads(saved);
      const ms = animateFlyToExplorer(sheet, reduced);
      window.setTimeout(() => sheet.remove(), ms);
      return;
    }
    if (!reduced && typeof sheet.animate === "function") {
      const anim = sheet.animate([{ opacity: 1, transform: sheet.style.transform }, { opacity: 0, transform: `${sheet.style.transform} scale(0.92)` }], { duration: 180, easing: "ease-out" });
      const drop = () => sheet.remove();
      anim.onfinish = drop; anim.oncancel = drop;
    } else sheet.remove();
  });

  sheet.addEventListener("contextmenu", (e) => {
    e.preventDefault(); e.stopPropagation();
    closeMenu(true);
    const menu = document.createElement("div");
    menu.className = "outil-ctx-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", fr ? "Actions de la feuille" : "Sheet actions");
    const makeItem = (label: string, onClick: () => void) => {
      const btn = document.createElement("button");
      btn.type = "button"; btn.setAttribute("role", "menuitem"); btn.className = "outil-ctx-item"; btn.textContent = label;
      btn.addEventListener("click", onClick);
      return btn;
    };
    const saveItem = makeItem(fr ? "Sauvegarder" : "Save", () => { saveLooseSheetCreation(title, previewLines, sheet, lang); closeMenu(); });
    const closeItem = makeItem(fr ? "Fermer" : "Close", () => { closeMenu(); closeBtn.click(); });
    menu.append(saveItem, closeItem);
    document.body.appendChild(menu);
    activeMenu = menu;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(e.clientX, window.innerWidth - (rect.width || 168) - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(e.clientY, window.innerHeight - (rect.height || 96) - 8))}px`;
    const onOutside = (ev: PointerEvent) => { if (ev.target instanceof Node && !menu.contains(ev.target)) closeMenu(); };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.preventDefault(); closeMenu(); } };
    const onBlur = () => closeMenu();
    cleanupMenu = () => {
      window.removeEventListener("pointerdown", onOutside, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
    };
    window.addEventListener("pointerdown", onOutside, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);
  });

  let sx = clientX - 70, sy = clientY - 26, tx = sx, ty = sy;
  let rot = isReducedMotion() ? 0 : Math.max(-10, Math.min(10, initDx * 0.05)), dragging = true, lastT = performance.now();
  const render = (now: number) => {
    if (isReducedMotion()) {
      sx = tx; sy = ty; rot = 0; raf = 0;
      sheet.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000)); lastT = now;
    const k = 1 - Math.exp(-dt * 26);
    const nx = sx + (tx - sx) * k, ny = sy + (ty - sy) * k;
    const vx = (nx - sx) / dt;
    sx = nx; sy = ny;
    const targetRot = dragging ? Math.max(-12, Math.min(12, vx * 0.012)) : -1.5;
    rot += (targetRot - rot) * (1 - Math.exp(-dt * 14));
    sheet.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg)`;
    if (dragging || Math.hypot(tx - sx, ty - sy) > 0.4 || Math.abs(targetRot - rot) > 0.08) raf = requestAnimationFrame(render);
    else raf = 0;
  };
  const wake = () => {
    if (isReducedMotion()) { render(performance.now()); return; }
    if (!raf) { lastT = performance.now(); raf = requestAnimationFrame(render); }
  };
  const bindDrag = (offX: number, offY: number) => {
    cleanupDrag?.();
    const mv = (ev: PointerEvent) => { tx = ev.clientX - offX; ty = ev.clientY - offY; wake(); };
    const stop = () => {
      dragging = false;
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("blur", stop);
      cleanupDrag = null;
      wake();
    };
    cleanupDrag = stop;
    window.addEventListener("pointermove", mv, { passive: true });
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
  };
  bindDrag(70, 26);
  sheet.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || (e.target as HTMLElement | null)?.closest("button")) return;
    e.preventDefault(); dragging = true;
    bindDrag(e.clientX - sx, e.clientY - sy);
    wake();
  });
  wake();
}

/** Starts locked-pivot 1-by-1 spiral tear interaction; calls `onDetach` once all 11 loops pop. */
export function beginSpiralTear(
  startX: number,
  startY: number,
  refs: TearRefs,
  reduced: boolean,
  onDetach: (clientX: number, clientY: number, dx: number) => void,
): void {
  let targetP = 0, dispP = 0, lx = startX, ly = startY, dispDx = 0;
  let popped = 0, detached = false, releasing = false, raf = 0, lastT = performance.now();

  const tick = (now: number) => {
    if (detached) { raf = 0; return; }
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000)); lastT = now;
    const follow = 1 - Math.exp(-dt * (releasing ? 16 : 24));
    dispP = reduced ? targetP : dispP + (targetP - dispP) * follow;
    dispDx = reduced ? (releasing ? 0 : lx - startX) : dispDx + ((releasing ? 0 : lx - startX) - dispDx) * follow;

    if (!releasing) {
      const shouldPop = Math.min(TOTAL_LOOPS, Math.floor(dispP * (TOTAL_LOOPS + 0.6)));
      while (popped < shouldPop) {
        if (!reduced) popSpiralLoop(refs, popped);
        popped += 1;
      }
    }
    if (!reduced) applyTearPose(refs, dispP, dispDx, popped);

    if (!releasing && popped >= TOTAL_LOOPS) {
      detached = true; raf = 0;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
      resetTearPose(refs);
      onDetach(lx, ly, dispDx);
      return;
    }
    if (releasing && dispP <= 0.006) { raf = 0; resetTearPose(refs); return; }
    raf = requestAnimationFrame(tick);
  };
  const ensure = () => { if (!raf && !detached) { lastT = performance.now(); raf = requestAnimationFrame(tick); } };
  const onMove = (ev: PointerEvent) => {
    lx = ev.clientX; ly = ev.clientY;
    const pull = Math.max(0, (ly - startY) * 1.0 + Math.max(0, lx - startX) * 0.42);
    targetP = Math.min(1, pull / 250);
    ensure();
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    window.removeEventListener("blur", onUp);
    if (!detached) { releasing = true; targetP = 0; ensure(); }
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  window.addEventListener("blur", onUp);
  ensure();
}
