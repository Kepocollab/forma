/**
 * Single shared WebGL 1 context for desktop wallpapers with one full-screen
 * triangle VBO and lazily compiled programs cached per (theme, lookId).
 */
import type { Rgb, SceneKey, WallLookId, WallTheme } from "./palettes";
import { VERTEX_SRC, wallpaperFragment } from "./shaderSource";

export interface WallpaperUniforms {
  res: readonly [number, number];
  time: number;
  focus: readonly [number, number];
  ink: Rgb;
  wThink: number;
  wWork: number;
  wLinked: number;
  done: number;
  doneProg: number;
}

interface CachedProgram {
  program: WebGLProgram;
  aPos: number;
  u: Record<string, WebGLUniformLocation | null>;
}

const UNIFORM_NAMES = ["uRes", "uTime", "uFocus", "uInk", "uWThink", "uWWork", "uWLinked", "uDone", "uDoneProg"] as const;

export class WallpaperGl {
  private readonly gl: WebGLRenderingContext;
  private readonly vbo: WebGLBuffer;
  private readonly programs = new Map<SceneKey, CachedProgram | null>();
  private activeKey: SceneKey | null = null;

  private constructor(
    public readonly canvas: HTMLCanvasElement,
    gl: WebGLRenderingContext,
    vbo: WebGLBuffer,
  ) {
    this.gl = gl;
    this.vbo = vbo;
  }

  static create(): WallpaperGl | null {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "default",
    });
    if (!gl) return null;
    const vbo = gl.createBuffer();
    if (!vbo) return null;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    return new WallpaperGl(canvas, gl, vbo);
  }

  lost(): boolean {
    return this.gl.isContextLost();
  }

  resize(width: number, height: number): void {
    this.canvas.width = Math.max(1, width);
    this.canvas.height = Math.max(1, height);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  private compile(type: number, source: string, label: string): WebGLShader | null {
    const sh = this.gl.createShader(type);
    if (!sh) return null;
    this.gl.shaderSource(sh, source);
    this.gl.compileShader(sh);
    if (this.gl.getShaderParameter(sh, this.gl.COMPILE_STATUS) !== true) {
      console.error(`[desktop-wp] shader compile failed (${label}):`, this.gl.getShaderInfoLog(sh));
      this.gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  private programFor(lookId: WallLookId, theme: WallTheme): CachedProgram | null {
    const key: SceneKey = `${theme}:${lookId}`;
    if (this.programs.has(key)) return this.programs.get(key) ?? null;
    const vs = this.compile(this.gl.VERTEX_SHADER, VERTEX_SRC, `${key}:vs`);
    const fs = this.compile(this.gl.FRAGMENT_SHADER, wallpaperFragment(lookId, theme), `${key}:fs`);
    if (!vs || !fs) {
      if (vs) this.gl.deleteShader(vs);
      if (fs) this.gl.deleteShader(fs);
      this.programs.set(key, null);
      return null;
    }
    const program = this.gl.createProgram();
    if (!program) {
      this.gl.deleteShader(vs);
      this.gl.deleteShader(fs);
      this.programs.set(key, null);
      return null;
    }
    this.gl.attachShader(program, vs);
    this.gl.attachShader(program, fs);
    this.gl.linkProgram(program);
    this.gl.deleteShader(vs);
    this.gl.deleteShader(fs);
    if (this.gl.getProgramParameter(program, this.gl.LINK_STATUS) !== true) {
      console.error(`[desktop-wp] program link failed (${key}):`, this.gl.getProgramInfoLog(program));
      this.gl.deleteProgram(program);
      this.programs.set(key, null);
      return null;
    }
    const u: Record<string, WebGLUniformLocation | null> = {};
    for (const name of UNIFORM_NAMES) {
      u[name] = this.gl.getUniformLocation(program, name);
    }
    const cached: CachedProgram = { program, aPos: this.gl.getAttribLocation(program, "aPos"), u };
    this.programs.set(key, cached);
    return cached;
  }

  draw(lookId: WallLookId, theme: WallTheme, uniforms: WallpaperUniforms): boolean {
    if (this.lost()) return false;
    const entry = this.programFor(lookId, theme);
    if (!entry) return false;
    const key: SceneKey = `${theme}:${lookId}`;
    const gl = this.gl;
    if (this.activeKey !== key) {
      gl.useProgram(entry.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.enableVertexAttribArray(entry.aPos);
      gl.vertexAttribPointer(entry.aPos, 2, gl.FLOAT, false, 0, 0);
      this.activeKey = key;
    }
    gl.viewport(0, 0, uniforms.res[0], uniforms.res[1]);
    if (entry.u.uRes) gl.uniform2f(entry.u.uRes, uniforms.res[0], uniforms.res[1]);
    if (entry.u.uTime) gl.uniform1f(entry.u.uTime, uniforms.time);
    if (entry.u.uFocus) gl.uniform2f(entry.u.uFocus, uniforms.focus[0], uniforms.focus[1]);
    if (entry.u.uInk) gl.uniform3f(entry.u.uInk, uniforms.ink[0], uniforms.ink[1], uniforms.ink[2]);
    if (entry.u.uWThink) gl.uniform1f(entry.u.uWThink, uniforms.wThink);
    if (entry.u.uWWork) gl.uniform1f(entry.u.uWWork, uniforms.wWork);
    if (entry.u.uWLinked) gl.uniform1f(entry.u.uWLinked, uniforms.wLinked);
    if (entry.u.uDone) gl.uniform1f(entry.u.uDone, uniforms.done);
    if (entry.u.uDoneProg) gl.uniform1f(entry.u.uDoneProg, uniforms.doneProg);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  release(): void {
    if (!this.gl.isContextLost()) {
      for (const entry of this.programs.values()) if (entry) this.gl.deleteProgram(entry.program);
      this.gl.deleteBuffer(this.vbo);
      this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
    this.programs.clear();
    this.activeKey = null;
  }
}

let sharedGl: WallpaperGl | null = null;
let inUse = false;

export function takeWallpaperGl(): WallpaperGl | null {
  if (inUse) return null;
  if (sharedGl?.lost()) {
    sharedGl.release();
    sharedGl = null;
  }
  if (!sharedGl) sharedGl = WallpaperGl.create();
  if (!sharedGl) return null;
  inUse = true;
  return sharedGl;
}

export function returnWallpaperGl(instance: WallpaperGl | null): void {
  if (!instance) return;
  instance.canvas.remove();
  if (instance === sharedGl) {
    inUse = false;
    if (instance.lost()) {
      instance.release();
      sharedGl = null;
    } else {
      instance.resize(1, 1);
    }
  } else {
    instance.release();
  }
}
