import { ease } from "./phenixClock";
import { lerp, W_EDGE } from "./phenixField";
import { PhenixPen, hideStroke, scaleAt } from "./phenixPen";
import { isDarkPage, type PhenixStage } from "./phenixStage";

const show = (el: ElementCSSInlineStyle, v: number): void => { el.style.opacity = `${v}`; };
const shake = (S: PhenixStage, x: number, y: number): void => { S.q<SVGGElement>("avatar").setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`); };

/** Fades a freshly closed outline from light sketch chalk back to the Trait's graphite ink while its fill blooms. */
function settleInk(S: PhenixStage, el: SVGGeometryElement, dark: boolean, dur: number, onStep: (p: number) => void): Promise<void> {
  return S.clock.tween(dur, (p, raw) => {
    onStep(p);
    if (dark) el.style.stroke = raw >= 1 ? "" : `color-mix(in srgb, var(--phx-fg) ${Math.round(p * 100)}%, var(--phx-sketch))`;
  }, ease.out);
}

/** No spark from the logo: Trait heats up on its own, trembles, sweats, then self-combusts. */
async function heatUp(S: PhenixStage): Promise<void> {
  const nib = S.geo("nib"), n0 = S.avPt(50, 7);
  let worried = false;
  await S.clock.tween(1.1, (p) => {
    const k = p * p * 1.6;
    shake(S, Math.sin(S.clock.t * 61) * k, Math.cos(S.clock.t * 47) * k * 0.5);
    scaleAt(nib, 50, 7, 1 + p * 0.35 + Math.sin(S.clock.t * 38) * 0.08 * p);
    nib.style.fill = `color-mix(in srgb, #FF6A1A ${Math.round(p * 100)}%, var(--phx-amber))`;
    if (Math.random() < p * 0.5) {
      const a = Math.random() * Math.PI * 2, q = S.avPt(50 + Math.cos(a) * 30, 30 + Math.sin(a) * 30);
      S.fx.smokePuff(q.x, q.y - 6, 0.25);
    }
    if (Math.random() < p * 0.9) S.fx.spark(n0.x, n0.y, 60 + p * 80);
    if (p > 0.55 && !worried) { worried = true; show(S.el("sweat"), 1); }
  }, ease.linear);
}

async function panic(S: PhenixStage): Promise<void> {
  const n = S.avPt(50, 7), nib = S.geo("nib");
  for (let i = 0; i < 30; i++) S.fx.spark(n.x, n.y, 200);
  S.face("panic"); show(S.el("burst"), 1); nib.style.fill = "";
  void S.clock.tween(0.5, (p) => scaleAt(nib, 50, 7, 1 + ease.back(Math.min(1, p * 2)) * 0.5), ease.linear);
  await S.clock.tween(0.55, (p) => {
    const k = (1 - p) * 3.2;
    shake(S, Math.sin(S.clock.t * 70) * k, Math.cos(S.clock.t * 53) * k * 0.6 - Math.sin(Math.PI * p) * 6);
  }, ease.linear);
  shake(S, 0, 0);
}

async function burnDown(S: PhenixStage): Promise<void> {
  const avatar = S.q<SVGGElement>("avatar"), gl = S.gl, raster = S.raster, glc = S.q<HTMLCanvasElement>("gl"), dim = S.q<HTMLElement>("dim");
  const c = S.avPt(50, 50);
  S.fx.resetPile(c.x); S.fx.groundY = S.groundY();
  dim.style.setProperty("--phx-cx", `${c.x}px`); dim.style.setProperty("--phx-cy", `${c.y}px`);
  void S.clock.tween(0.6, (p) => show(dim, p));
  if (!gl || !raster || S.points.length === 0) { await S.clock.tween(0.8, (p) => show(avatar, 1 - p)); return; }
  gl.upload(raster);
  const b = S.burn;
  b.rect = glc.getBoundingClientRect();
  b.p0 = (S.points[0]?.b ?? 0) - 0.02; b.p1 = (S.points[S.points.length - 1]?.b ?? 1) + W_EDGE * 1.25;
  b.prog = b.p0; b.iE = b.iA = 0; b.active = true;
  gl.render({ prog: b.prog, time: S.clock.t, flame: 0, haze: 0, dark: false });
  show(glc, 1); show(avatar, 0);
  await S.clock.tween(3.2, (p) => {
    b.prog = lerp(b.p0, b.p1, p);
    b.flame = Math.min(1, p * 6) * (1 - (Math.max(0, p - 0.85) / 0.15) * 0.6);
    b.haze = Math.min(1, p * 4);
  }, ease.burn);
  b.active = false; gl.clear(); show(glc, 0);
}

async function ashes(S: PhenixStage): Promise<void> {
  await S.clock.until(() => !S.fx.airborneAsh(), 2.2);
  void S.clock.tween(0.9, (p) => show(S.q<HTMLElement>("dim"), 1 - p));
  await S.clock.wait(0.35);
}

/** The hand pokes out of the pile eraser-first, shakes off, then takes its writing pose. The pile stays still. */
async function handRise(S: PhenixStage): Promise<void> {
  const pen = S.pen, gY = S.groundY(), cx = S.avPt(50, 50).x + 4 * S.k, rect = S.q<SVGRectElement>("ground-rect");
  rect.setAttribute("y", "-9999"); rect.setAttribute("height", `${9999 + gY}`);
  pen.x = cx; pen.y = gY + 90 * S.k; pen.rot = -90; pen.scale = pen.baseScale; pen.op = 1; pen.lift = 0;
  await S.clock.tween(0.75, (p) => { pen.y = lerp(gY + 90 * S.k, gY - 14 * S.k, p); pen.rot = -90 + Math.sin(p * 14) * 6 * (1 - p); }, ease.back);
  rect.setAttribute("height", "99999");
  await S.clock.tween(0.5, (p) => { pen.rot = -90 + Math.sin(p * Math.PI * 5) * 14 * (1 - p); pen.y = gY - 14 * S.k - Math.sin(Math.PI * p) * 22 * S.k; }, ease.linear);
  await S.clock.tween(0.38, (p) => { pen.rot = lerp(-90, PhenixPen.rest, p); pen.y = gY - (36 + p * 8) * S.k; });
}

/** Ashes fade where they lie, top of the pile first, while the line comes back. */
function fadeAshes(S: PhenixStage, dur: number): Promise<void> {
  const pile = S.fx.settledAsh();
  let k = 0;
  return S.clock.tween(dur, (p) => { for (const target = Math.floor(p * pile.length); k < target; k++) { const a = pile[k]; if (a) a.fade = 1; } });
}

async function redraw(S: PhenixStage): Promise<void> {
  const pen = S.pen, cons = S.geo("cons"), ring = S.geo("ring"), eyeL = S.geo("eye-l"), eyeR = S.geo("eye-r");
  const nib = S.geo("nib"), burst = S.q<SVGGElement>("burst"), fill = S.el("fill");
  const dark = isDarkPage(), consOp = dark ? 0.42 : 0.3;
  S.face("idle");
  for (const el of [cons, ring, eyeL, eyeR]) hideStroke(el);
  show(fill, 0); show(burst, 0); show(nib, 0); scaleAt(nib, 50, 7, 0); show(S.el("avatar"), 1);
  void fadeAshes(S, 3.6);
  await pen.goTo(cons, 0.42);
  await pen.stroke(cons, 0.5, ease.inOut, consOp);
  if (dark) ring.style.stroke = "var(--phx-sketch)";
  await pen.goTo(ring, 0.16);
  await pen.stroke(ring, 0.95);
  void settleInk(S, ring, dark, 0.32, (p) => show(fill, p));
  await pen.goTo(eyeL, 0.3); await pen.stroke(eyeL, 0.17, ease.out);
  await pen.goTo(eyeR, 0.16); await pen.stroke(eyeR, 0.17, ease.out);
  await pen.tap(nib, 50, 7);
  show(burst, 1);
  const rays = [...burst.querySelectorAll<SVGGeometryElement>("path")];
  for (const ray of rays) hideStroke(ray);
  void S.clock.tween(0.32, (p) => {
    for (const ray of rays) { ray.style.opacity = "1"; ray.style.strokeDashoffset = `${ray.getTotalLength() * (1 - p)}`; }
  }, ease.out).then(() => S.clock.tween(0.4, (p) => show(burst, 1 - p))).catch(() => undefined);
  void S.clock.tween(0.5, (p) => show(cons, consOp * (1 - p)));
  S.look.next = S.clock.t + 0.15;
  await S.clock.wait(0.15);
}

async function drawShiro(S: PhenixStage): Promise<void> {
  const pen = S.pen, head = S.geo("s-head"), earL = S.geo("s-ear-l"), earR = S.geo("s-ear-r");
  const nose = S.geo("s-nose"), mouth = S.geo("s-mouth"), tongue = S.geo("s-tongue");
  const eyeL = S.geo("s-eye-l"), eyeR = S.geo("s-eye-r"), dark = isDarkPage();
  for (const el of [head, earL, earR, nose, mouth, tongue]) hideStroke(el);
  head.style.fillOpacity = "0"; earL.style.fillOpacity = "0"; earR.style.fillOpacity = "0";
  nose.style.fillOpacity = "0"; tongue.style.fillOpacity = "0";
  show(eyeL, 0); scaleAt(eyeL, -10, -3, 0); show(eyeR, 0); scaleAt(eyeR, 10, -3, 0);
  show(S.el("wouf"), 0); S.q<SVGRectElement>("wouf-rect").setAttribute("width", "0");
  show(S.el("shiro"), 1);
  S.look.x = 2.4; S.look.y = 0.6;
  if (dark) head.style.stroke = "var(--phx-sketch)";
  await pen.goTo(head, 0.45);
  await pen.stroke(head, 1.05);
  void settleInk(S, head, dark, 0.28, (p) => { head.style.fillOpacity = `${p}`; });
  if (dark) earL.style.stroke = "var(--phx-sketch)";
  await pen.goTo(earL, 0.2); await pen.stroke(earL, 0.26);
  void settleInk(S, earL, dark, 0.22, (p) => { earL.style.fillOpacity = `${p}`; });
  if (dark) earR.style.stroke = "var(--phx-sketch)";
  await pen.goTo(earR, 0.24); await pen.stroke(earR, 0.26);
  void settleInk(S, earR, dark, 0.22, (p) => { earR.style.fillOpacity = `${p}`; });
  await pen.tap(eyeL, -10, -3); await pen.tap(eyeR, 10, -3);
  await pen.goTo(nose, 0.18); await pen.stroke(nose, 0.24, ease.out);
  void S.clock.tween(0.2, (p) => { nose.style.fill = "var(--phx-fg)"; nose.style.fillOpacity = `${p}`; });
  await pen.goTo(mouth, 0.14); await pen.stroke(mouth, 0.34);
  await pen.goTo(tongue, 0.12); await pen.stroke(tongue, 0.16, ease.out);
  void S.clock.tween(0.2, (p) => { tongue.style.fillOpacity = `${p}`; });
}

/** The pencil twirls away, Shiro barks, Trait winks; then the real Trait takes over and Shiro trots off. */
async function finale(S: PhenixStage, reveal: () => void): Promise<void> {
  const pen = S.pen, sx = pen.x, sy = pen.y, shiro = S.q<SVGGElement>("shiro");
  const wouf = S.q<SVGRectElement>("wouf-rect"), woufText = S.el("wouf");
  void S.clock.tween(0.75, (p) => {
    pen.x = sx + p * 115 * S.k; pen.y = sy + p * 54 * S.k;
    pen.rot = PhenixPen.rest + ease.inOut(p) * 360; pen.op = 1 - ease.in(p); pen.lift = Math.sin(Math.PI * p) * 14;
  });
  S.shiro.live = true; S.shiro.next = S.clock.t + 0.5;
  await S.clock.wait(0.5);
  show(woufText, 1);
  void S.clock.tween(0.45, (p) => wouf.setAttribute("width", `${p * 80}`), ease.out);
  await S.clock.tween(0.36, (p) => {
    const j = Math.abs(Math.sin(Math.PI * p * 2) * 3 * (1 - p));
    shiro.setAttribute("transform", `translate(174 ${(74 - j * 1.6).toFixed(2)}) scale(${(0.82 + Math.sin(Math.PI * p) * 0.03).toFixed(3)})`);
  }, ease.linear);
  await S.clock.wait(0.25);
  S.face("wink"); await S.clock.wait(0.45);
  S.face("idle"); S.look.x = 0; S.look.y = 0;
  await S.clock.wait(0.2);
  reveal();
  void S.clock.tween(0.3, (p) => show(S.el("avatar"), 1 - p));
  await S.clock.wait(1.6);
  await S.clock.tween(0.5, (p) => { show(shiro, 1 - p); shiro.setAttribute("transform", `translate(${174 + p * 24} 74) scale(.82)`); });
}

/** Reduced motion: a calm fade out and back, Shiro appears, no fire or particles. */
async function reducedPlay(S: PhenixStage, reveal: () => void): Promise<void> {
  const avatar = S.el("avatar"), shiro = S.el("shiro");
  await S.clock.tween(0.35, (p) => show(avatar, 1 - p * 0.85));
  await S.clock.wait(0.3);
  await S.clock.tween(0.4, (p) => show(avatar, 0.15 + p * 0.85));
  for (const n of ["s-head", "s-ear-l", "s-ear-r", "s-nose", "s-tongue"]) S.geo(n).style.fillOpacity = "1";
  S.geo("s-nose").style.fill = "var(--phx-fg)";
  S.q<SVGRectElement>("wouf-rect").setAttribute("width", "80");
  show(S.el("wouf"), 1);
  await S.clock.tween(0.4, (p) => show(shiro, p));
  reveal(); show(avatar, 0);
  await S.clock.wait(1.8);
  await S.clock.tween(0.4, (p) => show(shiro, 1 - p));
}

/** Runs the whole egg. `reveal` hands the stage back to the real Trait once the copy matches it again. */
export async function runPhenix(S: PhenixStage, reduced: boolean, reveal: () => void): Promise<void> {
  if (reduced) { await reducedPlay(S, reveal); return; }
  await heatUp(S);
  await panic(S);
  await burnDown(S);
  await ashes(S);
  await handRise(S);
  await redraw(S);
  await drawShiro(S);
  await finale(S, reveal);
}
