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
  return vec3(1.0, 0.24, 0.035) * smoothstep(0.0, 0.32, x)
       + vec3(0.0, 0.46, 0.1) * smoothstep(0.22, 0.68, x)
       + vec3(0.0, 0.26, 0.52) * smoothstep(0.6, 1.05, x);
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
  float spark = uIgnite * (exp(-dot(ig, ig) / 90.0) * 2.4 + exp(-length(ig) / 26.0) * 0.6);
  vec4 sparkLight = vec4(vec3(1.0, 0.62, 0.3) * spark, min(1.0, spark * 0.5 * uLift));
  float paperOn = step(0.5, uPaper);
  float shotOn = paperOn * step(0.5, uCover);
  if (df > 0.3 || df < -0.22) {
    // Native GPU cover: paint the unburnt sheet opaquely, keep the hole transparent.
    if (shotOn > 0.5) {
      vec4 sheet = sheetAt(css);
      float shotOut = step(0.0, df) * sheet.a;
      gl_FragColor = over(sparkLight * uFade, vec4(sheet.rgb * shotOut, shotOut));
      return;
    }
    float coverOut = paperOn * step(0.0, df);
    gl_FragColor = over(sparkLight * uFade, vec4(uPaperCol * coverOut, coverOut));
    return;
  }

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

  // The burning edge: a band of glowing embers, white-hot where it meets the hole.
  float e = clamp(Dv / emberW, 0.0, 1.0);
  float glowing = (1.0 - smoothstep(0.55, 1.0, e)) * smoothstep(-1.2, 0.4, Dv);
  float temp = pow(1.0 - e, 1.6) * (0.45 + 0.55 * heat) * (0.7 + 0.45 * fibre) * flick;
  col.rgb += blackbody(temp * 1.15) * glowing * (0.35 + 1.5 * temp);
  float vein = 1.0 - abs(noise(s * 70.0 + vec2(uSeed, t * 0.25)) * 2.0 - 1.0);
  float inChar = smoothstep(emberW * 0.6, emberW, Dv) * (1.0 - smoothstep(charW * 0.7, charW, Dv));
  col.rgb += vec3(1.0, 0.3, 0.05) * pow(vein, 10.0) * inChar * (0.4 + heat) * flick;
  float near = exp(-abs(Dv) / 14.0) * (0.3 + 0.7 * heat);
  float wide = exp(-abs(Dv) / 75.0);
  col.rgb += vec3(1.0, 0.4, 0.09) * (near * mix(0.5, 0.25, uLift) + wide * mix(0.13, 0.05, uLift));

  // Flames: tongues rising off the edge, tallest where the edge burns hottest.
  if (abs(df) < 0.12) {
    float h = abs(Dv) * 2.6;
    for (int k = 1; k <= 3; k++) {
      float fk = float(k) * 24.0;
      float dk = (field((fc - vec2(0.0, fk * uScale)) / uRes) - uBurn) / g + 4.0 + detail;
      h = min(h, fk + abs(dk) * 1.4);
    }
    float tall = 40.0 + 62.0 * noise(vec2(css.x * 0.011 + uSeed, t * 0.45)) * (0.45 + 0.55 * heat);
    vec2 fp = vec2(css.x * 0.032, css.y * 0.019 - t * 2.7) + uSeed;
    float tongues = fbm3(fp) * 1.3 + 0.35 * noise(fp * 3.1 - vec2(0.0, t * 2.2));
    float body = tongues - h / tall;
    float flame = smoothstep(0.0, 0.42, body) * (1.0 - smoothstep(0.75, 1.25, h / tall));
    float ft = clamp(body * 1.2 + 0.08, 0.0, 1.0) * (0.68 + 0.32 * heat);
    float smoke = smoothstep(0.35, 1.0, h / tall) * (1.0 - smoothstep(1.4, 2.4, h / tall))
                * smoothstep(0.45, 0.8, fbm3(css * vec2(0.016, 0.011) + vec2(-uSeed, -t * 0.8)));
    col = over(vec4(vec3(0.09, 0.08, 0.075), 1.0) * smoke * mix(0.16, 0.3, uLift), col);
    col = over(vec4(blackbody(ft) * flame * 1.15, flame * mix(0.18 + 0.3 * ft, 0.5 + 0.35 * ft, uLift)), col);
  }

  float sp = (sparks(css, t, 0.0) + sparks(css, t, 1.0) * 0.8) * exp(-abs(Dv + 22.0) / 40.0);
  col += vec4(vec3(1.0, 0.66, 0.28) * sp * 1.8, sp * 0.45 * uLift);
  col += sparkLight;
  col.a = min(col.a, 1.0);
  if (shotOn > 0.5) {
    float shotCover = paperOn * edgeIn * sheet.a;
    vec4 shotBase = vec4(sheet.rgb * shotCover, shotCover);
    gl_FragColor = over(col, shotBase);
    return;
  }
  float paperCover = paperOn * edgeIn;
  vec4 paperBase = vec4(uPaperCol * paperCover, paperCover);
  vec4 fire = col * mix(uFade, 1.0, paperOn);
  gl_FragColor = over(fire, paperBase);
}`;
