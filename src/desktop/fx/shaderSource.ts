/**
 * The live wallpaper: three glossy satin ribbons over a pooled light, lit by
 * a key light that follows the pointer. GLSL ES 1.0 so it runs wherever
 * WebGL 1 does. The burn itself is drawn by the fire overlay (fireSource).
 */
import { NOISE_GLSL } from "./burnField";

export const VERTEX_SRC = `attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

export const FRAGMENT_SRC = `precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uLight;
uniform vec3 uBg;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
uniform float uAmbient;
uniform float uGloss;
uniform float uLift;
${NOISE_GLSL}

vec3 ribbon(vec3 col, vec2 p, float k, float off, vec3 ca, vec3 cb, vec3 key, float px) {
  float t = uTime;
  float ph = p.x * 0.85 + k * 2.3 + t * 0.09;
  float ph2 = p.x * 1.9 - k * 1.4 - t * 0.065;
  float y0 = off + 0.26 * sin(ph) + 0.1 * sin(ph2);
  float dy = 0.221 * cos(ph) + 0.19 * cos(ph2);
  float wdt = 0.15 + 0.065 * sin(p.x * 1.25 + k * 3.1 + t * 0.05);
  vec2 tg = normalize(vec2(1.0, dy));
  float s = (p.y - y0) * tg.x / wdt;
  float drop = smoothstep(2.2, 0.8, abs((p.y + 0.07 - y0) * tg.x / wdt));
  col *= 1.0 - drop * mix(0.6, 0.22, uLift);
  col += cb * exp(-max(abs(s) - 1.0, 0.0) * 2.4) * mix(0.16, 0.08, uLift);
  float inside = 1.0 - smoothstep(1.0 - 1.6 * px / wdt, 1.0, abs(s));
  if (inside <= 0.0) return col;
  float tw = sin(p.x * 1.05 + k * 1.7 + t * 0.08) * 1.3;
  float ang = asin(clamp(s, -1.0, 1.0)) * 0.85 + tw;
  vec2 bn = vec2(-tg.y, tg.x);
  vec3 n = normalize(vec3(bn * sin(ang), cos(ang)));
  vec3 hv = normalize(key + vec3(0.0, 0.0, 1.0));
  float ndh = max(dot(n, hv), 0.0);
  float dif = clamp(dot(n, key) * 0.55 + 0.45, 0.0, 1.0);
  float fres = pow(1.0 - abs(n.z), 3.0);
  vec3 base = mix(ca, cb, 0.5 + 0.5 * sin(p.x * 0.7 + k * 2.0 + t * 0.06) + s * 0.12);
  vec3 rc = base * (uAmbient + (1.0 - uAmbient) * dif);
  rc += mix(base, vec3(1.0), 0.5) * pow(ndh, 10.0) * 0.3;
  rc += mix(cb, vec3(1.0), 0.65) * pow(ndh, 90.0) * uGloss;
  rc += cb * fres * 0.55;
  rc *= mix(0.5, 1.0, smoothstep(-0.3, 0.5, cos(tw)));
  return mix(col, rc, inside);
}

vec3 wallpaper(vec2 uv, vec2 asp) {
  float t = uTime;
  vec2 c = (uv - 0.5) * asp * 2.0;
  vec2 p = mat2(0.94, 0.34, -0.34, 0.94) * c;
  float px = 2.0 / uRes.y;
  vec2 lp = uLight - 0.5;
  vec3 key = normalize(vec3(-0.45 + lp.x * 1.3, 0.55 + lp.y * 1.0, 0.7));
  float haze = fbm3(c * 0.7 + vec2(t * 0.02, -t * 0.015));
  float pool = smoothstep(1.9, 0.0, length(c - vec2(0.45, 0.25)));
  vec3 col = mix(uBg, mix(uBg, uC1, 0.35), pool * (0.55 + 0.45 * haze));
  col = ribbon(col, p, 0.0, 0.62, mix(uC0, uC1, 0.45), uC1, key, px);
  col = ribbon(col, p, 1.0, 0.02, uC1, uC2, key, px);
  col = ribbon(col, p, 2.0, -0.6, uC2, uC3, key, px);
  float vig = smoothstep(1.7, 0.4, length((uv - vec2(0.52, 0.5)) * vec2(1.0, 1.2)));
  col = mix(uBg, col, mix(0.6, 1.0, vig));
  return col;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  float grain = (hash(gl_FragCoord.xy + fract(uTime * 7.0) * 97.0) - 0.5) * 0.024;
  gl_FragColor = vec4(wallpaper(uv, asp) + grain, 1.0);
}`;

export const WALLPAPER_KEY = "wallpaper";
export const WALLPAPER_SPEC = { vertex: VERTEX_SRC, fragment: FRAGMENT_SRC, opaque: true } as const;
