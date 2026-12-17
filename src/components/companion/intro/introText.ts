/**
 * The wall of chat the snap sweeps away: an endless, over-explained transcript,
 * typeset once into a transparent canvas. Alpha is the ink (the shader tints it);
 * red is each word's random moment of appearance.
 */
type Lang = "fr" | "en";

const BANK: Record<Lang, { you: string; head: readonly string[]; body: readonly string[] }> = {
  fr: {
    you: "Vous",
    head: ["Bien sûr ! Voici une réponse détaillée.", "Excellente question.", "En résumé :", "Étape suivante —", "Option B (recommandée)", "Pour aller plus loin…", "Remarque importante :", "Comparatif rapide"],
    body: [
      "Il est important de noter que plusieurs facteurs entrent en jeu ici, notamment le budget, le calendrier et vos priorités personnelles.",
      "Je vous propose de comparer les deux offres point par point, en tenant compte des frais cachés et des conditions de résiliation.",
      "Étape 1 : listez vos dépenses fixes. Étape 2 : estimez vos revenus variables. Étape 3 : recalculez votre marge mensuelle.",
      "Cependant, selon votre situation, la deuxième approche pourrait s'avérer plus adaptée à moyen terme.",
      "Voici un tableau récapitulatif : loyer 1 240 €, transport 86 €, courses 410 €, abonnements 62 €, épargne 300 €.",
      "N'hésitez pas à me préciser vos contraintes afin que je puisse affiner ces recommandations.",
      "Pour le planning, prévoyez une marge de deux semaines entre la conception et la mise en production.",
      "En fin de compte, tout dépend de ce que vous valorisez le plus : la flexibilité ou la sécurité.",
      "Je peux aussi reformuler cette réponse sous forme de liste, de tableau ou de plan d'action détaillé.",
      "Notez que les chiffres ci-dessus sont indicatifs et peuvent varier selon la région et la saison.",
    ],
  },
  en: {
    you: "You",
    head: ["Sure! Here's a detailed answer.", "Great question.", "In summary:", "Next step —", "Option B (recommended)", "To go further…", "Important note:", "Quick comparison"],
    body: [
      "It's important to note that several factors come into play here, including budget, timeline and your personal priorities.",
      "Let's compare both offers point by point, taking hidden fees and cancellation terms into account.",
      "Step 1: list your fixed costs. Step 2: estimate your variable income. Step 3: recompute your monthly margin.",
      "However, depending on your situation, the second approach may prove better suited in the medium term.",
      "Here's a summary table: rent $1,240, transport $86, groceries $410, subscriptions $62, savings $300.",
      "Feel free to share your constraints so I can refine these recommendations further.",
      "For the schedule, keep a two-week buffer between design and release.",
      "Ultimately, it all depends on what you value most: flexibility or security.",
      "I can also rephrase this answer as a list, a table or a detailed action plan.",
      "Note that the figures above are indicative and may vary by region and season.",
    ],
  },
};

const ASKS: Record<Lang, readonly string[]> = {
  fr: ["Tu peux comparer ces deux appartements ?", "Fais-moi un budget pour le mois.", "Planifie mon lancement.", "Lequel est le moins cher sur 5 ans ?"],
  en: ["Can you compare these two flats?", "Make me a budget for the month.", "Plan my launch.", "Which one is cheaper over 5 years?"],
};

/** Small deterministic PRNG, so the wall is the same text on both sides of the swap. */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface WallText { canvas: HTMLCanvasElement; width: number; height: number }

/** Typesets columns of chat into a canvas `width × height` CSS px at `dpr`. */
export function typesetWall(width: number, height: number, dpr: number, lang: Lang, font: string): WallText {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const ctx = canvas.getContext("2d");
  if (!ctx) return { canvas, width, height };
  ctx.scale(dpr, dpr);
  ctx.textBaseline = "alphabetic";
  const bank = BANK[lang], asks = ASKS[lang], rnd = prng(7);
  const pad = width < 640 ? 14 : 22, gap = width < 640 ? 16 : 26;
  const cols = Math.max(1, Math.round((width - pad * 2) / 300));
  const colW = (width - pad * 2 - gap * (cols - 1)) / cols;
  const size = width < 640 ? 11.5 : 12.5, lh = Math.round(size * 1.5);
  const regular = `400 ${size}px ${font}`, bold = `600 ${size}px ${font}`;
  const space = new Map<string, number>();
  const measure = (w: string) => {
    let v = space.get(w);
    if (v === undefined) { v = ctx.measureText(w).width; space.set(w, v); }
    return v;
  };
  // Each word carries its own random moment of appearance in the red channel; alpha is the ink.
  const when = prng(31);
  let level = 0.56;
  const word = (text: string, x: number, y: number) => {
    ctx.fillStyle = `rgba(${Math.floor(when() * 256)},0,0,${level})`;
    ctx.fillText(text, x, y);
  };
  const para = (text: string, x: number, y: number, maxW: number): number => {
    const sp = measure(" ");
    let at = 0;
    for (const w of text.split(" ")) {
      const ww = measure(w);
      if (at > 0 && at + ww > maxW) { y += lh; at = 0; }
      word(w, x + at, y);
      at += ww + sp;
    }
    return y + lh;
  };
  for (let c = 0; c < cols; c += 1) {
    const x = pad + c * (colW + gap);
    let y = lh * (1 + rnd() * 2);
    while (y < height) {
      // The question, set a little apart, then the endless answer.
      ctx.font = bold;
      level = 0.92;
      word(`${bank.you} —`, x, y);
      ctx.font = regular;
      y = para(asks[Math.floor(rnd() * asks.length)] ?? "", x + measure(`${bank.you} — `) + 2, y, colW - 60) + lh * 0.4;
      const blocks = 3 + Math.floor(rnd() * 3);
      for (let b = 0; b < blocks && y < height; b += 1) {
        if (rnd() < 0.55) {
          ctx.font = bold;
          level = 0.8;
          y = para(bank.head[Math.floor(rnd() * bank.head.length)] ?? "", x, y, colW);
        }
        ctx.font = regular;
        level = 0.56;
        const n = 1 + Math.floor(rnd() * 2);
        for (let k = 0; k < n; k += 1) y = para(bank.body[Math.floor(rnd() * bank.body.length)] ?? "", x, y, colW);
        y += lh * 0.45;
      }
      y += lh * 0.9;
    }
  }
  return { canvas, width, height };
}
