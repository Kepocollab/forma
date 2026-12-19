/**
 * The wall of chat the snap sweeps away: an endless, over-explained transcript,
 * typeset once into a transparent alpha canvas. Timing lives in a separate
 * nearest-filtered byte map so bilinear text filtering never leaks word edges.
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

export type WallCanvasCtx = Pick<CanvasRenderingContext2D, "font" | "fillStyle" | "textBaseline" | "measureText" | "fillText">;

export interface WallText { canvas: HTMLCanvasElement; when: Uint8Array; width: number; height: number }

/** Renders columns of pure-alpha text into `ctx` and returns each CSS pixel's word timing byte (0..254, bg 255). */
export function renderWall(ctx: WallCanvasCtx, width: number, height: number, lang: Lang, font: string): Uint8Array {
  const W = Math.max(1, Math.round(width));
  const H = Math.max(1, Math.round(height));
  const whenBuf = new Uint8Array(W * H);
  whenBuf.fill(255);
  ctx.textBaseline = "alphabetic";
  const bank = BANK[lang], asks = ASKS[lang], rnd = prng(7);
  const pad = W < 640 ? 14 : 22, gap = W < 640 ? 16 : 26;
  const cols = Math.max(1, Math.round((W - pad * 2) / 300));
  const colW = (W - pad * 2 - gap * (cols - 1)) / cols;
  const size = W < 640 ? 11.5 : 12.5, lh = Math.round(size * 1.5);
  const asc = Math.round(lh * 0.74), desc = lh - asc;
  const regular = `400 ${size}px ${font}`, bold = `600 ${size}px ${font}`;
  const cacheRegular = new Map<string, number>(), cacheBold = new Map<string, number>();
  let activeCache = cacheRegular;
  const setWeight = (useBold: boolean): void => {
    ctx.font = useBold ? bold : regular;
    activeCache = useBold ? cacheBold : cacheRegular;
  };
  const measure = (w: string): number => {
    let v = activeCache.get(w);
    if (v === undefined) { v = ctx.measureText(w).width; activeCache.set(w, v); }
    return v;
  };
  const fillWhen = (x0: number, y0: number, x1: number, y1: number, val: number): void => {
    const rx0 = Math.max(0, Math.min(W, Math.round(x0)));
    const rx1 = Math.max(0, Math.min(W, Math.round(x1)));
    const ry0 = Math.max(0, Math.min(H, Math.round(y0)));
    const ry1 = Math.max(0, Math.min(H, Math.round(y1)));
    if (rx1 <= rx0 || ry1 <= ry0) return;
    for (let py = ry0; py < ry1; py += 1) whenBuf.fill(val, py * W + rx0, py * W + rx1);
  };
  const when = prng(31);
  let level = 0.56;
  const drawWord = (text: string, wx: number, wy: number, bx0: number, bx1: number): void => {
    const ly = Math.round(wy);
    const tByte = Math.floor(when() * 255);
    ctx.fillStyle = `rgba(255,255,255,${level})`;
    ctx.fillText(text, wx, ly);
    fillWhen(bx0, ly - asc, bx1, ly + desc, tByte);
  };
  const para = (text: string, x: number, y: number, maxW: number, firstLeftBound?: number): number => {
    const sp = measure(" ");
    const lines: Array<Array<{ text: string; x: number; ww: number }>> = [[]];
    let at = 0;
    for (const w of text.split(" ")) {
      const ww = measure(w);
      if (at > 0 && at + ww > maxW) { lines.push([]); at = 0; }
      lines[lines.length - 1]!.push({ text: w, x: x + at, ww });
      at += ww + sp;
    }
    const baseY = Math.round(y);
    for (let li = 0; li < lines.length; li += 1) {
      const line = lines[li]!;
      const cy = baseY + li * lh;
      for (let wi = 0; wi < line.length; wi += 1) {
        const cur = line[wi]!;
        const prev = wi > 0 ? line[wi - 1]! : undefined;
        const next = wi < line.length - 1 ? line[wi + 1]! : undefined;
        const left = prev ? (prev.x + prev.ww + cur.x) * 0.5 : (li === 0 && firstLeftBound !== undefined ? firstLeftBound : cur.x - 3);
        const right = next ? (cur.x + cur.ww + next.x) * 0.5 : cur.x + cur.ww + 3;
        drawWord(cur.text, cur.x, cy, left, right);
      }
    }
    return baseY + lines.length * lh;
  };
  for (let c = 0; c < cols; c += 1) {
    const x = pad + c * (colW + gap);
    let y = Math.round(lh * (1 + rnd() * 2));
    while (y < H) {
      setWeight(true);
      level = 0.92;
      const youLabel = `${bank.you} —`;
      const youW = measure(youLabel);
      const askX = x + youW + measure(" ") + 2;
      const splitX = (x + youW + askX) * 0.5;
      drawWord(youLabel, x, y, x - 3, splitX);
      setWeight(false);
      const askMaxW = Math.max(80, colW - (askX - x));
      y = Math.round(para(asks[Math.floor(rnd() * asks.length)] ?? "", askX, y, askMaxW, splitX) + lh * 0.4);
      const blocks = 3 + Math.floor(rnd() * 3);
      for (let b = 0; b < blocks && y < H; b += 1) {
        if (rnd() < 0.55) {
          setWeight(true);
          level = 0.8;
          y = para(bank.head[Math.floor(rnd() * bank.head.length)] ?? "", x, y, colW);
        }
        setWeight(false);
        level = 0.56;
        const n = 1 + Math.floor(rnd() * 2);
        for (let k = 0; k < n; k += 1) y = para(bank.body[Math.floor(rnd() * bank.body.length)] ?? "", x, y, colW);
        y = Math.round(y + lh * 0.45);
      }
      y = Math.round(y + lh * 0.9);
    }
  }
  return whenBuf;
}

/** Typesets columns of chat into a canvas `width × height` CSS px at `dpr`, plus a separate timing map. */
export function typesetWall(width: number, height: number, dpr: number, lang: Lang, font: string): WallText {
  const W = Math.max(1, Math.round(width));
  const H = Math.max(1, Math.round(height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(W * dpr));
  canvas.height = Math.max(1, Math.round(H * dpr));
  const ctx = canvas.getContext("2d");
  if (!ctx) return { canvas, when: new Uint8Array(W * H).fill(255), width: W, height: H };
  ctx.scale(canvas.width / W, canvas.height / H);
  const when = renderWall(ctx, W, H, lang, font);
  return { canvas, when, width: W, height: H };
}
