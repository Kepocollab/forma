/**
 * Four original dark watchmaker/architect GLSL ES 1.0 fragment bodies
 * (NOT color inversions of light mode): Lampe d'Etabli, Echappement,
 * Cendre & Foyer, Plan Bleu Nocturne. Strict WebGL 1: zero pow() calls.
 */
import type { WallLookId } from "./palettes";

export const DARK_SHADERS: Record<WallLookId, string> = {
  velin: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y - 0.5);
  vec2 fP = vec2((uFocus.x - 0.5) * asp, uFocus.y - 0.5);
  float t = uTime;

  vec3 bench = vec3(0.059, 0.051, 0.043);
  vec3 walnut = vec3(0.094, 0.078, 0.063);
  vec3 brass = mix(vec3(0.914, 0.659, 0.298), uInk, 0.28);

  // Fine horizontal bench slate/walnut grain
  float g1 = (fbm3(vec2(uv.x * 2.6 * asp, uv.y * 14.0) + vec2(t * 0.004, 0.0)) - 0.5) * 0.032;
  float g2 = (noise(vec2(uv.x * 8.0 * asp, uv.y * 42.0)) - 0.5) * 0.012;
  vec3 col = mix(bench, walnut, clamp(0.45 - uv.y * 0.35 + g1 + g2, 0.0, 1.0));

  // Asymmetric brass desk lamp cone pouring from top-right toward focus
  vec2 origin = vec2(0.36 * asp, 0.62);
  vec2 aim = mix(vec2(0.14 * asp, -0.06), fP, 0.36 + 0.24 * uWThink);
  vec2 axis = normalize(aim - origin);
  vec2 rel = p - origin;
  float along = max(dot(rel, axis), 0.0);
  float across = dot(rel, vec2(-axis.y, axis.x));
  float coneW = mix(0.24, 0.19, uWThink) + along * mix(0.56, 0.44, uWThink);
  float ratio = across / max(coneW, 0.05);
  float cone = exp(-ratio * ratio * 1.65) * smoothstep(0.0, 0.16, along) * exp(-along * 0.92);

  // Subtle brass pool landing on the lower-right bench
  vec2 land = aim;
  float pool = exp(-dot(p - land, p - land) * mix(2.2, 3.0, uWThink));
  float doneWave = exp(-((p.x - (-0.6 * asp + uDoneProg * 1.4 * asp)) * 2.6) * ((p.x - (-0.6 * asp + uDoneProg * 1.4 * asp)) * 2.6)) * uDone;

  col = mix(col, walnut + brass * 0.13, clamp(cone * (0.58 + 0.16 * uWWork) * (1.0 - 0.28 * uWLinked), 0.0, 0.85));
  col += brass * (pool * (0.072 + 0.032 * uWWork) + doneWave * 0.065) * (1.0 - 0.26 * uWLinked);
  col = mix(col, vec3(0.082, 0.125, 0.161), uWThink * (1.0 - cone * 0.6) * 0.32);

  // Keep top-left quiet behind desktop icons
  float vig = smoothstep(0.32, 1.18, length(p * vec2(0.86, 1.08)));
  col = mix(col, vec3(0.032, 0.029, 0.025), vig * (0.28 + 0.16 * uWLinked));

  float grain = (hash(gl_FragCoord.xy + fract(t * 0.29) * 43.0) - 0.5) * 0.015;
  gl_FragColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`,

  cadran: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y - 0.5);
  vec2 fP = vec2((uFocus.x - 0.5) * asp, uFocus.y - 0.5);
  float t = uTime;

  vec3 plate = vec3(0.051, 0.051, 0.047);
  vec3 rhodium = vec3(0.086, 0.082, 0.075);
  vec3 ruby = mix(vec3(0.886, 0.510, 0.369), uInk, 0.32);

  // Subtle vertical Cotes de Geneve watch-plate ribbing
  float stripe = sin(p.x * 28.0) * 0.5 + 0.5;
  float ribbon = smoothstep(0.08, 0.92, stripe) * 0.018;
  float sheen = (noise(vec2(p.x * 46.0, p.y * 8.0 + t * 0.03)) - 0.5) * 0.012;

  vec2 ctr = mix(vec2(0.16 * asp, 0.0), fP, 0.20 + 0.22 * uWThink);
  float r = length(p - ctr);
  float glow = exp(-r * r * mix(2.2, 3.2, uWThink));
  float bridge = exp(-((p.x - 0.24 * asp) * (p.x - 0.24 * asp)) * 3.8) * smoothstep(-0.45, 0.38, p.y);

  vec3 col = mix(plate, rhodium, clamp(glow * 0.92 + bridge * 0.28 + sheen, 0.0, 1.0));
  col += vec3(0.96, 0.94, 0.90) * ribbon * (0.45 + 0.55 * glow) * (1.0 - 0.30 * uWLinked);
  col = mix(col, mix(rhodium, vec3(0.118, 0.220, 0.278), 0.35), uWThink * (1.0 - glow) * 0.28);

  float doneWave = exp(-((r - mix(0.10, 0.52, uDoneProg)) * 12.0) * ((r - mix(0.10, 0.52, uDoneProg)) * 12.0)) * uDone;
  col += ruby * (exp(-r * r * 5.2) * (0.045 + 0.075 * uWWork) + doneWave * 0.085);

  float vig = smoothstep(0.32, 1.15, length(p * vec2(0.88, 1.12)));
  col = mix(col, vec3(0.028, 0.027, 0.025), vig * (0.28 + 0.16 * uWLinked));

  float grain = (hash(gl_FragCoord.xy + fract(t * 0.27) * 47.0) - 0.5) * 0.015;
  gl_FragColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`,

  braise: `
float strataY(float x, float idx, float t) {
  if (idx < 0.5) return 0.26 + 0.028 * sin(x * 1.15 + 0.3 + t * 0.04) + 0.014 * sin(x * 2.4 - 0.8);
  if (idx < 1.5) return 0.10 + 0.032 * sin(x * 1.05 + 1.7 - t * 0.035) + 0.016 * sin(x * 2.2 + 0.6);
  if (idx < 2.5) return -0.07 + 0.030 * sin(x * 1.25 + 3.1 + t * 0.03) + 0.015 * sin(x * 2.6 - 0.4);
  if (idx < 3.5) return -0.23 + 0.026 * sin(x * 1.18 + 4.4 - t * 0.028) + 0.014 * sin(x * 2.3 + 1.2);
  return -0.37 + 0.022 * sin(x * 1.32 + 5.7 + t * 0.025) + 0.012 * sin(x * 2.7 - 0.9);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y - 0.5);
  vec2 fP = vec2((uFocus.x - 0.5) * asp, uFocus.y - 0.5);
  float t = uTime;

  vec3 ash = vec3(0.082, 0.078, 0.075);
  vec3 basalt = vec3(0.055, 0.051, 0.047);
  vec3 deepRock = vec3(0.035, 0.031, 0.028);
  vec3 ember = mix(vec3(0.680, 0.310, 0.140), uInk, 0.25);

  float tex = (fbm3(p * 2.8 + vec2(t * 0.01, -t * 0.008)) - 0.5) * 0.024;
  float fDist = length(p - fP);
  float focusLift = exp(-fDist * fDist * mix(2.2, 3.0, uWThink));
  vec3 col = mix(ash, basalt, smoothstep(0.55, -0.45, p.y) * 0.65) + tex;

  float breath = 0.85 + 0.15 * sin(t * 0.55);
  float doneBand = exp(-((p.x - (-0.8 * asp + uDoneProg * 1.6 * asp)) * 2.4) * ((p.x - (-0.8 * asp + uDoneProg * 1.6 * asp)) * 2.4)) * uDone;
  float seamGain = (0.34 + 0.26 * uWWork + 0.36 * doneBand) * breath * (1.0 - 0.25 * uWLinked);

  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float d = p.y - strataY(p.x, fi, t);
    float layer = smoothstep(0.004, -0.004, d);
    vec3 rock = mix(basalt, deepRock, fi * 0.22) + tex * (1.0 - fi * 0.12);
    float rim = exp(-abs(d) * 58.0);
    // Matte low-luminance ember seam tucked ONLY beneath lower fissures (3 & 4)
    if (fi > 2.5) {
      float lateral = smoothstep(-0.55 * asp, 0.32 * asp, p.x);
      float glow = exp(-abs(d) * 34.0) * lateral * (fi < 3.5 ? 0.58 : 0.92);
      col += ember * glow * seamGain * 0.42;
      rock += ember * exp(-abs(d + 0.008) * 26.0) * lateral * seamGain * 0.18;
    } else {
      col += vec3(0.45, 0.42, 0.39) * rim * 0.032 * (1.0 - 0.25 * uWLinked);
    }
    col = mix(col, rock, layer);
  }

  col = mix(col, vec3(0.082, 0.118, 0.145), uWThink * (1.0 - focusLift * 0.5) * 0.28);
  col += ember * focusLift * 0.025 * (1.0 + uWWork);

  float vig = smoothstep(0.32, 1.15, length(p * vec2(0.86, 1.08)));
  col = mix(col, vec3(0.028, 0.026, 0.024), vig * (0.24 + 0.16 * uWLinked));

  float grain = (hash(gl_FragCoord.xy + fract(t * 0.25) * 59.0) - 0.5) * 0.016;
  gl_FragColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`,

  table: `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y - 0.5);
  vec2 fP = vec2((uFocus.x - 0.5) * asp, uFocus.y - 0.5);
  float t = uTime;

  vec3 night = vec3(0.043, 0.059, 0.075);
  vec3 cyan = vec3(0.075, 0.110, 0.141);
  vec3 ink = mix(vec3(0.424, 0.706, 0.851), uInk, 0.36);

  float n1 = fbm3(p * 1.05 + vec2(t * 0.018, -t * 0.014));
  float rightPool = exp(-length((uv - vec2(0.72, 0.48)) * vec2(1.0, 1.18)) * 1.65);
  vec3 col = mix(night, cyan, clamp(rightPool * (0.58 + 0.32 * n1) + 0.12 * n1, 0.0, 1.0));

  float df = length(p - fP);
  float lens = exp(-df * df * mix(2.4, 3.6, uWThink));
  col = mix(col, mix(cyan, ink, 0.22), lens * (0.14 + 0.26 * uWThink + 0.20 * uWWork));

  // Diagonal cyanotype exposure sweep on Done
  float diag = (uv.x * 0.70 + (1.0 - uv.y) * 0.30) - (uDoneProg * 1.48 - 0.24);
  col += ink * exp(-diag * diag * 34.0) * uDone * 0.11;

  // Keep top-left calm for white icons
  float vig = smoothstep(0.32, 1.16, length(p * vec2(0.88, 1.10)));
  col = mix(col, vec3(0.029, 0.039, 0.051), vig * (0.28 + 0.16 * uWLinked));

  float grain = (hash(gl_FragCoord.xy + fract(t * 0.31) * 67.0) - 0.5) * 0.015;
  gl_FragColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`,
};
