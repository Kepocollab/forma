import { clamp, easeInCubic, easeOutBack, easeOutCubic, invLerp, lerp, rngSeed, smooth } from "./memeMath";

export const SWARM_DUR = 5.80, SIM_FPS = 120, SIM_FRAMES = Math.round(SWARM_DUR * SIM_FPS) + 1, MINI_COUNT = 128, ROPE_NODES = 12;

export interface SwarmHeroState {
  hx: number; hy: number; hRot: number; sx: number; sy: number; handX: number; handY: number;
  lassoActive: boolean; whipForceX: number; whipForceY: number; shout: number; squeeze: boolean;
}
export interface SwarmDust { x: number; y: number; u: number; r: number; }
export interface SwarmImpact { x: number; y: number; u: number; dir: number; waveEnd: number; }
export interface SwarmFrame {
  hero: SwarmHeroState; hairAngle: number; backHairAngle: number; camX: number; camY: number; liveCount: number;
  rope: ReadonlyArray<readonly [number, number]>; miniBuf: Float32Array;
  dusts: readonly SwarmDust[]; impacts: readonly SwarmImpact[];
}

interface CrackEvent { t: number; x: number; y: number; dir: number; waveStart: number; waveEnd: number; fired: boolean; }
interface MiniAgent {
  r: number; spawnT: number; absorbT: number; x: number; y: number; z: number; vx: number; vz: number;
  floorY: number; dir: number; speedBase: number; phase: number; spin: number; spinVel: number;
  smackTimer: number; turboTimer: number; sx: number; sy: number; hasPencil: boolean;
}
interface RopeNode { x: number; y: number; ox: number; oy: number; }
interface TimedDust { x: number; y: number; t0: number; dur: number; r: number; }
interface TimedImpact { x: number; y: number; t0: number; dur: number; dir: number; waveEnd: number; }

const HERO_X = 300, HERO_Y = 156, SEG_LEN = 17.5, BUCKETS = 24, R_BY_WAVE: readonly number[] = [11.6, 10.4, 9.4, 8.2, 7.2];

function createMinis(rand: () => number, cracks: readonly CrackEvent[]): MiniAgent[] {
  return Array.from({ length: MINI_COUNT }, (_, i) => {
    const wave = i < 8 ? 0 : i < 16 ? 1 : i < 32 ? 2 : i < 64 ? 3 : 4, side = i % 2 === 0 ? -1 : 1;
    let spawnT = 0.48 + i * 0.048, startX = HERO_X, startY = HERO_Y + 12;
    let initVx = Math.cos(-Math.PI * 0.5 + side * (0.35 + rand() * 0.85)) * (185 + rand() * 170), initVz = 205 + rand() * 130;
    const ce = wave > 0 ? cracks[wave - 1] : undefined;
    if (ce) {
      spawnT = ce.t + ((i - ce.waveStart) / (ce.waveEnd - ce.waveStart)) * (wave === 4 ? 0.14 : 0.09);
      startX = clamp(ce.x + (wave === 4 ? (rand() - 0.5) * 340 : (rand() - 0.5) * 90), 36, 564);
      startY = clamp(ce.y + (rand() - 0.5) * 38, 226, 336);
      const burstAngle = (rand() - 0.5) * Math.PI * 1.4, burstSpd = 165 + rand() * 270;
      initVx = Math.sin(burstAngle) * burstSpd + (wave === 4 ? (rand() - 0.5) * 160 : -ce.dir * 80); initVz = 185 + rand() * 200;
    }
    const floorY = 246 + (((i * 37) % MINI_COUNT) / MINI_COUNT) * 110 + (rand() - 0.5) * 6;
    const absorbT = 4.74 + ((MINI_COUNT - 1 - i) / MINI_COUNT) * 0.36 + rand() * 0.04;
    return {
      r: (R_BY_WAVE[wave] ?? 7.2) + (rand() - 0.5) * 1.2, spawnT, absorbT, x: startX, y: startY, z: 0, vx: initVx, vz: initVz,
      floorY, dir: initVx >= 0 ? 1 : -1, speedBase: 130 + rand() * 115, phase: rand() * Math.PI * 2, spin: 0,
      spinVel: (rand() - 0.5) * 520, smackTimer: wave > 0 ? 0.34 : 0, turboTimer: wave >= 3 ? 1.4 : 0, sx: 1, sy: 1, hasPencil: i % 5 === 0,
    };
  });
}

function evalHeroAndHand(t: number): SwarmHeroState {
  let hx = HERO_X, hy = HERO_Y, hRot = 0, sx = 1, sy = 1;
  let handX = hx + 64, handY = hy + 14, lassoActive = false, whipForceX = 0, whipForceY = 0, shout = 0, squeeze = false;

  if (t >= 0.08 && t < 0.50) {
    const u = (t - 0.08) / 0.42;
    if (u < 0.35) { const hop = Math.sin((u / 0.35) * Math.PI); hy -= hop * 16; sx = 1 - hop * 0.08; sy = 1 + hop * 0.09; }
    else { const b = Math.exp(-((u - 0.35) / 0.65) * 6.5) * Math.sin(((u - 0.35) / 0.65) * Math.PI * 2.5); sx = 1 + b * 0.16; sy = 1 - b * 0.15; hy += b * 6; }
  }
  if (t >= 0.48 && t < 1.24) {
    const u = smooth(invLerp(0.48, 0.66, t)) * (1 - smooth(invLerp(1.08, 1.24, t))), pulse = Math.sin(t * 42);
    sx = 1 + pulse * 0.075 * u; sy = 1 - pulse * 0.068 * u; hy += Math.cos(t * 42) * 3.5 * u; hRot = Math.sin(t * 24) * 6.5 * u;
  }
  if (t >= 1.30 && t <= 4.72) {
    lassoActive = true;
    if (t < 1.92) {
      const w = (t - 1.30) * 24.5;
      handX = hx + 68 + Math.cos(w) * 22; handY = hy - 58 + Math.sin(w) * 10;
      hRot = -7 + Math.cos(w) * 6.5; whipForceX = -Math.sin(w) * 1900; whipForceY = Math.cos(w) * 720 - 200;
    } else if (t < 2.72) {
      const u = (t - 1.92) / 0.80;
      if (u < 0.22) {
        const f = easeInCubic(u / 0.22);
        handX = lerp(hx + 34, hx + 86, f); handY = lerp(hy - 66, hy + 26, f);
        hRot = lerp(-15, 21, f); whipForceX = 5400 * f; whipForceY = 3900 * f; sx = 1.14; sy = 0.88; if (u > 0.14) squeeze = true;
      } else {
        const f = easeOutCubic((u - 0.22) / 0.78);
        handX = lerp(hx + 86, hx - 58, f); handY = lerp(hy + 26, hy - 94, Math.sin(f * Math.PI * 0.72));
        hRot = lerp(21, -8, f); whipForceX = lerp(1200, -1400, f); whipForceY = lerp(500, -850, f);
      }
      if (t >= 2.00 && t <= 2.70) shout = 1;
    } else if (t < 3.60) {
      const u = (t - 2.72) / 0.88;
      if (u < 0.22) {
        const f = easeInCubic(u / 0.22);
        handX = lerp(hx - 28, hx - 86, f); handY = lerp(hy - 68, hy + 28, f);
        hRot = lerp(12, -23, f); whipForceX = -5600 * f; whipForceY = 4000 * f; sx = 1.15; sy = 0.87; if (u > 0.14) squeeze = true;
      } else {
        const f = easeOutCubic((u - 0.22) / 0.78);
        handX = lerp(hx - 86, hx + 68, f); handY = lerp(hy + 28, hy - 94, Math.sin(f * Math.PI * 0.72));
        hRot = lerp(-23, 9, f); whipForceX = lerp(-1200, 1600, f); whipForceY = lerp(400, -900, f);
      }
      if (t >= 2.84 && t <= 3.56) shout = 2;
    } else if (t < 4.54) {
      const u = (t - 3.60) / 0.84, phase = (u - 0.08) * Math.PI * 2.85, side = Math.sin(phase);
      handX = hx + side * 92; handY = hy - 92 + side * side * 112; hRot = side * 19;
      whipForceX = Math.cos(phase) * 6200; whipForceY = side * side * 3800 - 300;
      hx += side * 9; hy += Math.abs(side) * -5;
      if (t >= 3.68 && t <= 4.58) shout = 3;
    } else {
      const u = easeInCubic((t - 4.54) / 0.18);
      handX = lerp(hx + 64, hx + 30, u); handY = lerp(hy - 18, hy + 10, u); hRot = lerp(6, 0, u);
    }
  }
  if (t >= 5.16 && t <= 5.72) {
    const u = (t - 5.16) / 0.56, b = Math.exp(-u * 6.0) * Math.sin(u * Math.PI * 2.4);
    sx = 1 + b * 0.11; sy = 1 - b * 0.10; hy += Math.abs(b) * -4.5;
  }
  return { hx, hy, hRot, sx, sy, handX, handY, lassoActive, whipForceX, whipForceY, shout, squeeze };
}

function stepRope(rope: RopeNode[], hero: SwarmHeroState, cracks: readonly CrackEvent[], t: number, dt: number): void {
  const head = rope[0], tip = rope[ROPE_NODES - 1];
  if (head) { head.x = hero.handX; head.y = hero.handY; head.ox = hero.handX; head.oy = hero.handY; }
  for (let i = 1; i < ROPE_NODES; i++) {
    const n = rope[i]; if (!n) continue;
    const vx = (n.x - n.ox) * 0.89, vy = (n.y - n.oy) * 0.89, w = i / (ROPE_NODES - 1);
    n.ox = n.x; n.oy = n.y;
    n.x += vx + hero.whipForceX * w * w * dt * dt; n.y += vy + (960 + hero.whipForceY * w) * dt * dt;
  }
  if (tip) for (const ce of cracks) if (Math.abs(t - ce.t) < 0.068) {
    const pull = (1 - Math.abs(t - ce.t) / 0.068) * 0.75;
    tip.x = lerp(tip.x, ce.x, pull); tip.y = lerp(tip.y, ce.y, pull);
  }
  for (let iter = 0; iter < 6; iter++) {
    if (head) { head.x = hero.handX; head.y = hero.handY; }
    for (let i = 0; i < ROPE_NODES - 1; i++) {
      const a = rope[i], b = rope[i + 1]; if (!a || !b) continue;
      const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy) || 0.001, diff = (dist - SEG_LEN) / dist;
      if (i === 0) { b.x -= dx * diff; b.y -= dy * diff; } else { a.x += dx * diff * 0.45; a.y += dy * diff * 0.45; b.x -= dx * diff * 0.55; b.y -= dy * diff * 0.55; }
      if (b.y > 338) b.y = 338; else if (b.y < 20) b.y = 20;
    }
  }
}

function repelPair(a: MiniAgent, o: MiniAgent, kPos: number, kVel: number): void {
  const minD = (a.r + o.r) * 1.18, dx = a.x - o.x, dy = (a.y - o.y) * 1.45, d2 = dx * dx + dy * dy;
  if (d2 <= 0.01 || d2 >= minD * minD) return;
  const dist = Math.sqrt(d2), nx = dx / dist, ov = (minD - dist) * kPos;
  a.x += nx * ov; o.x -= nx * ov;
  if (kVel > 0) { a.vx += nx * ov * kVel; o.vx -= nx * ov * kVel; }
}

function repelBuckets(buckets: readonly (readonly MiniAgent[])[]): void {
  for (let b = 0; b < BUCKETS; b++) {
    const list = buckets[b], nextList = b + 1 < BUCKETS ? buckets[b + 1] : undefined;
    if (!list) continue;
    for (let j = 0; j < list.length; j++) {
      const a = list[j]; if (!a) continue;
      for (let k = j + 1; k < list.length; k++) { const o = list[k]; if (o) repelPair(a, o, 0.16, 16); }
      if (nextList) for (let k = 0; k < nextList.length; k++) { const o = nextList[k]; if (o) repelPair(a, o, 0.14, 0); }
    }
  }
}

function packMiniBuf(minis: readonly MiniAgent[], t: number): Float32Array {
  const visible: Array<{ m: MiniAgent; sc: number }> = [];
  for (const m of minis) {
    let sc = 0;
    if (t >= m.spawnT && t < m.absorbT) { const age = t - m.spawnT; sc = age < 0.15 ? easeOutBack(age / 0.15, 2.0) : 1; }
    else if (t >= m.absorbT && t < m.absorbT + 0.28) sc = 1 - easeInCubic((t - m.absorbT) / 0.28);
    if (sc > 0.02) visible.push({ m, sc });
  }
  visible.sort((a, b) => a.m.y - b.m.y);
  const buf = new Float32Array(visible.length * 10);
  for (let j = 0; j < visible.length; j++) {
    const item = visible[j]; if (!item) continue;
    const { m, sc } = item, o = j * 10;
    buf[o] = m.x; buf[o + 1] = m.y; buf[o + 2] = m.z; buf[o + 3] = m.r; buf[o + 4] = sc; buf[o + 5] = m.sx; buf[o + 6] = m.sy;
    buf[o + 7] = m.spin * (Math.PI / 180);
    buf[o + 8] = (m.vx >= 0 ? 1 : 0) | (m.smackTimer > 0 ? 2 : 0) | (m.turboTimer > 0 ? 4 : 0) | (m.hasPencil ? 8 : 0);
    buf[o + 9] = t * (m.turboTimer > 0 ? 36 : 24) + m.phase;
  }
  return buf;
}

export function buildSwarmSimulation(): SwarmFrame[] {
  const rand = rngSeed(20261228), dt = 1 / SIM_FPS;
  const cracks: CrackEvent[] = [
    { t: 2.09, x: 468, y: 274, dir: 1, waveStart: 8, waveEnd: 16, fired: false },
    { t: 2.91, x: 132, y: 280, dir: -1, waveStart: 16, waveEnd: 32, fired: false },
    { t: 3.79, x: 454, y: 268, dir: 1, waveStart: 32, waveEnd: 64, fired: false },
    { t: 4.10, x: 148, y: 274, dir: -1, waveStart: 64, waveEnd: 128, fired: false },
  ];
  const rope: RopeNode[] = Array.from({ length: ROPE_NODES }, (_, i) => ({ x: HERO_X + 58 + i * 7, y: HERO_Y - 12 - i * 3, ox: HERO_X + 58 + i * 7, oy: HERO_Y - 12 - i * 3 }));
  const minis = createMinis(rand, cracks), dusts: TimedDust[] = [], impacts: TimedImpact[] = [], frames: SwarmFrame[] = [];
  const buckets: MiniAgent[][] = Array.from({ length: BUCKETS }, () => []);
  let hairAngle = 0, hairVel = 0, backHairAngle = 0, backHairVel = 0;

  for (let f = 0; f < SIM_FRAMES; f++) {
    const t = f * dt, hero = evalHeroAndHand(t);
    const hairTarget = -hero.hRot * 0.62 + (hero.shout ? Math.sin(t * 38) * 4.5 : 0);
    hairVel += (-240 * (hairAngle - hairTarget) - 15 * hairVel) * dt; hairAngle += hairVel * dt;
    backHairVel += (-170 * (backHairAngle - hairAngle * 1.25) - 12 * backHairVel) * dt; backHairAngle += backHairVel * dt;
    stepRope(rope, hero, cracks, t, dt);

    for (const ce of cracks) {
      if (ce.fired || t < ce.t) continue;
      ce.fired = true; impacts.push({ x: ce.x, y: ce.y, t0: t, dur: 0.38, dir: ce.dir, waveEnd: ce.waveEnd });
      for (let j = 0; j < ce.waveStart; j++) {
        const m = minis[j]; if (!m || Math.hypot(m.x - ce.x, (m.y - m.z) - ce.y) >= 220) continue;
        const pushDir = m.x >= ce.x ? 1 : -1;
        m.smackTimer = 0.50; m.turboTimer = 1.45; m.sx = 1.46; m.sy = 0.60;
        m.vx = pushDir * (290 + rand() * 200) + ce.dir * 130; m.vz = 230 + rand() * 155; m.spinVel = pushDir * (560 + rand() * 340);
        if (dusts.length < 48) dusts.push({ x: m.x, y: m.floorY, t0: t, dur: 0.34, r: 8.5 });
      }
      const v = ce.t === 2.91 ? minis[3] : undefined;
      if (v) { v.smackTimer = 0.80; v.vx = 460; v.vz = 360; v.spinVel = 980; }
    }

    for (const b of buckets) b.length = 0;
    let liveCount = 0;
    for (let i = 0; i < MINI_COUNT; i++) {
      const m = minis[i]; if (!m) continue;
      if (t >= m.spawnT && t < m.absorbT) {
        liveCount++; m.vz -= 1000 * dt; m.z += m.vz * dt;
        if (Math.abs(m.x - HERO_X) < 76 && m.y - m.z < 214) { m.z = Math.max(0, m.y - 214); if (m.vz > 0) m.vz *= 0.25; }
        if (m.z <= 0) {
          m.z = 0;
          if (m.vz < -90) {
            m.vz = -m.vz * 0.34; m.sx = 1.24; m.sy = 0.78;
            if (dusts.length < 44 && i % 3 === 0) dusts.push({ x: m.x, y: m.floorY + 5, t0: t, dur: 0.28, r: 5.5 });
          } else {
            m.vz = (58 + (i % 4) * 16) * (m.turboTimer > 0 ? 1.65 : t > 3.70 ? 1.55 : 1.0); m.sx = 0.90; m.sy = 1.12;
            if (dusts.length < 36 && f % 24 === i % 24) dusts.push({ x: m.x - m.dir * 7, y: m.floorY + 6, t0: t, dur: 0.24, r: 4.0 });
          }
        }
        m.vx = lerp(m.vx, m.dir * m.speedBase * (m.turboTimer > 0 ? 1.85 : t > 3.70 ? 1.72 : 1.18), dt * (m.smackTimer > 0 ? 1.4 : 4.2));
        m.x += m.vx * dt; m.y = lerp(m.y, m.floorY, dt * 6);
        if (m.smackTimer <= 0 && Math.abs(Math.sin(t * 3.6 + m.phase * 2.1)) > 0.996) m.dir *= -1;
        if (m.x < 22) { m.x = 22; m.vx = Math.max(145, Math.abs(m.vx) * 1.02); m.dir = 1; m.sx = 0.80; m.sy = 1.22; }
        if (m.x > 578) { m.x = 578; m.vx = -Math.max(145, Math.abs(m.vx) * 1.02); m.dir = -1; m.sx = 0.80; m.sy = 1.22; }
        buckets[clamp((m.x / 25) | 0, 0, BUCKETS - 1)]?.push(m);
        if (m.smackTimer > 0) { m.smackTimer -= dt; m.spin += m.spinVel * dt; } else m.spin = lerp(m.spin, clamp(m.vx * 0.055, -18, 18), dt * 12);
        if (m.turboTimer > 0) m.turboTimer -= dt;
        m.sx = lerp(m.sx, 1, dt * 11); m.sy = lerp(m.sy, 1, dt * 11);
      } else if (t >= m.absorbT && t < m.absorbT + 0.28) {
        const u = easeInCubic((t - m.absorbT) / 0.28);
        m.x = lerp(m.x, HERO_X, u * 0.34); m.y = lerp(m.y, HERO_Y + 6, u * 0.34); m.z *= 0.86; m.spin += 720 * dt;
      }
    }
    repelBuckets(buckets);

    const activeDusts: SwarmDust[] = [], activeImpacts: SwarmImpact[] = [];
    for (let i = dusts.length - 1; i >= 0; i--) {
      const d = dusts[i], u = d ? (t - d.t0) / d.dur : 1;
      if (u >= 1) dusts.splice(i, 1); else if (d && u >= 0) activeDusts.push({ x: d.x, y: d.y, u, r: d.r });
    }
    let camX = 0, camY = 0;
    for (let i = impacts.length - 1; i >= 0; i--) {
      const im = impacts[i], u = im ? (t - im.t0) / im.dur : 1;
      if (u >= 1) { impacts.splice(i, 1); continue; }
      if (im && u >= 0) {
        activeImpacts.push({ x: im.x, y: im.y, u, dir: im.dir, waveEnd: im.waveEnd });
        if (u < 0.55) { const d = 1 - u / 0.55; camX += Math.sin(t * 175) * 4.6 * d; camY += Math.cos(t * 150) * 3.6 * d; }
      }
    }
    frames.push({
      hero, hairAngle, backHairAngle, camX, camY, liveCount, rope: rope.map((n): readonly [number, number] => [n.x, n.y]),
      miniBuf: packMiniBuf(minis, t), dusts: activeDusts, impacts: activeImpacts,
    });
  }
  return frames;
}

let cachedFrames: readonly SwarmFrame[] | null = null;
export function getSwarmFrames(): readonly SwarmFrame[] { return (cachedFrames ??= buildSwarmSimulation()); }
