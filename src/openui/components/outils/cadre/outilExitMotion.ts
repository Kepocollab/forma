/* Animations de fermeture spécialisées (1 par outil, GPU transform/opacity, reduced-motion sûr). */
import { EASE, prefersReduced } from "./outilKit";

export interface OutExitSpec {
  readonly keyframes: Keyframe[];
  readonly duration: number;
  readonly easing?: string;
}

const EXIT_SPECS: Record<string, OutExitSpec> = {
  // Temps — horlogerie, ruban, billet, nuit, feuille arrachée
  minuteur: {
    duration: 300,
    keyframes: [
      { transform: "rotate(0deg) scale(1)", opacity: 1 },
      { transform: "rotate(-16deg) scale(0.91)", opacity: 0 },
    ],
  },
  routine: {
    duration: 280,
    keyframes: [
      { transform: "translate3d(0, 0, 0) scaleX(1)", opacity: 1 },
      { transform: "translate3d(28px, 0, 0) scaleX(0.94)", opacity: 0 },
    ],
  },
  partir: {
    duration: 290,
    keyframes: [
      { transform: "translate3d(0, 0, 0) rotate(0deg)", opacity: 1 },
      { transform: "translate3d(30px, -10px, 0) rotate(3deg) scale(0.96)", opacity: 0 },
    ],
  },
  sommeil: {
    duration: 340,
    keyframes: [
      { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
      { transform: "translate3d(0, 14px, 0) scale(0.96)", opacity: 0 },
    ],
  },
  rebours: {
    duration: 320,
    keyframes: [
      { transform: "perspective(700px) rotateX(0deg) translate3d(0, 0, 0)", opacity: 1 },
      { transform: "perspective(700px) rotateX(-24deg) translate3d(0, 18px, 0)", opacity: 0 },
    ],
  },
  // Argent — enveloppe scellée, ticket qui remonte, disque, bocal posé, balance
  enveloppes: {
    duration: 290,
    keyframes: [
      { transform: "perspective(700px) rotateX(0deg) scale(1)", opacity: 1 },
      { transform: "perspective(700px) rotateX(14deg) translate3d(0, -8px, 0) scale(0.94)", opacity: 0 },
    ],
  },
  addition: {
    duration: 280,
    keyframes: [
      { transform: "translate3d(0, 0, 0) scaleY(1)", opacity: 1 },
      { transform: "translate3d(0, -24px, 0) scaleY(0.93)", opacity: 0 },
    ],
  },
  abonnements: {
    duration: 300,
    keyframes: [
      { transform: "rotate(0deg) scale(1)", opacity: 1 },
      { transform: "rotate(14deg) scale(0.92)", opacity: 0 },
    ],
  },
  tirelire: {
    duration: 300,
    keyframes: [
      { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
      { transform: "translate3d(0, 14px, 0) scale(0.93)", opacity: 0 },
    ],
  },
  kilo: {
    duration: 310,
    keyframes: [
      { transform: "rotate(0deg) scale(1)", opacity: 1 },
      { transform: "rotate(-3.5deg) scale(0.97)", opacity: 0.72, offset: 0.35 },
      { transform: "rotate(2.2deg) scale(0.92)", opacity: 0 },
    ],
  },
  // Maison — pliage papier, page qui se referme, fiche rangée, roue, étiquettes décrochées
  courses: {
    duration: 280,
    keyframes: [
      { transform: "translate3d(0, 0, 0) scaleY(1)", opacity: 1 },
      { transform: "translate3d(0, -12px, 0) scaleY(0.86)", opacity: 0 },
    ],
  },
  menu: {
    duration: 300,
    keyframes: [
      { transform: "perspective(700px) rotateY(0deg) translate3d(0, 0, 0)", opacity: 1 },
      { transform: "perspective(700px) rotateY(-14deg) translate3d(-14px, 0, 0)", opacity: 0 },
    ],
  },
  recette: {
    duration: 290,
    keyframes: [
      { transform: "translate3d(0, 0, 0) rotate(0deg)", opacity: 1 },
      { transform: "translate3d(-24px, 6px, 0) rotate(-2.5deg) scale(0.95)", opacity: 0 },
    ],
  },
  corvees: {
    duration: 310,
    keyframes: [
      { transform: "rotate(0deg) scale(1)", opacity: 1 },
      { transform: "rotate(28deg) scale(0.9)", opacity: 0 },
    ],
  },
  prets: {
    duration: 300,
    keyframes: [
      { transform: "translate3d(0, 0, 0) rotate(0deg)", opacity: 1 },
      { transform: "translate3d(0, 18px, 0) rotate(2deg) scale(0.95)", opacity: 0 },
    ],
  },
  // Vivant — couvercle pilulier, eau qui descend, tampon, arrosoir incliné, magnets décollés
  pilulier: {
    duration: 290,
    keyframes: [
      { transform: "perspective(700px) rotateX(0deg) scale(1)", opacity: 1 },
      { transform: "perspective(700px) rotateX(18deg) scale(0.93)", opacity: 0 },
    ],
  },
  eau: {
    duration: 300,
    keyframes: [
      { transform: "translate3d(0, 0, 0) scaleY(1)", opacity: 1 },
      { transform: "translate3d(0, 14px, 0) scaleY(0.9)", opacity: 0 },
    ],
  },
  habitudes: {
    duration: 290,
    keyframes: [
      { transform: "scale(1)", opacity: 1 },
      { transform: "scale(1.02)", opacity: 0.9, offset: 0.28 },
      { transform: "scale(0.92)", opacity: 0 },
    ],
  },
  arrosage: {
    duration: 300,
    keyframes: [
      { transform: "rotate(0deg) translate3d(0, 0, 0) scale(1)", opacity: 1 },
      { transform: "rotate(-4deg) translate3d(0, 10px, 0) scale(0.94)", opacity: 0 },
    ],
  },
  frigo: {
    duration: 290,
    keyframes: [
      { transform: "scale(1)", opacity: 1 },
      { transform: "scale(1.03)", opacity: 0.85, offset: 0.25 },
      { transform: "scale(0.91)", opacity: 0 },
    ],
  },
  // Git (5) — enveloppe scellée, règle reculée, rail dévié, pont levé, balance posée
  "git-commit": { duration: 290, keyframes: [{ transform: "perspective(700px) rotateX(0deg) scale(1)", opacity: 1 }, { transform: "perspective(700px) rotateX(14deg) translate3d(0, -10px, 0) scale(0.94)", opacity: 0 }] },
  "git-temps": { duration: 300, keyframes: [{ transform: "translate3d(0, 0, 0) scaleX(1)", opacity: 1 }, { transform: "translate3d(-30px, 0, 0) scaleX(0.93)", opacity: 0 }] },
  "git-branches": { duration: 300, keyframes: [{ transform: "translate3d(0, 0, 0) skewX(0deg)", opacity: 1 }, { transform: "translate3d(26px, -8px, 0) skewX(-3deg) scale(0.95)", opacity: 0 }] },
  "git-pont": { duration: 300, keyframes: [{ transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 }, { transform: "translate3d(0, -16px, 0) scale(0.94)", opacity: 0 }] },
  "git-conflit": { duration: 300, keyframes: [{ transform: "rotate(0deg) scale(1)", opacity: 1 }, { transform: "rotate(-3deg) scale(0.96)", opacity: 0.72, offset: 0.35 }, { transform: "rotate(2deg) scale(0.92)", opacity: 0 }] },
  // GitHub (5) — fiche tamponnée, calque refermé, bloc replié, banc éteint, carnet fermé
  "gh-pr": { duration: 290, keyframes: [{ transform: "translate3d(0, 0, 0) rotate(0deg)", opacity: 1 }, { transform: "translate3d(26px, -10px, 0) rotate(2.5deg) scale(0.95)", opacity: 0 }] },
  "gh-diff": { duration: 290, keyframes: [{ transform: "perspective(700px) rotateY(0deg)", opacity: 1 }, { transform: "perspective(700px) rotateY(-15deg) translate3d(-16px, 0, 0)", opacity: 0 }] },
  "gh-issues": { duration: 280, keyframes: [{ transform: "translate3d(0, 0, 0) scaleY(1)", opacity: 1 }, { transform: "translate3d(0, -14px, 0) scaleY(0.88)", opacity: 0 }] },
  "gh-ci": { duration: 300, keyframes: [{ transform: "scale(1)", opacity: 1 }, { transform: "scale(1.02)", opacity: 0.88, offset: 0.25 }, { transform: "scale(0.92)", opacity: 0 }] },
  "gh-depot": { duration: 300, keyframes: [{ transform: "perspective(700px) rotateY(0deg) scale(1)", opacity: 1 }, { transform: "perspective(700px) rotateY(16deg) translate3d(14px, 0, 0) scale(0.94)", opacity: 0 }] },
  // Google Workspace (3)
  gmail: { duration: 290, keyframes: [{ transform: "translate3d(0,0,0) rotate(0deg) scale(1)", opacity: 1 }, { transform: "translate3d(42px,-16px,0) rotate(5deg) scale(0.93)", opacity: 0 }] },
  drive: { duration: 290, keyframes: [{ transform: "translate3d(0,0,0) scale(1)", opacity: 1 }, { transform: "translate3d(0,18px,0) scale(0.94)", opacity: 0 }] },
  calendar: { duration: 300, keyframes: [{ transform: "perspective(800px) rotateY(0deg) translate3d(0,0,0)", opacity: 1 }, { transform: "perspective(800px) rotateY(14deg) translate3d(18px,0,0) scale(0.94)", opacity: 0 }] },
  // Monid (3)
  "monid-trend": { duration: 320, keyframes: [{ transform: "translate3d(0,0,0) skewX(0deg) scale(1)", opacity: 1 }, { transform: "translate3d(48px,-7px,0) skewX(-7deg) scale(0.94)", opacity: 0 }] },
  "monid-review": { duration: 300, keyframes: [{ transform: "rotate(0deg) scale(1)", opacity: 1 }, { transform: "rotate(-5deg) scale(1.02)", opacity: 0.78, offset: 0.3 }, { transform: "rotate(10deg) translate3d(10px,28px,0) scale(0.9)", opacity: 0 }] },
  "monid-signal": { duration: 310, keyframes: [{ transform: "perspective(800px) rotateY(0deg) translate3d(0,0,0)", opacity: 1 }, { transform: "perspective(800px) rotateY(-20deg) translate3d(-24px,9px,0) scale(0.93)", opacity: 0 }] },
  // Système (2) — cadran refermé, plateau SSD replié
  "sys-monitor": { duration: 290, keyframes: [{ transform: "translate3d(0,0,0) scale(1)", opacity: 1 }, { transform: "translate3d(0,-14px,0) scale(0.94)", opacity: 0 }] },
  "disk-map": { duration: 300, keyframes: [{ transform: "perspective(800px) rotateX(0deg) scale(1)", opacity: 1 }, { transform: "perspective(800px) rotateX(12deg) translate3d(0,12px,0) scale(0.93)", opacity: 0 }] },
  // Studio guide sheet
  "google-cloud-checklist": { duration: 260, keyframes: [{ transform: "translate3d(0,0,0) scale(1)", opacity: 1 }, { transform: "translate3d(18px,6px,0) scale(0.96)", opacity: 0 }] },
};

const DEFAULT_EXIT: OutExitSpec = {
  duration: 240,
  keyframes: [
    { transform: "scale(1)", opacity: 1 },
    { transform: "scale(0.94)", opacity: 0 },
  ],
};

export function getOutilExitSpec(toolId: string): OutExitSpec {
  return EXIT_SPECS[toolId] ?? DEFAULT_EXIT;
}

/** Plays the tool's bespoke GPU exit animation, sets data-closing immediately for native hit regions, and returns a cancel fn. */
export function playOutilExit(toolId: string, el: HTMLElement | null, onDone: () => void): () => void {
  const noop = () => undefined;
  if (!el) { onDone(); return noop; }
  el.dataset.closing = "true";
  el.style.pointerEvents = "none";
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("forma:hit-regions-dirty"));
  if (prefersReduced() || typeof el.animate !== "function") { onDone(); return noop; }
  const spec = getOutilExitSpec(toolId);
  let finished = false;
  let timer = 0;
  let anim: Animation | null = null;
  const clear = () => {
    if (timer) { window.clearTimeout(timer); timer = 0; }
    if (anim) { anim.onfinish = null; anim.oncancel = null; }
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    clear();
    onDone();
  };
  try {
    anim = el.animate(spec.keyframes, { duration: spec.duration, easing: spec.easing ?? EASE.morph, fill: "forwards" });
    anim.onfinish = finish;
    anim.oncancel = finish;
    timer = window.setTimeout(finish, spec.duration + 60);
  } catch {
    finish();
    return noop;
  }
  return () => {
    if (finished) return;
    finished = true;
    clear();
    try { anim?.cancel(); } catch { /* noop */ }
    delete el.dataset.closing;
    el.style.pointerEvents = "";
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("forma:hit-regions-dirty"));
  };
}
