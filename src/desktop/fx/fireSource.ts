/**
 * The fire overlay: drawn above both screens while one burns into the other.
 * Paper still standing browns, then chars into an opaque crust lined with
 * an incandescent edge; flames and smoke rise off the edge, sparks drift up.
 * The burnt hole itself stays transparent: the real page shows through it
 * (the CPU clips that page to the same field, see burnClip).
 * Native reveals may sample a live app snapshot (uCover=1 + uCoverTex) inside
 * its CSS-pixel rect; outside the rect the sheet is transparent.
 * Distances are in CSS pixels: D > 0 is paper still standing.
 */
import { FIELD_GLSL, NOISE_GLSL } from "./burnField";

export const FIRE_FRAGMENT = `#ifdef GL_OES_standard_derivatives
#extension GL_OES_standard_derivatives : enable
#endif
precision highp float;
uniform vec2 uRes;
uniform float uScale;
uniform float uTime;
uniform float uBurn;
uniform float uIgnite;
uniform float uLift;
uniform float uFade;
uniform float uPaper;
uniform vec3 uPaperCol;
uniform sampler2D uCoverTex;
uniform float uCover;
uniform vec2 uCoverPos;
uniform vec2 uCoverSize;
uniform vec2 uIg0;
uniform vec2 uIg1;
uniform vec2 uIg2;
uniform vec2 uIgDelay;
uniform float uSeed;
${NOISE_GLSL}
${FIELD_GLSL}

float slope(float f) {
#ifdef GL_OES_standard_derivatives
  // Floor gradient at saddle points where top & bottom fronts merge so D = df/g never spikes.
  return max(length(vec2(dFdx(f), dFdy(f))), 0.7 / uRes.y);
#else
  return 1.0 / uRes.y;
#endif
}

vec3 blackbody(float x) {
  // Warm ember -> rich orange -> luminous gold (never drifts blue/green or clips neon).
  vec3 c = vec3(0.95, 0.2, 0.025) * smoothstep(0.0, 0.30, x)
         + vec3(0.05, 0.44, 0.05) * smoothstep(0.24, 0.70, x)
         + vec3(0.0, 0.28, 0.34) * smoothstep(0.62, 1.02, x);
  return clamp(c, 0.0, 1.0);
}

vec4 premulClamp(vec4 c) {
  float a = clamp(c.a, 0.0, 1.0);
  return vec4(clamp(c.rgb, 0.0, a), a);
}

vec4 over(vec4 top, vec4 base) { return top + base * (1.0 - top.a); }

// Native cover snapshot: texture sampled in CSS px (y up), alpha only inside its rect.
vec4 sheetAt(vec2 css) {
  vec2 span = max(uCoverSize, vec2(1.0));
  vec2 q = (css - uCoverPos) / span;
  float inside = step(0.0, q.x) * step(q.x, 1.0) * step(0.0, q.y) * step(q.y, 1.0);
  vec3 rgb = texture2D(uCoverTex, clamp(q, 0.0, 1.0)).rgb;
  return vec4(rgb, inside);
}

// Soft exterior mask around the app rect so flames lick past the edge without burning empty air.
float sheetHalo(vec2 css) {
  vec2 d = max(max(uCoverPos - css, css - (uCoverPos + uCoverSize)), vec2(0.0));
  return 1.0 - smoothstep(0.0, 42.0, length(d));
}

float sparks(vec2 p, float t, float layer) {
  float size = mix(26.0, 40.0, layer);
  float rise = mix(170.0, 115.0, layer);
  vec2 cp = vec2(p.x + sin(p.y * 0.021 + t * 1.7 + layer * 4.0) * 9.0, p.y - t * rise) / size;
  vec2 id = floor(cp);
  float r = hash(id + uSeed * 3.1 + layer * 17.0);
  if (r < 0.78) return 0.0;
  vec2 at = vec2(hash(id + 1.7), hash(id + 8.3)) * 0.7 + 0.15;
  vec2 dv = (fract(cp) - at) * vec2(1.0, 0.36) * size;
  float glow = exp(-dot(dv, dv) * 0.6) + 0.18 * exp(-length(dv) * 0.45);
  return glow * (0.55 + 0.45 * sin(t * 23.0 + r * 71.0));
}

void main() {
  vec2 fc = gl_FragCoord.xy;
  vec2 uv = fc / uRes;
  vec2 css = fc / uScale;
  float t = uTime;
  float f = field(uv);
  float g = slope(f) * uScale;
  float df = f - uBurn;
  vec2 ig = (uv - uIg0) * uRes / uScale;
  float spark = uIgnite * (exp(-dot(ig, ig) / 110.0) * 1.45 + exp(-length(ig) / 28.0) * 0.42);
  float sparkA = clamp(spark * mix(0.62, 0.5, uLift), 0.0, 0.92);
  vec4 sparkLight = premulClamp(vec4(vec3(1.0, 0.6, 0.24) * min(spark, 1.0), sparkA));
  float paperOn = step(0.5, uPaper);
  float shotOn = paperOn * step(0.5, uCover);
  if (df > 0.24 || df < -0.18) {
    // Native GPU cover: paint the unburnt sheet opaquely, keep the hole transparent.
    if (shotOn > 0.5) {
      vec4 sheet = sheetAt(css);
      float shotOut = step(0.0, df) * sheet.a;
      gl_FragColor = premulClamp(over(sparkLight * uFade * sheetHalo(css), vec4(sheet.rgb * shotOut, shotOut)));
      return;
    }
    float coverOut = paperOn * step(0.0, df);
    gl_FragColor = premulClamp(over(sparkLight * uFade, vec4(uPaperCol * coverOut, coverOut)));
    return;
  }
  float halo = shotOn > 0.5 ? sheetHalo(css) : 1.0;
  if (halo <= 0.001) { gl_FragColor = vec4(0.0); return; }

  vec2 s = uv * vec2(uRes.x / uRes.y, 1.0);
  float D = df / g;
  float detail = 8.0 * noise(s * 30.0 + uSeed) + 3.0 * noise(s * 95.0 - uSeed);
  float Dv = D + 4.0 + detail;
  float along = noise(s * 7.0 + vec2(t * 0.5, -t * 0.7));
  float heat = smoothstep(0.15, 0.85, along);
  float fibre = noise(css * vec2(0.55, 0.35) + vec2(uSeed, t * 0.6));
  float flick = 0.8 + 0.2 * noise(css * 0.07 + vec2(t * 8.0, -t * 12.0));

  float emberW = 4.0 + 12.0 * heat * (0.6 + 0.4 * fibre);
  float charW = max(emberW + 5.0, 9.0 + detail) + 7.0 * noise(s * 13.0 + uSeed);
  float scW = 24.0 + 46.0 * fbm3(s * 3.1 - uSeed);
  float sc = 1.0 - smoothstep(0.0, scW, Dv - charW);
  sc *= sc;
  float scA = sc * mix(0.4, 0.86, uLift) * smoothstep(-2.0, 0.0, Dv);
  vec4 matte = vec4(mix(vec3(0.62, 0.42, 0.2), vec3(0.28, 0.13, 0.05), sc) * scA, scA);

  float lip = 1.0 + 2.4 * noise(s * 52.0 - uSeed);
  float edgeIn = smoothstep(-lip - 0.8, -lip + 0.4, Dv);
  float crust = (1.0 - smoothstep(charW, charW + 3.5, Dv)) * edgeIn;
  float ashy = 1.0 - smoothstep(-lip, 0.6, Dv);
  vec3 crustC = mix(vec3(0.04, 0.034, 0.03), vec3(0.2, 0.185, 0.17), ashy * 0.75) * (0.75 + 0.5 * fibre);
  matte = over(vec4(crustC, 1.0) * crust, matte);

  // Snapshot cover: opaque char/crust exists only where the app sheet stood; glow/flames stay wide.
  vec4 sheet = vec4(0.0);
  float sheetA = 1.0;
  if (shotOn > 0.5) {
    sheet = sheetAt(css);
    sheetA = sheet.a;
  }
  vec4 col = matte * sheetA;

  // The burning edge: a band of glowing embers, golden-hot where it meets the hole.
  float e = clamp(Dv / emberW, 0.0, 1.0);
  float glowing = (1.0 - smoothstep(0.52, 1.0, e)) * smoothstep(-1.2, 0.4, Dv);
  float temp = clamp(pow(max(1.0 - e, 1e-4), 1.45) * (0.5 + 0.5 * heat) * (0.72 + 0.42 * fibre) * flick, 0.0, 1.05);
  float emberI = glowing * (0.38 + 0.92 * temp);
  vec4 ember = vec4(blackbody(temp) * emberI, clamp(emberI * 0.92, 0.0, 1.0));
  col = over(premulClamp(ember), col);
  float vein = 1.0 - abs(noise(s * 70.0 + vec2(uSeed, t * 0.25)) * 2.0 - 1.0);
  float inChar = smoothstep(emberW * 0.55, emberW, Dv) * (1.0 - smoothstep(charW * 0.68, charW, Dv));
  float veinI = pow(max(vein, 1e-4), 9.0) * inChar * (0.45 + heat) * flick * sheetA;
  col = over(premulClamp(vec4(vec3(1.0, 0.34, 0.05) * veinI, veinI * 0.85)), col);
  float near = exp(-abs(Dv) / 15.0) * (0.35 + 0.65 * heat);
  float wide = exp(-abs(Dv) / 62.0);
  float haloI = (near * mix(0.42, 0.26, uLift) + wide * mix(0.14, 0.06, uLift));
  col = over(premulClamp(vec4(vec3(1.0, 0.38, 0.07) * haloI, haloI * 0.82)), col);

  // Flames: tongues rising off the edge, tallest where the edge burns hottest.
  if (abs(df) < 0.12) {
    float h = abs(Dv) * 2.4;
    for (int k = 1; k <= 3; k++) {
      float fk = float(k) * 24.0;
      float dk = (field((fc - vec2(0.0, fk * uScale)) / uRes) - uBurn) / g + 4.0 + detail;
      h = min(h, fk + abs(dk) * 1.4);
    }
    float tall = 42.0 + 68.0 * noise(vec2(css.x * 0.011 + uSeed, t * 0.45)) * (0.45 + 0.55 * heat);
    vec2 fp = vec2(css.x * 0.032, css.y * 0.019 - t * 2.7) + uSeed;
    float tongues = fbm3(fp) * 1.28 + 0.34 * noise(fp * 3.1 - vec2(0.0, t * 2.2));
    float body = tongues - h / tall;
    float flame = smoothstep(0.0, 0.40, body) * (1.0 - smoothstep(0.76, 1.24, h / tall));
    float ft = clamp(body * 1.05 + 0.08, 0.0, 0.96) * (0.68 + 0.32 * heat);
    float smoke = smoothstep(0.35, 1.0, h / tall) * (1.0 - smoothstep(1.4, 2.4, h / tall))
                * smoothstep(0.45, 0.8, fbm3(css * vec2(0.016, 0.011) + vec2(-uSeed, -t * 0.8)));
    col = over(vec4(vec3(0.09, 0.08, 0.075), 1.0) * smoke * mix(0.18, 0.32, uLift), col);
    float flameA = clamp(flame * mix(0.56 + 0.32 * ft, 0.62 + 0.32 * ft, uLift), 0.0, 0.98);
    col = over(premulClamp(vec4(blackbody(ft) * flameA * 1.02, flameA)), col);
  }

  float sp = (sparks(css, t, 0.0) + sparks(css, t, 1.0) * 0.8) * exp(-abs(Dv + 22.0) / 40.0);
  float spI = clamp(sp * 1.15, 0.0, 1.0);
  col = over(premulClamp(vec4(vec3(1.0, 0.64, 0.24) * spI, spI * 0.92)), col);
  col = over(sparkLight, col);
  if (shotOn > 0.5) col *= halo;
  col = premulClamp(col);
  vec4 fire = col * uFade;
  if (shotOn > 0.5) {
    float shotCover = paperOn * edgeIn * sheet.a;
    vec4 shotBase = vec4(sheet.rgb * shotCover, shotCover);
    gl_FragColor = premulClamp(over(fire, shotBase));
    return;
  }
  float paperCover = paperOn * edgeIn;
  vec4 paperBase = vec4(uPaperCol * paperCover, paperCover);
  gl_FragColor = premulClamp(over(fire, paperBase));
}`;
