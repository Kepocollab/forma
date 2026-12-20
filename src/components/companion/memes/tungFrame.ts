import { clamp, easeOutBack, easeOutCubic, invLerp, lerp, smooth, type MemeStageBox } from "./memeMath";
import {
  computeTungKinematics, TUNG_CALM_START, TUNG_CHISEL_HITS, TUNG_DUR, TUNG_RETURN_START, TUNG_STRIKES, tungWin,
} from "./tungGeometry";
import { TUNG_DRAW_STROKES, TUNG_FILL_IDS, TUNG_LIMB_FILL_IDS } from "./tungPaths";

export const TUNG_CALLOUT_POS = [
  { id: "cT1", ul: "uT1", x: 116, y: 178, rot: -8 },
  { id: "cT2", ul: "uT2", x: 494, y: 148, rot: 7 },
  { id: "cT3", ul: "uT3", x: 138, y: 88, rot: -5 },
] as const;

/** Applies one deterministic 60/120 Hz frame directly onto TungStage's SVG element map. */
export function applyTungFrame(
  els: Map<string, SVGElement>, sparks: readonly SVGElement[],
  t: number, box: MemeStageBox, reduced: boolean, gazeX: number, gazeY: number,
): void {
  const k = computeTungKinematics(t, box, reduced);
  const set = (id: string, attr: string, val: string): void => { els.get(id)?.setAttribute(attr, val); };

  set("vignette", "opacity", k.vignetteAlpha.toFixed(3));
  set("cam", "transform", `translate(${(300 + k.shakeX).toFixed(2)} ${(166 + k.shakeY).toFixed(2)}) scale(${k.camScale.toFixed(4)}) translate(-300 -166)`);
  set("rays", "opacity", k.raysAlpha.toFixed(3));
  if (k.raysAlpha > 0.005 && !reduced) {
    set("rays", "transform", `translate(300 166) rotate(${(t * 4.4).toFixed(2)}) translate(-300 -166)`);
  }

  set("hero", "transform", `translate(${k.heroX.toFixed(2)} ${k.heroY.toFixed(2)}) rotate(${k.rot.toFixed(2)}) scale(${(k.baseScale * k.sx).toFixed(4)} ${(k.baseScale * k.sy).toFixed(4)}) translate(-50 -50)`);
  set("bodyWhite", "d", k.bodyD); set("bodyWood", "d", k.bodyD); set("bodyStroke", "d", k.bodyD);
  set("bodyWood", "opacity", k.woodBlend.toFixed(3));

  if (k.echoAlpha > 0.005 && !reduced) {
    const u2 = clamp((k.echoU - 0.14) / 0.86, 0, 1);
    set("echo1", "d", k.bodyD); set("echo1", "opacity", k.echoAlpha.toFixed(3));
    set("echo1", "transform", `translate(50 30) scale(${(1 + easeOutCubic(k.echoU) * 0.24).toFixed(3)}) translate(-50 -30)`);
    set("echo2", "d", k.bodyD); set("echo2", "opacity", (u2 > 0 ? (1 - u2) * 0.44 : 0).toFixed(3));
    set("echo2", "transform", `translate(50 30) scale(${(1 + easeOutCubic(u2) * 0.35).toFixed(3)}) translate(-50 -30)`);
  } else { set("echo1", "opacity", "0"); set("echo2", "opacity", "0"); }

  const returning = t >= TUNG_RETURN_START;
  const fillStr = k.woodBlend.toFixed(3);
  for (const id of TUNG_FILL_IDS) set(id, "opacity", fillStr);
  set("woodHatch", "opacity", (k.woodBlend * 0.92).toFixed(3));
  const limbStr = k.limbFillOp.toFixed(3);
  for (const id of TUNG_LIMB_FILL_IDS) set(id, "opacity", limbStr);

  const total = TUNG_DRAW_STROKES.length;
  for (let i = 0; i < total; i += 1) {
    const st = TUNG_DRAW_STROKES[i];
    if (!st) continue;
    const revStart = ((total - 1 - i) / total) * 0.18 + TUNG_RETURN_START;
    const p = reduced ? 1 : returning ? 1 - invLerp(revStart, revStart + 0.18, t) : invLerp(st.a, st.b, t);
    set(st.id, "stroke-dashoffset", (1.02 * (1 - clamp(p, 0, 1))).toFixed(3));
    set(st.id, "opacity", p <= 0.005 ? "0" : "1");
  }

  set("armLeft", "transform", `rotate(${k.armLeftRot.toFixed(2)} 20 42)`);
  set("armRight", "transform", `rotate(${k.armRightRot.toFixed(2)} 80 42)`);
  set("batPivot", "transform", `rotate(${k.batRot.toFixed(2)} 110 62)`);
  set("batSmear", "opacity", k.smearAlpha.toFixed(3));

  const castOp = reduced ? 1 : returning ? 1 - smooth(invLerp(4.55, 4.80, t)) : smooth(invLerp(1.08, 1.30, t));
  set("castShadow", "opacity", castOp.toFixed(3));
  set("floorCracks", "opacity", (k.cracksProg * 0.78).toFixed(3));
  const crOff = (1.02 * (1 - k.cracksProg)).toFixed(3);
  for (let i = 0; i < 6; i += 1) set(`cr${i}`, "stroke-dashoffset", crOff);

  if (k.waveAlpha > 0.005 && !reduced) {
    const grow = easeOutCubic(k.waveProgress), sc = lerp(0.84, k.waveMassive ? 1.28 : 1.15, grow);
    const sh = grow * (k.waveMassive ? 18 : 12), op = k.waveAlpha.toFixed(3);
    set("wavesL", "opacity", op);
    set("wavesL", "transform", `translate(${(-sh).toFixed(1)} 0) translate(224 176) scale(${sc.toFixed(3)}) translate(-224 -176)`);
    set("wavesR", "opacity", op);
    set("wavesR", "transform", `translate(${sh.toFixed(1)} 0) translate(384 176) scale(${sc.toFixed(3)}) translate(-384 -176)`);
  } else { set("wavesL", "opacity", "0"); set("wavesR", "opacity", "0"); }
  set("impactBurst", "opacity", k.burstAlpha.toFixed(3));

  // Atomic face crossfade (zero 4-eye overlap) + double blink on innocent return
  const traitExit = reduced ? 0 : 1 - smooth(invLerp(0.84, 0.96, t));
  const sahurEnter = reduced ? 1 : returning ? 1 - smooth(invLerp(4.68, 4.90, t)) : smooth(invLerp(1.00, 1.14, t));
  const neutralOp = reduced ? 0 : t < 0.14 ? 1 : returning ? smooth(invLerp(4.84, 5.02, t)) : 0;
  set("eyesNeutral", "opacity", neutralOp.toFixed(3));
  const dblBlink = t >= 5.00 && t <= 5.13 ? 1 - 0.9 * Math.sin(((t - 5.00) / 0.13) * Math.PI)
    : t >= 5.17 && t <= 5.29 ? 1 - 0.9 * Math.sin(((t - 5.17) / 0.12) * Math.PI) : 1;
  set("eyesNeutral", "transform", `translate(50 45.5) scale(1 ${dblBlink.toFixed(3)}) translate(-50 -45.5)`);
  set("eyesWide", "opacity", (!reduced && t >= 0.14 && !returning ? traitExit : 0).toFixed(3));
  set("browRaise", "opacity", (!reduced ? tungWin(t, 0.10, 0.22, 0.80, 0.92) : 0).toFixed(3));
  set("mouthO", "opacity", (!reduced ? tungWin(t, 0.12, 0.24, 0.80, 0.93) : 0).toFixed(3));
  const smileIn = !reduced && t >= 4.98 ? smooth(invLerp(4.98, 5.16, t)) * (1 - smooth(invLerp(5.26, TUNG_DUR, t))) : 0;
  set("smile", "opacity", smileIn.toFixed(3)); set("smile", "stroke-dashoffset", (1 - smileIn).toFixed(3));

  set("sahurFace", "opacity", sahurEnter.toFixed(3));
  set("sEyesOpen", "opacity", k.impactFace ? "0" : "1");
  set("sEyesImp", "opacity", k.impactFace ? "1" : "0");
  set("sIrises", "transform", `translate(${(gazeX * 3.6).toFixed(2)} ${(gazeY * 3.8).toFixed(2)})`);
  set("sMouthCalm", "opacity", k.shoutFace ? "0" : "1");
  set("sMouthShout", "opacity", k.shoutFace ? "1" : "0");

  set("nib", "opacity", k.nibVisible ? "1" : "0");
  if (k.nibVisible) set("nib", "transform", `translate(${k.nibX.toFixed(1)} ${k.nibY.toFixed(1)})`);

  for (let h = 0; h < TUNG_CHISEL_HITS.length; h += 1) {
    const ch = TUNG_CHISEL_HITS[h];
    if (!ch) continue;
    const u = (t - ch.t0) / 0.28, active = u >= 0 && u < 1 && !reduced;
    for (let s = 0; s < 6; s += 1) {
      const sp = sparks[h * 6 + s];
      if (!sp) continue;
      if (!active) { sp.setAttribute("opacity", "0"); continue; }
      const base = ch.dir === -1 ? Math.PI : ch.dir === 1 ? 0 : -Math.PI * 0.5;
      const a = base + (s - 2.5) * 0.34, r0 = 4 + easeOutCubic(u) * 16, r1 = r0 + (1 - u) * 12;
      sp.setAttribute("d", `M ${(ch.x + Math.cos(a) * r0).toFixed(1)} ${(ch.y + Math.sin(a) * r0).toFixed(1)} L ${(ch.x + Math.cos(a) * r1).toFixed(1)} ${(ch.y + Math.sin(a) * r1).toFixed(1)}`);
      sp.setAttribute("opacity", (1 - u).toFixed(3));
    }
  }

  for (let i = 0; i < TUNG_CALLOUT_POS.length; i += 1) {
    const c = TUNG_CALLOUT_POS[i], st = TUNG_STRIKES[i];
    if (!c || !st) continue;
    if (reduced || t < st.hit || t >= TUNG_CALM_START + 0.36) { set(c.id, "opacity", "0"); continue; }
    const age = t - st.hit, pop = easeOutBack(invLerp(0, 0.15, age), 1.5);
    const fade = 1 - smooth(invLerp(TUNG_CALM_START - 0.04, TUNG_CALM_START + 0.34, t));
    set(c.id, "opacity", (clamp(pop, 0, 1) * fade).toFixed(3));
    set(c.id, "transform", `translate(${c.x} ${c.y}) rotate(${c.rot}) scale(${lerp(0.55, 1, pop).toFixed(3)})`);
    set(c.ul, "stroke-dashoffset", (1.02 * (1 - invLerp(0.02, 0.16, age))).toFixed(3));
  }

  const stampOp = reduced ? 1 : tungWin(t, TUNG_CALM_START, TUNG_CALM_START + 0.26, TUNG_RETURN_START, TUNG_RETURN_START + 0.22);
  set("stamp", "opacity", stampOp.toFixed(3));
  set("stamp", "transform", `translate(0 ${((1 - stampOp) * 8).toFixed(1)})`);
  const lineProg = reduced ? 1 : smooth(invLerp(TUNG_CALM_START + 0.06, TUNG_CALM_START + 0.36, t));
  set("stampLine", "stroke-dashoffset", (1.02 * (1 - lineProg)).toFixed(3));
}
