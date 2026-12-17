/**
 * Live AI Custom SVG Accessory Sketcher for Trait d'atelier.
 * Generates strictly sanitized hand-drawn SVG paths in Trait's exact viewBox
 * (`-70 -70 240 240`, body circle `cx=50 cy=50 r=43`) so Trait can self-draw
 * ANY arbitrary costume, profession, animal, or item with his amber nib.
 */
import type { Brows, Eyes, Mouth } from "../traitRig";
import type { AccessoryCategory, AccessoryDef, AccessoryFill, AccessoryStroke, CustomAccessoryId } from "./types";

const ALLOWED_CLS = new Set(["trait-ink", "trait-amber", "trait-steel", "trait-sienna", "trait-forest", "trait-coral"]);
const ALLOWED_FILLS: Readonly<Record<string, string>> = {
  surface: "fill:var(--surface)",
  amber: "fill:var(--lens-amber)",
  steel: "fill:var(--lens-steel)",
  forest: "fill:var(--lens-forest)",
  dark: "fill:var(--lens-dark)",
  coral: "fill:var(--ink-coral);opacity:0.35",
  sienna: "fill:var(--ink-sienna);opacity:0.28",
  "ink-amber": "fill:var(--ink-amber)",
  "ink-coral": "fill:var(--ink-coral)",
};
const ALLOWED_EYES = new Set<Eyes>(["neutral", "wide", "happy", "squeeze", "spiral"]);
const ALLOWED_MOUTHS = new Set<Mouth>(["none", "smile", "grin", "o", "bigo", "hmm", "flat", "tongue", "smirk", "wavy"]);
const ALLOWED_BROWS = new Set<Brows>(["none", "raise", "focus", "worried"]);

const PATH_CHARS_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/;
const NUM_RE = /[+-]?(?:\d+\.?\d*|\.\d+)/g;

/** Strict SVG path validator: whitelisted commands only, bounded coordinates inside Trait's viewBox. */
export function isSafeSvgPath(d: unknown): d is string {
  if (typeof d !== "string") return false;
  const trimmed = d.trim();
  if (trimmed.length < 4 || trimmed.length > 420) return false;
  if (!/^[Mm]/.test(trimmed) || !PATH_CHARS_RE.test(trimmed)) return false;
  const nums = trimmed.match(NUM_RE);
  if (!nums || nums.length < 2 || nums.length > 90) return false;
  for (const token of nums) {
    const n = Number(token);
    if (!Number.isFinite(n) || n < -68 || n > 168) return false;
  }
  return true;
}

export const CUSTOM_STYLE_SYSTEM_PROMPT =
  `STRICT: You draw charming minimalist hand-drawn SVG costume accessories onto "Trait", a round sketched character in viewBox="-70 -70 240 240". ` +
  `Trait's body is a circle centered at (50, 50) with radius 43 (top of head y=7, left x=7, right x=93, bottom y=93; left eye at (41,45), right eye at (59,45), mouth at (50,62)). ` +
  `Output ONLY valid compact JSON (no markdown, no explanation) with 1 to 3 slots among "head", "eyes", "hand", plus optional "face": {"eyes":"neutral|wide|happy","mouth":"smile|grin|smirk|o|flat|tongue","brows":"none|raise|focus","wink":true|false}. ` +
  `Slot anchors: head sits on crown y=-32..16 x=10..90; eyes sits over (41,45)&(59,45) or mustache/beard y=50..76; hand sits at right flank x=94..140 y=18..76 (include small hand circle "M98 62 a4.5 4.5 0 1 0 9 0 a4.5 4.5 0 1 0 -9 0"). ` +
  `Each slot has: {"strokes":[{"d":"SVG path","cls":"trait-ink|trait-amber|trait-steel|trait-sienna|trait-forest|trait-coral","w":2.0..3.2}],"fills":[{"d":"SVG path","fill":"surface|amber|steel|forest|dark|coral|sienna|ink-amber|ink-coral"}]}. ` +
  `Use 2-6 clean readable strokes per slot. Keep all coordinates inside [-60, 160]. ` +
  `Example for "viking": {"head":{"fills":[{"d":"M21 14 c2 -20 13 -29 29 -29 c16 0 27 9 29 29 q-29 4 -58 0 z","fill":"steel"}],"strokes":[{"d":"M21 14 c2 -20 13 -29 29 -29 c16 0 27 9 29 29","cls":"trait-steel","w":2.9},{"d":"M19 14 q31 5 62 0","cls":"trait-amber","w":3.0},{"d":"M22 2 c-14 -4 -19 -17 -12 -28 c2 10 8 15 16 15","cls":"trait-ink","w":2.8},{"d":"M78 2 c14 -4 19 -17 12 -28 c-2 10 -8 15 -16 15","cls":"trait-ink","w":2.8}]},"face":{"eyes":"neutral","mouth":"grin","brows":"focus"}}`;

function unwrapJsonObject(raw: string): string | null {
  const cleaned = raw.replace(/```(?:json)?/gi, "").replace(/```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return cleaned.slice(start, end + 1);
}

function sanitizeSlot(cat: AccessoryCategory, rawSlot: unknown, label: string, face: AccessoryDef["settleFace"], stamp: string): AccessoryDef | null {
  if (!rawSlot || typeof rawSlot !== "object") return null;
  const rec = rawSlot as Record<string, unknown>;
  const rawStrokes = Array.isArray(rec.strokes) ? rec.strokes : [];
  const strokes: AccessoryStroke[] = [];
  for (const item of rawStrokes.slice(0, 10)) {
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    if (!isSafeSvgPath(s.d)) continue;
    const cls = typeof s.cls === "string" && ALLOWED_CLS.has(s.cls) ? s.cls : "trait-ink";
    const wNum = typeof s.w === "number" && Number.isFinite(s.w) ? Math.max(1.4, Math.min(4.2, s.w)) : 2.6;
    strokes.push({ d: s.d.trim(), cls, w: Number(wNum.toFixed(2)) });
  }
  if (strokes.length === 0) return null;

  const rawFills = Array.isArray(rec.fills) ? rec.fills : [];
  const fills: AccessoryFill[] = [];
  for (const item of rawFills.slice(0, 4)) {
    if (!item || typeof item !== "object") continue;
    const f = item as Record<string, unknown>;
    if (!isSafeSvgPath(f.d)) continue;
    const fillKey = typeof f.fill === "string" ? f.fill.trim().toLowerCase() : "surface";
    const style = ALLOWED_FILLS[fillKey] ?? ALLOWED_FILLS.surface!;
    fills.push({ tag: "path", attrs: { d: f.d.trim() }, style });
  }

  const id: CustomAccessoryId = `custom-${cat}-${stamp}`;
  const lookAt = cat === "head" ? { dx: 0, dy: -0.7 } : cat === "hand" ? { dx: 0.72, dy: 0 } : { dx: 0, dy: 0 };
  const safeLabel = label.slice(0, 28) || "style";
  return {
    id,
    cat,
    nameFr: safeLabel,
    nameEn: safeLabel,
    ink: "var(--ink-amber)",
    wrapClass: "acc-group",
    lookAt,
    settleFace: face,
    fills,
    strokes,
    extras: "",
  };
}

function parseFace(rawFace: unknown): AccessoryDef["settleFace"] {
  const base: AccessoryDef["settleFace"] = { eyes: "happy", mouth: "grin", brows: "none" };
  if (!rawFace || typeof rawFace !== "object") return base;
  const f = rawFace as Record<string, unknown>;
  const eyes = typeof f.eyes === "string" && ALLOWED_EYES.has(f.eyes as Eyes) ? (f.eyes as Eyes) : base.eyes;
  const mouth = typeof f.mouth === "string" && ALLOWED_MOUTHS.has(f.mouth as Mouth) ? (f.mouth as Mouth) : base.mouth;
  const brows = typeof f.brows === "string" && ALLOWED_BROWS.has(f.brows as Brows) ? (f.brows as Brows) : base.brows;
  return { eyes, mouth, brows, ...(f.wink === true ? { wink: true } : {}) };
}

/** Parses and strictly validates an AI-generated JSON payload into safe `AccessoryDef[]`. */
export function parseCustomAccessoryJson(raw: string, label = "style"): AccessoryDef[] {
  const jsonText = unwrapJsonObject(raw);
  if (!jsonText) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(jsonText); } catch { return []; }
  if (!parsed || typeof parsed !== "object") return [];
  const rec = parsed as Record<string, unknown>;
  const face = parseFace(rec.face);
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const defs: AccessoryDef[] = [];
  for (const cat of ["head", "eyes", "hand"] as const) {
    const def = sanitizeSlot(cat, rec[cat], label, face, stamp);
    if (def) defs.push(def);
  }
  return defs;
}

/** Re-validates a persisted `AccessoryDef` read back from sessionStorage (defense-in-depth). */
export function isValidCustomAccessoryDef(value: unknown, expectedCat: AccessoryCategory): value is AccessoryDef {
  if (!value || typeof value !== "object") return false;
  const rec = value as Record<string, unknown>;
  if (rec.cat !== expectedCat || typeof rec.id !== "string" || !rec.id.startsWith(`custom-${expectedCat}-`)) return false;
  if (!Array.isArray(rec.strokes) || rec.strokes.length === 0 || rec.strokes.length > 10) return false;
  for (const s of rec.strokes) {
    if (!s || typeof s !== "object") return false;
    const sr = s as Record<string, unknown>;
    if (!isSafeSvgPath(sr.d) || typeof sr.cls !== "string" || !ALLOWED_CLS.has(sr.cls)) return false;
  }
  if (Array.isArray(rec.fills)) {
    for (const f of rec.fills) {
      if (!f || typeof f !== "object") return false;
      const fr = f as Record<string, unknown>;
      if (fr.tag !== "path" || !fr.attrs || typeof fr.attrs !== "object") return false;
      if (!isSafeSvgPath((fr.attrs as Record<string, unknown>).d)) return false;
    }
  }
  return typeof rec.extras === "string" && rec.extras === "";
}
