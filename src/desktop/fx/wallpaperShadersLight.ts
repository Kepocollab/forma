/**
 * Four light atelier GLSL ES 1.0 fragment bodies (Warm Vellum #FAF7F2).
 * Strict WebGL 1: zero pow() calls on signed values, fine anti-banding grain.
 */
import type { WallLookId } from "./palettes";

export const LIGHT_SHADERS: Record<WallLookId, string> = {
  velin: `
float foldCurve(float x, float idx, float t) {
  if (idx < 0.5) return 0.24 + 0.055 * sin(x * 1.45 + 0.4 + t * 0.08) + 0.024 * sin(x * 2.8 - 1.1 - t * 0.05);
  if (idx < 1.5) return -0.02 + 0.062 * sin(x * 1.28 + 2.0 - t * 0.07) + 0.022 * sin(x * 2.5 + 0.7 + t * 0.045);
  return -0.28 + 0.050 * sin(x * 1.55 + 3.6 + t * 0.065) + 0.020 * sin(x * 2.9 - 0.3 - t * 0.04);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y - 0.5);
  vec2 fP = vec2((uFocus.x - 0.5) * asp, uFocus.y - 0.5);
  float t = uTime;

  vec3 base = vec3(0.980, 0.969, 0.949);
  vec3 mid = vec3(0.945, 0.922, 0.886);
  vec3 deep = vec3(0.906, 0.878, 0.835);
  vec3 shadowCol = vec3(0.27, 0.21, 0.15);
  vec3 rimCol = vec3(1.0, 0.99, 0.96);

  float laid = sin(uv.y * uRes.y * 0.42) * 0.5 + 0.5;
  float fiber = (fbm3(vec2(uv.x * 5.0 * asp, uv.y * 5.0) + vec2(0.0, t * 0.008)) - 0.5) * 0.025;
  float distF = length(p - fP);
  float focusPool = exp(-distF * distF * mix(1.2, 2.5, uWThink));

  vec3 col = mix(base, mid, 0.38 + 0.32 * (1.0 - uv.y) + fiber);
  col = mix(col, mix(base, vec3(0.118, 0.353, 0.471), 0.055), uWThink * focusPool * 0.85);
  col += (laid - 0.5) * 0.006;

  float waveX = -0.9 + uDoneProg * 1.8 * asp;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float d = p.y - foldCurve(p.x, fi, t);
    float sh = exp(-max(d, 0.0) * 14.0) * smoothstep(-0.008, 0.002, d);
    col = mix(col, shadowCol, sh * 0.068 * (1.0 - 0.30 * uWLinked));
    float sheet = smoothstep(0.003, -0.003, d);
    vec3 sheetTone = mix(mid, deep, fi * 0.34 + 0.08 * sin(p.x * 1.1 + fi));
    sheetTone += (focusPool - 0.25) * 0.028;
    float bevel = exp(-abs(d + 0.004) * 95.0) * sheet;
    sheetTone = mix(sheetTone, rimCol, bevel * 0.34 * (1.0 - 0.25 * uWLinked));
    sheetTone = mix(sheetTone, uInk, bevel * uWWork * 0.16);
    float wd = (p.x - waveX) * 2.4;
    float wave = exp(-wd * wd) * bevel * uDone;
    sheetTone = mix(sheetTone, mix(rimCol, uInk, 0.35), wave * 0.45);
    col = mix(col, sheetTone, sheet);
  }

  float vig = smoothstep(0.38, 1.18, length(p * vec2(0.86, 1.15)));
  col = mix(col, deep * 0.96, vig * (0.08 + 0.08 * uWWork + 0.12 * uWLinked));
  col += vec3(1.0, 0.985, 0.95) * 0.028 * focusPool * (1.0 + 0.25 * uWWork);

  float grain = (hash(gl_FragCoord.xy + fract(t * 0.31) * 37.0) - 0.5) * 0.015;
  gl_FragColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`,

  cadran: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y - 0.5);
  vec2 fP = vec2((uFocus.x - 0.5) * asp, uFocus.y - 0.5);
  vec2 ctr = mix(vec2(0.14 * asp, 0.01), fP, 0.22 + 0.25 * uWThink);
  float t = uTime;

  vec3 bg = vec3(0.969, 0.957, 0.933);
  vec3 pool = vec3(1.000, 0.992, 0.976);
  vec3 mist = vec3(0.902, 0.929, 0.945);

  vec2 dVec = p - ctr;
  float r = length(dVec);
  float ang = atan(dVec.y, dVec.x);

  float brush = (noise(vec2(ang * 24.0 + t * 0.04, r * 14.0)) - 0.5) * 0.014;
  float radial = exp(-r * r * mix(2.1, 3.0, uWThink));
  float cornerMist = smoothstep(0.3, 1.25, length(p - vec2(-0.35 * asp, -0.35)));

  vec3 col = mix(bg, pool, radial * 0.88);
  col = mix(col, mist, cornerMist * 0.45 + uWThink * 0.14 * (1.0 - radial));
  col += brush;

  float warmGlow = exp(-r * r * 3.8);
  col = mix(col, mix(pool, uInk, 0.10), warmGlow * (0.28 * uWWork + 0.35 * uDone * (1.0 - uDoneProg)));

  float vig = smoothstep(0.36, 1.16, length(p * vec2(0.88, 1.1)));
  col = mix(col, vec3(0.89, 0.87, 0.84), vig * (0.09 + 0.14 * uWLinked));

  float grain = (hash(gl_FragCoord.xy + fract(t * 0.29) * 41.0) - 0.5) * 0.016;
  gl_FragColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`,

  braise: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y - 0.5);
  vec2 fP = vec2((uFocus.x - 0.5) * asp, uFocus.y - 0.5);
  float t = uTime;

  vec3 bg = vec3(0.980, 0.961, 0.925);
  vec3 trav = vec3(0.918, 0.878, 0.816);
  vec3 ray = mix(vec3(1.000, 0.984, 0.953), uInk, 0.18);
  vec3 terr = mix(vec3(0.839, 0.631, 0.510), uInk, 0.22);

  vec2 warp = vec2(fbm3(p * 1.15 + vec2(t * 0.025, -t * 0.018)), fbm3(p * 1.25 - vec2(t * 0.02, t * 0.015) + vec2(4.3)));
  float wash = fbm3(p * 1.05 + warp * 0.55);

  float rotX = p.x * 0.78 + p.y * 0.62;
  float drift = 0.045 * sin(t * 0.09);
  float shiftFocus = (fP.x * 0.16 + fP.y * 0.10) * (0.40 + 0.32 * uWThink);
  float d1 = (rotX - 0.34 - drift - shiftFocus) * 3.6;
  float d2 = (rotX + 0.02 + drift * 0.8 - shiftFocus) * 3.0;
  float d3 = (rotX + 0.38 - drift * 0.6 - shiftFocus) * 3.4;
  float shafts = clamp(exp(-d1 * d1) * 0.70 + exp(-d2 * d2) * 0.95 + exp(-d3 * d3) * 0.58, 0.0, 1.0);
  float louverShade = (1.0 - shafts) * smoothstep(0.05, 0.95, 0.5 + 0.5 * wash);
  float shaftMask = smoothstep(-0.18, 0.52, uv.y) * (0.72 + 0.28 * wash);

  vec3 col = mix(bg, trav, clamp(wash * 0.42 + louverShade * 0.55, 0.0, 1.0));
  float hearth = exp(-length((uv - vec2(0.84, 0.16)) * vec2(1.05, 1.25)) * 1.9);
  float doneBreath = sin(clamp(uDoneProg, 0.0, 1.0) * 3.14159);
  float workBoost = 1.0 + 0.42 * uWWork + 0.50 * uDone * doneBreath;
  col = mix(col, terr, clamp(hearth * 0.24 * workBoost, 0.0, 0.60));
  col = mix(col, ray, clamp(shafts * shaftMask * 0.52 * (0.90 + 0.24 * uWWork + 0.34 * uDone * doneBreath), 0.0, 0.72));

  vec3 slate = vec3(0.82, 0.87, 0.90);
  col = mix(col, slate, uWThink * (1.0 - shafts * 0.55) * 0.28);

  float vig = smoothstep(0.32, 1.14, length(p * vec2(0.88, 1.10)));
  col = mix(col, trav * 0.95, vig * (0.08 + 0.14 * uWLinked));

  float grain = (hash(gl_FragCoord.xy + fract(t * 0.27) * 53.0) - 0.5) * 0.017;
  gl_FragColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`,

  table: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y - 0.5);
  vec2 fP = vec2((uFocus.x - 0.5) * asp, uFocus.y - 0.5);
  float t = uTime;

  vec3 bg = vec3(0.980, 0.969, 0.949);
  vec3 cool = vec3(0.894, 0.929, 0.945);
  vec3 warm = vec3(0.961, 0.922, 0.863);

  float n1 = fbm3(p * 0.95 + vec2(t * 0.022, -t * 0.016));
  float cPool = exp(-length(uv - vec2(0.24 + 0.04 * sin(t * 0.11), 0.72 + 0.03 * cos(t * 0.09))) * 1.85);
  float wPool = exp(-length(uv - vec2(0.78 - 0.04 * cos(t * 0.09), 0.28 + 0.03 * sin(t * 0.10))) * 1.85);

  vec3 col = mix(bg, cool, cPool * (0.45 + 0.35 * n1) * 0.68);
  col = mix(col, warm, wPool * (0.42 + 0.35 * n1) * 0.72);

  float df = length(p - fP);
  float lens = exp(-df * df * mix(2.4, 3.6, uWThink));
  col = mix(col, mix(bg, uInk, 0.045), lens * (0.28 + 0.52 * uWThink + 0.38 * uWWork));

  float diag = (uv.x * 0.72 + (1.0 - uv.y) * 0.28) - (uDoneProg * 1.5 - 0.25);
  col = mix(col, mix(bg, uInk, 0.08), exp(-diag * diag * 32.0) * uDone);

  float vig = smoothstep(0.38, 1.15, length(p * vec2(0.9, 1.12)));
  col = mix(col, vec3(0.915, 0.898, 0.868), vig * (0.06 + 0.12 * uWLinked));

  float grain = (hash(gl_FragCoord.xy + fract(t * 0.33) * 61.0) - 0.5) * 0.015;
  gl_FragColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`,
};
