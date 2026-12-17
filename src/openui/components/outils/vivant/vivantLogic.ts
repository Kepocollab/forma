/* Logique pure et types des 5 outils Vivant (Pilulier, Hydratation, Habitudes, Arrosage, Frigo). */
import { clamp, hm } from "../cadre/outilKit";

export type VivantLang = "fr" | "en";

export const PILL_SLOTS = [
  ["Matin", 480],
  ["Midi", 750],
  ["Soir", 1200],
] as const;

export const PILL_SLOTS_EN = [
  ["Morning", 480],
  ["Noon", 750],
  ["Evening", 1200],
] as const;

export interface PillState {
  readonly rowsOn: readonly [boolean, boolean, boolean];
  readonly taken: Readonly<Record<string, string>>;
}

export interface DrinkEntry {
  readonly t: number;
  readonly ml: number;
}

export interface WaterState {
  readonly drinks: readonly DrinkEntry[];
}

export interface HabitItem {
  readonly id: string;
  readonly label: string;
  readonly prior: number;
  readonly marks: readonly boolean[];
}

export interface HabitState {
  readonly habits: readonly HabitItem[];
}

export type PlantKind = "monstera" | "basil" | "cactus" | "pothos";

export interface PlantItem {
  readonly id: string;
  readonly name: string;
  readonly every: number;
  readonly ago: number;
  readonly kind: PlantKind;
}

export interface PlantState {
  readonly plants: readonly PlantItem[];
}

export interface FridgeItem {
  readonly id: number;
  readonly name: string;
  readonly days: number;
}

export interface FridgeState {
  readonly items: readonly FridgeItem[];
  readonly waste: number;
  readonly seq: number;
}

export const capFirst = (s: string): string => (s ? s.replace(/^./, (c) => c.toUpperCase()) : s);

export function slotLabel(index: number, lang: VivantLang = "fr"): string {
  const list = lang === "en" ? PILL_SLOTS_EN : PILL_SLOTS;
  return (list[index] ?? list[0])[0];
}

export function nextDose(
  taken: ReadonlyMap<string, string> | Readonly<Record<string, string>>,
  rowsOn: readonly boolean[],
  t: number,
  nowMins: number,
  lang: VivantLang = "fr",
): { d: number; r: number; when: string } | null {
  const hasKey = (k: string): boolean => (taken instanceof Map ? taken.has(k) : Object.hasOwn(taken, k));
  for (let d = t; d < t + 2; d += 1) {
    for (let r = 0; r < 3; r += 1) {
      if (!rowsOn[r] || hasKey(`${d % 7}:${r}`)) continue;
      const slotMin = PILL_SLOTS[r]?.[1] ?? 480;
      if (d > t || slotMin >= nowMins - 90) {
        const label = slotLabel(r, lang).toLowerCase();
        const when = d > t
          ? (lang === "en" ? `tomorrow, ${label}` : `demain, ${label}`)
          : (lang === "en"
            ? `today, ${hm(slotMin)}`
            : `${r === 2 ? "ce soir" : r === 1 ? "ce midi" : "ce matin"}, ${hm(slotMin)}`);
        return { d, r, when };
      }
    }
  }
  return null;
}

export function waterPace(total: number, nowMins: number, goalMl = 2000, lang: VivantLang = "fr"): string {
  const exp = Math.max(250, goalMl) * clamp((nowMins - 480) / 840, 0, 1);
  const delta = total - exp;
  if (lang === "en") {
    return delta > 150 ? "Ahead of pace" : delta < -250 ? "Slightly behind: a glass now?" : "Right on pace";
  }
  return delta > 150
    ? "En avance sur ton rythme"
    : delta < -250
      ? "Un peu en retard : un verre maintenant ?"
      : "Dans ton rythme";
}

export function waterPaceLine(total: number, nowMins: number, goalMl: number, lang: VivantLang = "fr"): string {
  const left = Math.max(0, goalMl - total);
  if (left === 0) return lang === "en" ? "Goal reached for today" : "Objectif atteint pour aujourd’hui";
  const glasses = Math.ceil(left / 250);
  const pace = waterPace(total, nowMins, goalMl, lang);
  return lang === "en"
    ? `${pace} · ${glasses} glass${glasses > 1 ? "es" : ""} left`
    : `${pace} · encore ${glasses} verre${glasses > 1 ? "s" : ""}`;
}

export function waterLevelY(ml: number, goalMl: number): number {
  return 184 - clamp(ml / Math.max(250, goalMl), 0, 1) * 160;
}

export function waterTimelineX(t: number): string {
  return `${(clamp((t - 480) / 840, 0, 1) * 100).toFixed(2)}%`;
}

export function habitStreak(row: readonly boolean[], t: number, prior: number): number {
  let d = row[t] ? t : t - 1;
  let c = 0;
  while (d >= 0 && row[d]) {
    c += 1;
    d -= 1;
  }
  return d < 0 ? c + prior : c;
}

export const habitStampTilt = (hIdx: number, dIdx: number): number => ((hIdx * 7 + dIdx * 13) % 17) - 8;

export const plantDue = (every: number, ago: number): number => every - ago;

export function plantDueLabel(d: number, lang: VivantLang = "fr"): string {
  if (lang === "en") {
    return d > 1 ? `in ${d} d` : d === 1 ? "tomorrow" : d === 0 ? "today" : `${-d} d overdue`;
  }
  return d > 1 ? `dans ${d} j` : d === 1 ? "demain" : d === 0 ? "aujourd’hui" : `en retard de ${-d} j`;
}

export const isPlantWateredToday = (ago: number): boolean => ago <= 0;

export function plantWateredLabel(lang: VivantLang = "fr"): string {
  return lang === "en" ? "Watered" : "Arrosée";
}

export function inferPlantKind(name: string, rawKind?: string): PlantKind {
  if (rawKind === "monstera" || rawKind === "basil" || rawKind === "cactus" || rawKind === "pothos") return rawKind;
  const low = name.toLowerCase();
  if (/basil/.test(low)) return "basil";
  if (/cact/.test(low)) return "cactus";
  if (/pothos/.test(low)) return "pothos";
  return "monstera";
}

export function fridgeDayLabel(d: number, lang: VivantLang = "fr"): string {
  if (lang === "en") return d <= 0 ? "today" : d === 1 ? "tomorrow" : `${d} d`;
  return d <= 0 ? "aujourd’hui" : d === 1 ? "demain" : `${d} j`;
}

export function suggestFridge(
  items: ReadonlyArray<{ readonly n?: string; readonly name?: string; readonly d?: number; readonly days?: number }>,
  lang: VivantLang = "fr",
): string {
  const sorted = items
    .map((it) => ({ name: (it.name ?? it.n ?? "").trim(), days: it.days ?? it.d ?? 9 }))
    .filter((it) => Boolean(it.name))
    .sort((a, b) => a.days - b.days);
  const picks = sorted
    .filter((it) => it.days <= 3 && !/yaourt|yogurt|compote|dessert|fruit/i.test(it.name))
    .slice(0, 2)
    .map((it) => it.name.toLowerCase());
  if (picks.length === 0) {
    return lang === "en" ? "Nothing urgent this week." : "Rien d’urgent cette semaine.";
  }
  return lang === "en"
    ? `${capFirst(picks.join(" and "))}, tonight.`
    : `${capFirst(picks.join(" et "))}, ce soir.`;
}

export const fridgeTilt = (id: number): number => ((id * 37) % 7) - 3;
