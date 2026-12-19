/* Couches transitoires de tracé (.sk-note, .sk-recover) avec sorties GPU fluides. */
import { anim, EASE, prefersReduced } from "./outilKit";

export interface RecoverHost {
  readonly stageEl: HTMLElement;
  readonly frameEl: HTMLElement;
  readonly objEl: HTMLElement;
}

const exitTimers = new WeakMap<HTMLElement, number>();
const isEn = () => typeof document !== "undefined" && (document.documentElement.lang ?? "").toLowerCase().startsWith("en");

function clearExitTimer(el: HTMLElement): void {
  const tid = exitTimers.get(el);
  if (tid !== undefined && typeof window !== "undefined") {
    window.clearTimeout(tid);
    exitTimers.delete(el);
  }
}

/** Smoothly fades out a transient sketch overlay element before unmounting (never hard-cuts). */
export function smoothRemoveOverlay(el: HTMLElement, durationMs = 180, onDone?: () => void): void {
  clearExitTimer(el);
  if (!el.isConnected) { onDone?.(); return; }
  if (prefersReduced()) { el.remove(); onDone?.(); return; }
  el.dataset.closing = "true";
  el.style.pointerEvents = "none";
  anim(
    el,
    [
      { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
      { opacity: 0, transform: "translate3d(0, 4px, 0) scale(0.98)" },
    ],
    { duration: durationMs, easing: EASE.tactile, fill: "forwards" },
  );
  if (typeof window === "undefined") { el.remove(); onDone?.(); return; }
  const tid = window.setTimeout(() => {
    exitTimers.delete(el);
    el.remove();
    onDone?.();
  }, durationMs);
  exitTimers.set(el, tid);
}

/** Shows, updates, or smoothly hides the subtle latency status note without obscuring tiny tools. */
export function setDrawNote(stageEl: HTMLElement, text: string): void {
  const existing = stageEl.querySelector<HTMLElement>(".sk-note:not([data-closing])");
  if (!text) {
    stageEl.querySelectorAll<HTMLElement>(".sk-note").forEach((n) => smoothRemoveOverlay(n, 160));
    return;
  }
  let note = existing;
  if (!note) {
    note = document.createElement("div");
    note.className = "sk-note";
    note.setAttribute("role", "status");
    const short = stageEl.clientHeight > 0 && stageEl.clientHeight < 96;
    if (short) {
      note.style.bottom = "calc(100% + 8px)";
      note.style.left = "0";
    }
    stageEl.append(note);
    if (!prefersReduced()) {
      anim(note, [{ opacity: 0, transform: "translate3d(0, 4px, 0)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: EASE.settle });
    }
  }
  note.textContent = text;
}

/** Clears sketch layers, notes, recovery cards, and inline draw clip masks. */
export function clearDrawArtifacts(host: RecoverHost, hard = false): void {
  host.stageEl.querySelectorAll<Element>(".sk-layer").forEach((el) => el.remove());
  host.stageEl.querySelectorAll<HTMLElement>(".sk-recover, .sk-note").forEach((el) => {
    if (hard) { clearExitTimer(el); el.remove(); }
    else smoothRemoveOverlay(el, 160);
  });
  host.objEl.style.opacity = "";
  host.objEl.style.clipPath = "";
  host.objEl.style.pointerEvents = "";
  host.objEl.querySelectorAll<HTMLElement>("[data-ink]").forEach((el) => { el.style.clipPath = ""; });
}

/** Mounts a viewport-clamped recovery card whose Retry/Local buttons play a smooth exit before firing. */
export function mountRecoverCard(
  host: RecoverHost,
  callbacks: { readonly onRetry: () => void; readonly onLocal: () => void; readonly onFailedState: () => void },
): HTMLDivElement {
  clearDrawArtifacts(host, true);
  host.frameEl.dataset.drawState = "failed";
  callbacks.onFailedState();
  const box = document.createElement("div");
  box.className = "sk-recover";
  box.setAttribute("role", "alert");
  box.style.maxWidth = "min(292px, calc(100vw - 24px))";
  const en = isEn();
  box.innerHTML = en
    ? '<b>Drawing interrupted.</b><span>Connection dropped mid-way. Nothing was lost.</span><div><button type="button" class="btn-primary sk-retry">Retry</button><button type="button" class="chip sk-local">Finish locally</button></div>'
    : '<b>Le tracé s’est interrompu.</b><span>La connexion a lâché à mi-chemin. Rien n’est perdu.</span><div><button type="button" class="btn-primary sk-retry">Réessayer</button><button type="button" class="chip sk-local">Compléter en local</button></div>';
  host.stageEl.append(box);
  if (!prefersReduced()) {
    anim(box, [{ opacity: 0, transform: "translate3d(0, 6px, 0) scale(0.98)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: EASE.settle });
  }
  let handled = false;
  box.querySelector<HTMLButtonElement>(".sk-retry")?.addEventListener("click", () => {
    if (handled) return;
    handled = true;
    smoothRemoveOverlay(box, 140, callbacks.onRetry);
  });
  box.querySelector<HTMLButtonElement>(".sk-local")?.addEventListener("click", () => {
    if (handled) return;
    handled = true;
    smoothRemoveOverlay(box, 140, callbacks.onLocal);
  });
  return box;
}
