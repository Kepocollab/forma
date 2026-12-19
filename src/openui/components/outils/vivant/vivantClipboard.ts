/* Formatage Copier et validation Coller pour les 5 outils Vivant. */
import { clamp, daysShortFor, formatLiters } from "../cadre/outilKit";
import {
  PILL_SLOTS,
  capFirst,
  fridgeDayLabel,
  habitStreak,
  inferPlantKind,
  plantDue,
  plantDueLabel,
  slotLabel,
  waterPace,
  type FridgeItem,
  type HabitItem,
  type PillState,
  type PlantItem,
  type PlantKind,
  type VivantLang,
} from "./vivantLogic";

export function formatPillSelection(
  selectedIds: readonly string[],
  state: PillState,
  todayIdx: number,
  nowMins: number,
  lang: VivantLang = "fr",
): string {
  return selectedIds
    .map((key) => {
      const [dRaw, rRaw] = key.split(":");
      const d = Number(dRaw);
      const r = Number(rRaw);
      if (!Number.isInteger(d) || !Number.isInteger(r) || d < 0 || d > 6 || r < 0 || r > 2) return "";
      const day = daysShortFor(lang)[d] ?? "";
      const label = slotLabel(r, lang);
      const at = state.taken[key];
      const slotMin = PILL_SLOTS[r]?.[1] ?? 480;
      const missed = Boolean(state.rowsOn[r]) && !at && (d < todayIdx || (d === todayIdx && slotMin + 120 < nowMins));
      const status = at
        ? (lang === "en" ? `taken at ${at}` : `pris à ${at}`)
        : missed
          ? (lang === "en" ? "missed" : "oublié")
          : (lang === "en" ? "to take" : "à prendre");
      return `${day} ${label} : ${status}`;
    })
    .filter(Boolean)
    .join("\n");
}

export function parsePillSlotsPaste(text: string): [boolean, boolean, boolean] | null {
  const parts = text.trim().split(/[,;\n/|]+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0 || parts.length > 3) return null;
  const next: [boolean, boolean, boolean] = [false, false, false];
  for (const part of parts) {
    const low = part.toLowerCase();
    if (/^(matin|morning)$/.test(low)) next[0] = true;
    else if (/^(midi|noon|midday)$/.test(low)) next[1] = true;
    else if (/^(soir|evening|night)$/.test(low)) next[2] = true;
    else return null;
  }
  return next.some(Boolean) ? next : null;
}

export function formatWaterSelection(totalMl: number, goalMl: number, nowMins: number, lang: VivantLang = "fr"): string {
  return `${formatLiters(totalMl, lang)} / ${formatLiters(goalMl, lang)} · ${waterPace(totalMl, nowMins, goalMl, lang)}`;
}

export function parseWaterPaste(text: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(ml|cl|l)?\s*$/i.exec(text);
  if (!m?.[1]) return null;
  const val = parseFloat(m[1].replace(",", "."));
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = (m[2] ?? "ml").toLowerCase();
  const ml = Math.round(unit === "l" ? val * 1000 : unit === "cl" ? val * 10 : val);
  return ml >= 25 && ml <= 3000 ? ml : null;
}

export function formatHabitSelection(
  selectedIds: readonly string[],
  habits: readonly HabitItem[],
  todayIdx: number,
  lang: VivantLang = "fr",
): string {
  return selectedIds
    .map((id) => {
      const h = habits.find((item) => item.id === id);
      if (!h) return "";
      const n = habitStreak(h.marks, todayIdx, h.prior);
      return lang === "en" ? `${h.label} : streak ${n} d` : `${h.label} : série ${n} j`;
    })
    .filter(Boolean)
    .join("\n");
}

const INVALID_PASTE_RE = /(?:###|<<<|>>>|NOT_A_VALID|https?:\/\/|www\.|<\/?[a-z])/i;
const HAS_TWO_LETTERS_RE = /\p{L}{2,}/u;
const hasClipboardNoise = (s: string): boolean => INVALID_PASTE_RE.test(s) || /[{}[\]]/.test(s);

export function parseHabitPaste(text: string): Array<{ label: string; prior: number }> {
  if (hasClipboardNoise(text)) return [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0 || lines.length > 8) return [];
  const out: Array<{ label: string; prior: number }> = [];
  for (const line of lines) {
    if (line.length > 48) return [];
    const m = /^(.+?):(\d{1,3})$/.exec(line);
    const label = (m?.[1] ?? line).trim();
    const prior = m?.[2] ? Math.max(0, Number(m[2])) : 0;
    if (!label || !HAS_TWO_LETTERS_RE.test(label)) return [];
    out.push({ label, prior });
  }
  return out;
}

export function formatPlantSelection(
  selectedIds: readonly string[],
  plants: readonly PlantItem[],
  lang: VivantLang = "fr",
): string {
  return selectedIds
    .map((id) => {
      const p = plants.find((item) => item.id === id);
      return p ? `${p.name} : ${plantDueLabel(plantDue(p.every, p.ago), lang)}` : "";
    })
    .filter(Boolean)
    .join("\n");
}

export function parsePlantPaste(text: string): Array<{ name: string; every: number; ago: number; kind: PlantKind }> {
  if (hasClipboardNoise(text)) return [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0 || lines.length > 6) return [];
  const out: Array<{ name: string; every: number; ago: number; kind: PlantKind }> = [];
  for (const line of lines) {
    const parts = line.split(":");
    const name = parts[0]?.trim() ?? "";
    const every = Number(parts[1]);
    const ago = parts[2] !== undefined ? Number(parts[2]) : 0;
    if (!name || !HAS_TWO_LETTERS_RE.test(name) || parts.length < 2 || !Number.isFinite(every) || every < 1 || every > 90 || !Number.isFinite(ago) || ago < 0) {
      return [];
    }
    out.push({ name: capFirst(name.slice(0, 20)), every: Math.round(every), ago: Math.round(ago), kind: inferPlantKind(name, parts[3]?.trim()) });
  }
  return out;
}

export function formatFridgeSelection(selectedIds: readonly string[], items: readonly FridgeItem[], lang: VivantLang = "fr"): string {
  return selectedIds
    .map((id) => {
      const it = items.find((item) => String(item.id) === id);
      return it ? `${it.name} (${fridgeDayLabel(it.days, lang)})` : "";
    })
    .filter(Boolean)
    .join("\n");
}

export function parseFridgePaste(text: string): Array<{ name: string; days: number }> {
  if (hasClipboardNoise(text)) return [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0 || lines.length > 10) return [];
  const out: Array<{ name: string; days: number }> = [];
  for (const line of lines) {
    const colon = /^([^:;]+?)\s*[:;]\s*(-?\d+)\s*(?:j|d)?$/i.exec(line);
    const paren = /^(.+?)\s*\(\s*(-?\d+)\s*(?:j|d)\s*\)$/i.exec(line);
    const m = colon ?? paren;
    if (!m?.[1] || !m[2] || !HAS_TWO_LETTERS_RE.test(m[1].trim())) return [];
    const days = clamp(Math.round(Number(m[2])), 0, 60);
    out.push({ name: capFirst(m[1].trim().slice(0, 20)), days });
  }
  return out;
}
