/**
 * Minimal WebGL 1 runner: one program, one full-screen triangle, cached
 * uniforms. Programs compile in the background where the driver allows
 * (KHR_parallel_shader_compile), so warming one never blocks a frame.
 */
export type UniformValue = number | readonly number[];

const COMPLETION_STATUS_KHR = 0x91b1;

function shader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, source);
  gl.compileShader(s);
  return s;
}

export class GlQuad {
  private readonly locations = new Map<string, WebGLUniformLocation | null>();

  private constructor(
    private readonly gl: WebGLRenderingContext,
    private readonly program: WebGLProgram,
    private readonly buffer: WebGLBuffer,
  ) {}

  /** Starts compiling; `ready()` says whether `finish()` would return without waiting. */
  static begin(canvas: HTMLCanvasElement, vertex: string, fragment: string, extensions: readonly string[] = [], opaque = false) {
    const gl = canvas.getContext("webgl", {
      alpha: !opaque,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "default",
    });
    if (!gl) return null;
    extensions.forEach((name) => gl.getExtension(name));
    const parallel = gl.getExtension("KHR_parallel_shader_compile") !== null;
    const vs = shader(gl, gl.VERTEX_SHADER, vertex);
    const fs = shader(gl, gl.FRAGMENT_SHADER, fragment);
    const program = gl.createProgram();
    if (!vs || !fs || !program) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      if (program) gl.deleteProgram(program);
      return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    return {
      ready: () => !parallel || gl.isContextLost() || gl.getProgramParameter(program, COMPLETION_STATUS_KHR) === true,
      finish: (): GlQuad | null => {
        if (gl.isContextLost()) return null;
        const ok = gl.getProgramParameter(program, gl.LINK_STATUS) === true;
        if (!ok) {
          console.error("[desktop] shader link failed:", gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(program));
        }
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        if (!ok) { gl.deleteProgram(program); return null; }
        gl.useProgram(program);
        const buffer = gl.createBuffer();
        const pos = gl.getAttribLocation(program, "aPos");
        if (!buffer || pos < 0) {
          if (buffer) gl.deleteBuffer(buffer);
          gl.deleteProgram(program);
          return null;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(pos);
        gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
        gl.clearColor(0, 0, 0, 0);
        return new GlQuad(gl, program, buffer);
      },
    };
  }

  set(name: string, value: UniformValue): void {
    let loc = this.locations.get(name);
    if (loc === undefined) {
      loc = this.gl.getUniformLocation(this.program, name);
      this.locations.set(name, loc);
    }
    if (!loc) return;
    if (typeof value === "number") this.gl.uniform1f(loc, value);
    else if (value.length === 2) this.gl.uniform2f(loc, value[0] ?? 0, value[1] ?? 0);
    else this.gl.uniform3f(loc, value[0] ?? 0, value[1] ?? 0, value[2] ?? 0);
  }

  setInt(name: string, value: number): void {
    let loc = this.locations.get(name);
    if (loc === undefined) {
      loc = this.gl.getUniformLocation(this.program, name);
      this.locations.set(name, loc);
    }
    if (!loc) return;
    this.gl.uniform1i(loc, value);
  }

  draw(width: number, height: number): void {
    this.gl.viewport(0, 0, width, height);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  clear(width: number, height: number): void {
    this.gl.viewport(0, 0, width, height);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  lost(): boolean {
    return this.gl.isContextLost();
  }

  /** Frees GPU buffers, program and context for good. */
  release(): void {
    this.locations.clear();
    if (this.gl.isContextLost()) return;
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteProgram(this.program);
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

export type PendingQuad = NonNullable<ReturnType<typeof GlQuad.begin>>;
