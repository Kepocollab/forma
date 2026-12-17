/** Pure timing and geometry of the send effects: Trait aspirates the text, or snaps and burns it. */

export type SendFxMode = "aspire" | "burn";
export interface Point { x: number; y: number }

export const ASPIRE = { lead: 140, fly: 560, spreadMax: 720, perLetter: 22 } as const;
export const BURN = { snapAt: 340, noHandAt: 40, life: 640, front: 520, jitter: 70, perLinePx: 1.2 } as const;

const STORAGE_KEY = "forma.sendFx";

/** A fresh coin toss on every send (no alternation, no memory); a stored "aspire" or "burn" forces one. */
export function sendFxMode(storage: Pick<Storage, "getItem"> | null = safeStorage(), random: () => number = Math.random): SendFxMode {
  let forced: string | null = null;
  try { forced = storage?.getItem(STORAGE_KEY) ?? null; } catch { forced = null; }
  if (forced === "aspire" || forced === "burn") return forced;
  return random() < 0.5 ? "burn" : "aspire";
}

function safeStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

/** Letters leave in reading order, the whole stream spread over at most `spreadMax`. */
export function aspireSpread(count: number): number {
  return Math.min(ASPIRE.spreadMax, Math.max(0, count - 1) * ASPIRE.perLetter);
}

export function aspireDelays(count: number): number[] {
  const span = aspireSpread(count);
  return Array.from({ length: count }, (_, i) => ASPIRE.lead + (count > 1 ? (i / (count - 1)) * span : 0));
}

export function aspireEnd(count: number): number {
  return ASPIRE.lead + aspireSpread(count) + ASPIRE.fly;
}

/** The burn front sweeps left to right, lower lines a beat later, with a little crackle. */
export function burnDelays(glyphs: readonly Point[], start: number, random: () => number = Math.random): number[] {
  if (glyphs.length === 0) return [];
  const xs = glyphs.map((g) => g.x);
  const minX = Math.min(...xs), width = Math.max(...xs) - minX || 1;
  const top = Math.min(...glyphs.map((g) => g.y));
  return glyphs.map((g) => start + ((g.x - minX) / width) * BURN.front + (g.y - top) * BURN.perLinePx + random() * BURN.jitter);
}

/** Suction accelerates all the way into the mouth. */
export const suck = (p: number): number => Math.pow(Math.min(1, Math.max(0, p)), 2.3);

export function bezier(a: Point, c: Point, b: Point, t: number): Point {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}

/** Stretch along the motion from the per-frame speed, capped so letters stay legible. */
export function stretch(pxPerFrame: number): number {
  return 1 + Math.min(2.2, Math.max(0, pxPerFrame / 9));
}

export type BurnStage = { color: "heat" | "char" | "ash"; amount: number; opacity: number };

/** Heat to orange, char to dark, then crumble away. */
export function burnStage(p: number): BurnStage {
  if (p < 0.35) return { color: "heat", amount: p / 0.35, opacity: 1 };
  if (p < 0.7) return { color: "char", amount: (p - 0.35) / 0.35, opacity: 1 };
  return { color: "ash", amount: 1, opacity: Math.max(0, 1 - (p - 0.7) / 0.3) };
}
