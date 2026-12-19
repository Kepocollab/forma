/**
 * The wall of chat, drawn by one cheap fragment shader: the typeset text as a
 * texture, its words popping in at random. On the snap, space pinches toward the
 * fingers and trembles (time hangs); then the shockwave goes out. It has no colour
 * of its own: it is seen only through what it does to the text, which it bends,
 * smears and dissolves, leaving the real home behind.
 * Every effect is local: far from the front the cost is one texture read.
 */
export const WALL_VERTEX = `
attribute vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export const WALL_FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uTex;
uniform sampler2D uWhen;
uniform vec2 uRes;
uniform float uScale;
uniform vec2 uTexSize;
uniform float uScroll;
uniform vec2 uOrigin;
uniform float uFront;
uniform float uBend;
uniform float uTime;
uniform float uAppear;
uniform vec3 uBg;
uniform vec3 uInk;

// Ink at q, gated by each word's uniform appearance time from the separate NEAREST map.
float ink(vec2 q){
  vec2 t = vec2(q.x, q.y + uScroll) / uTexSize;
  if (t.x < 0.0 || t.x > 1.0 || t.y < 0.0 || t.y > 1.0) return 0.0;
  float a = texture2D(uTex, t).a;
  if (a <= 0.001) return 0.0;
  float at = texture2D(uWhen, t).r * 0.9;
  return a * smoothstep(at, at + 0.1, uAppear);
}
float grain(vec2 p){ return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }

void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uScale;
  float h = uRes.y / uScale;
  vec2 v = p - uOrigin;
  float d = length(v);
  vec2 dir = v / max(d, 0.001);
  float edge = smoothstep(0.0, 48.0, p.y) * smoothstep(0.0, 64.0, h - p.y);

  // Time hangs: space is pulled toward the snap and shivers; the fingers ripple.
  vec2 q = p;
  float pull = uBend * exp(-d / 560.0) * smoothstep(0.0, 70.0, d);
  q += dir * (24.0 * pull + 2.2 * uBend * sin(d * 0.085 - uTime * 16.0) * exp(-d / 900.0));
  if (uFront < 0.0) q += dir * uBend * 7.0 * exp(-pow((d - 18.0) / 9.0, 2.0)) * sin(uTime * 38.0);

  float s = uFront < 0.0 ? 1e4 : d - uFront;
  if (s < -60.0) { gl_FragColor = vec4(0.0); return; }
  float a = 1.0;
  float cov;
  if (s < 170.0) {
    // A pressure ring: text ahead is squeezed outward, text on the crest stretched back,
    // with echoes of where it just was. Only the text shows it.
    float x = (s - 4.0) / 36.0;
    q -= dir * 62.0 * x * exp(-x * x);
    float trail = smoothstep(170.0, 0.0, s) * 7.0;
    cov = 0.0;
    for (int i = 0; i < 4; i++) {
      float k = float(i);
      cov += ink(q - dir * trail * k) * (0.4 - 0.08 * k);
    }
    cov /= 1.12;
    a = smoothstep(-30.0, 8.0, s + (grain(p / 2.0) - 0.5) * 26.0);
  } else {
    cov = ink(q);
  }
  float alpha = a;
  vec3 col = mix(uBg, uInk, cov * edge);
  gl_FragColor = vec4(col * alpha, alpha);
}
`;
