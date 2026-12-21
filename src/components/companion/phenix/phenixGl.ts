import { NOISE_SIZE, ORIGIN, W_EDGE, noiseTexture } from "./phenixField";

const VERT = `attribute vec2 p; varying vec2 vUv;
void main(){ vUv = vec2(p.x * .5 + .5, .5 - p.y * .5); gl_Position = vec4(p, 0., 1.); }`;

/** Paper burn: scorch ahead of the front, incandescent band, charred crumble, flames licking upward, heat haze. */
const FRAG = `precision highp float;
varying vec2 vUv;
uniform sampler2D uTex, uNoise;
uniform float uProg, uTime, uW, uDark, uHaze, uFlame;
uniform vec2 uOrigin;
float N(vec2 p){ return texture2D(uNoise, p).r; }
float field(vec2 uv){ return length(uv - uOrigin) * 1.55 + (N(uv) - .5) * .5 + (N(uv * 3.) - .5) * .12; }
vec3 ramp(float t){
  vec3 c = mix(vec3(.16,.02,.01), vec3(.78,.16,.03), smoothstep(0., .35, t));
  c = mix(c, vec3(1., .5, .1), smoothstep(.3, .68, t));
  return mix(c, vec3(1., .95, .74), smoothstep(.7, 1., t));
}
float heat(float d){ return d > 0. ? 1. - smoothstep(0., uW * .6, d) : smoothstep(-.01, 0., d); }
void main(){
  vec2 uv = vUv;
  float hz = (N(uv * 2. + vec2(0., uTime * .35)) - .5) * uHaze;
  vec2 suv = uv + vec2(hz * .014, hz * .007);
  vec4 tx = texture2D(uTex, suv);
  float d = uProg - field(suv);
  float crumb = uW * (.42 + .55 * N(suv * 9.));
  float alive = 1. - smoothstep(crumb - .005, crumb + .005, d);
  vec3 charC = mix(vec3(.11,.085,.065), vec3(.05,.04,.035), uDark);
  vec3 scorchC = mix(vec3(.58,.38,.19), vec3(.16,.09,.05), uDark);
  vec3 col = tx.rgb;
  col = mix(col, mix(scorchC, charC, smoothstep(-.045, 0., d)), smoothstep(-.16, -.004, d) * .92);
  if (d > 0.) col = charC;
  float flick = .72 + .56 * N(suv * 4. + vec2(uTime * .13, -uTime * .6));
  float t = heat(d);
  float glint = d > 0. ? smoothstep(.8, .95, N(suv * 15. + vec2(0., uTime * .05))) * (1. - smoothstep(0., crumb, d)) : 0.;
  col += ramp(clamp(t * flick, 0., 1.)) * t * 1.7 + vec3(1., .46, .09) * glint * 1.3;
  float a = tx.a * alive;
  vec3 outC = col * a;
  float fl = 0.;
  for (int i = 1; i <= 8; i++) {
    float k = float(i) / 8.;
    vec2 q = uv + vec2((N(uv * vec2(5., 2.) + vec2(0., uTime * .9)) - .5) * .035 * k, .085 * k);
    float qd = uProg - field(q);
    fl += (qd > 0. ? 1. - smoothstep(0., uW * .5, qd) : 0.) * texture2D(uTex, q).a * (1. - k);
  }
  fl /= 2.6;
  float tongue = N(vec2(uv.x * 7., uv.y * 3. + uTime * 1.5)) * .7 + N(vec2(uv.x * 13., uv.y * 5. + uTime * 2.3)) * .5;
  float flame = smoothstep(.3, .95, fl * (.45 + tongue)) * uFlame;
  float fa = flame * .88;
  outC = outC * (1. - fa) + ramp(clamp(flame * 1.15 + .1, 0., 1.)) * fa;
  gl_FragColor = vec4(outC, a + fa * (1. - a));
}`;

export interface BurnFrame { prog: number; time: number; flame: number; haze: number; dark: boolean; }
export interface BurnGl {
  upload(source: HTMLCanvasElement): void;
  render(frame: BurnFrame): void;
  clear(): void;
  dispose(): void;
}

const UNIFORMS = ["uTex", "uNoise", "uProg", "uTime", "uW", "uDark", "uHaze", "uFlame", "uOrigin"] as const;
type UniformName = typeof UNIFORMS[number];

/** WebGL1 burn renderer, or null when WebGL is unavailable (the egg then falls back to a fade). */
export function createBurnGl(canvas: HTMLCanvasElement, size: number): BurnGl | null {
  canvas.width = canvas.height = size;
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return null;
  const shader = (type: number, src: string): WebGLShader | null => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src); gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const vs = shader(gl.VERTEX_SHADER, VERT), fs = shader(gl.FRAGMENT_SHADER, FRAG), program = gl.createProgram();
  if (!vs || !fs || !program) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    return null;
  }
  gl.attachShader(program, vs); gl.attachShader(program, fs); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program); gl.deleteShader(vs); gl.deleteShader(fs);
    return null;
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const texture = (unit: number, wrap: number): WebGLTexture | null => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  };
  const avatar = texture(0, gl.CLAMP_TO_EDGE);
  const noise = texture(1, gl.REPEAT);
  const bytes = Uint8Array.from(noiseTexture(), (v) => Math.round(v * 255));
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, NOISE_SIZE, NOISE_SIZE, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, bytes);
  const u = {} as Record<UniformName, WebGLUniformLocation | null>;
  for (const name of UNIFORMS) u[name] = gl.getUniformLocation(program, name);
  gl.uniform1i(u.uTex, 0); gl.uniform1i(u.uNoise, 1); gl.uniform1f(u.uW, W_EDGE); gl.uniform2f(u.uOrigin, ORIGIN[0], ORIGIN[1]);
  gl.viewport(0, 0, size, size);
  const clear = (): void => { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); };
  return {
    upload(source) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, avatar);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    },
    render({ prog, time, flame, haze, dark }) {
      gl.uniform1f(u.uProg, prog); gl.uniform1f(u.uTime, time); gl.uniform1f(u.uDark, dark ? 1 : 0);
      gl.uniform1f(u.uFlame, flame); gl.uniform1f(u.uHaze, haze);
      clear(); gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    clear,
    dispose() {
      gl.deleteTexture(avatar); gl.deleteTexture(noise); gl.deleteBuffer(buffer);
      gl.deleteProgram(program); gl.deleteShader(vs); gl.deleteShader(fs);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
