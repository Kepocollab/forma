/* GPU Progressive Right-to-Left Paper-Burn FX (portaled WebGL flame front + ragged clip + ember/ash + slot collapse + 0 leaks). */
import { prefersReduced } from "../cadre/outilKit";

const VERT = `attribute vec2 p;varying vec2 v;void main(){v=p*0.5+0.5;gl_Position=vec4(p,0.,1.);}`;
const FRAG = `precision mediump float;varying vec2 v;uniform float uP;uniform float uBody;uniform float uD;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<3;i++){s+=a*n(p);p*=2.05;a*=.5;}return s;}
void main(){
  float x=v.x,y=v.y;
  float edge=fbm(vec2(y*8.5,uP*3.6))*0.09-0.045;
  float front=(1.0-uP)*1.24-0.12+edge;
  float fadeOut=1.0-smoothstep(0.86,1.0,uP);
  vec3 cChar=mix(vec3(0.14,0.09,0.06),vec3(0.06,0.04,0.03),uD);
  vec3 cHot=vec3(0.93,0.34,0.07);
  vec3 cBright=vec3(1.0,0.84,0.38);
  if(y<=uBody){
    float d=front-x;
    if(d<0.){discard;}
    float band=smoothstep(0.12,0.0,d);
    float ember=smoothstep(0.06,0.0,d);
    float core=smoothstep(0.024,0.0,d);
    float flick=0.82+0.18*sin(uP*40.+y*24.);
    vec3 col=mix(cChar,cHot,ember);
    col=mix(col,cBright,core*flick);
    gl_FragColor=vec4(col,band*0.92*fadeOut);
  }else{
    float hNorm=(y-uBody)/max(0.01,1.0-uBody);
    float dx=abs(x-front);
    float tongue=fbm(vec2(x*14.,hNorm*5.-uP*9.))*0.55+0.45;
    float shape=smoothstep(0.085*(1.0-hNorm*0.7),0.0,dx)*smoothstep(1.0,0.0,hNorm/max(0.2,tongue));
    vec3 col=mix(cHot,cBright,smoothstep(0.55,0.0,hNorm));
    gl_FragColor=vec4(col,shape*0.78*fadeOut);
  }
}`;

interface BurnParticle { x: number; y: number; vx: number; vy: number; r: number; life: number; maxLife: number; ash: boolean; }

const MAX_ACTIVE_WEBGL_BURNS = 2;
let activeWebGlBurns = 0;

function raggedClipRtl(progress: number): string {
  const pts: string[] = ["0% 0%"];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const jitter = Math.sin(t * 21 + progress * 9) * 2.4 + Math.cos(t * 37) * 1.4;
    const x = Math.max(-2, Math.min(100, (1 - progress) * 106 - 3 + jitter));
    pts.push(`${x.toFixed(1)}% ${(t * 100).toFixed(1)}%`);
  }
  pts.push("0% 100%");
  return `polygon(${pts.join(",")})`;
}

/**
 * Plays a progressive right-to-left paper-burn across an element (starting from the action button on the right),
 * collapses its grid slot smoothly (`1fr -> 0fr`), releases WebGL cleanly, and invokes `onComplete`.
 */
export function runPaperBurn(
  targetEl: HTMLElement | null,
  onComplete: () => void,
  durationMs = 560,
): () => void {
  let done = false;
  let raf = 0;
  let timer = 0;
  let collapseTimer = 0;
  let layer: HTMLDivElement | null = null;
  let glCtx: WebGLRenderingContext | null = null;
  let ownsWebGl = false;

  const releaseWebGl = () => {
    if (glCtx) {
      try { glCtx.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* ignore */ }
      glCtx = null;
    }
    if (ownsWebGl) {
      ownsWebGl = false;
      activeWebGlBurns = Math.max(0, activeWebGlBurns - 1);
    }
  };

  const cleanupGpu = () => {
    releaseWebGl();
    if (layer) { layer.remove(); layer = null; }
  };

  const finish = () => {
    if (done) return;
    done = true;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (timer) { window.clearTimeout(timer); timer = 0; }
    if (collapseTimer) { window.clearTimeout(collapseTimer); collapseTimer = 0; }
    cleanupGpu();
    if (targetEl) { targetEl.style.clipPath = ""; targetEl.style.opacity = ""; delete targetEl.dataset.collapsed; }
    onComplete();
  };

  if (!targetEl || typeof window === "undefined" || prefersReduced()) { finish(); return () => undefined; }
  const rect = targetEl.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) { finish(); return () => undefined; }

  const padX = 20, padTop = 36, padBot = 12, dpr = Math.min(window.devicePixelRatio || 1, 2);
  layer = document.createElement("div");
  layer.className = "fm-burn-portal";
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    position: "fixed", left: `${rect.left - padX}px`, top: `${rect.top - padTop}px`,
    width: `${rect.width + padX * 2}px`, height: `${rect.height + padTop + padBot}px`,
    pointerEvents: "none", zIndex: "2147482800", overflow: "visible",
  });

  const glH = rect.height + padTop;
  const glCanvas = document.createElement("canvas");
  if (activeWebGlBurns < MAX_ACTIVE_WEBGL_BURNS) {
    glCanvas.width = Math.max(2, Math.round(rect.width * dpr));
    glCanvas.height = Math.max(2, Math.round(glH * dpr));
    Object.assign(glCanvas.style, { position: "absolute", left: `${padX}px`, top: "0px", width: `${rect.width}px`, height: `${glH}px` });
    layer.appendChild(glCanvas);
    glCtx = glCanvas.getContext("webgl", { alpha: true, premultipliedAlpha: false, antialias: false });
    if (glCtx) {
      ownsWebGl = true;
      activeWebGlBurns += 1;
    } else {
      glCanvas.remove();
    }
  }

  const pCanvas = document.createElement("canvas");
  pCanvas.width = Math.max(2, Math.round((rect.width + padX * 2) * dpr));
  pCanvas.height = Math.max(2, Math.round((rect.height + padTop + padBot) * dpr));
  Object.assign(pCanvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
  layer.appendChild(pCanvas);
  document.body.appendChild(layer);

  let uP: WebGLUniformLocation | null = null;
  let uBody: WebGLUniformLocation | null = null;
  let uD: WebGLUniformLocation | null = null;
  if (glCtx) {
    const gl = glCtx;
    const mk = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
    };
    const vs = mk(gl.VERTEX_SHADER, VERT);
    const fs = mk(gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram();
    if (vs && fs && prog) {
      gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.useProgram(prog);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(prog, "p");
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        uP = gl.getUniformLocation(prog, "uP");
        uBody = gl.getUniformLocation(prog, "uBody");
        uD = gl.getUniformLocation(prog, "uD");
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      } else {
        releaseWebGl();
        glCanvas.remove();
      }
    } else {
      releaseWebGl();
      glCanvas.remove();
    }
  }

  const ctx = pCanvas.getContext("2d");
  const particles: BurnParticle[] = [];
  const dark = document.documentElement.classList.contains("dark") || document.documentElement.dataset.theme === "dark";
  const bodyRatio = rect.height / Math.max(1, glH);
  const start = performance.now();
  let last = start;
  let collapsed = false;

  const tick = (now: number) => {
    if (done) return;
    const dt = Math.min(0.05, Math.max(0.004, (now - last) / 1000));
    last = now;
    const rawT = Math.min(1, (now - start) / durationMs);
    const p = 1 - Math.pow(1 - rawT, 2.2);

    targetEl.style.clipPath = raggedClipRtl(p);
    targetEl.style.opacity = String(Math.max(0, 1 - Math.max(0, p - 0.74) / 0.26));

    if (!collapsed && rawT >= 0.82 && (targetEl.classList.contains("sys-row-slot") || targetEl.classList.contains("dsk-row-slot"))) {
      collapsed = true;
      targetEl.dataset.collapsed = "true";
    }

    if (glCtx && uP && uBody && uD) {
      glCtx.viewport(0, 0, glCanvas.width, glCanvas.height);
      glCtx.clearColor(0, 0, 0, 0);
      glCtx.clear(glCtx.COLOR_BUFFER_BIT);
      glCtx.uniform1f(uP, p);
      glCtx.uniform1f(uBody, bodyRatio);
      glCtx.uniform1f(uD, dark ? 1 : 0);
      glCtx.drawArrays(glCtx.TRIANGLE_STRIP, 0, 4);
    }

    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width + padX * 2, rect.height + padTop + padBot);
      const fx = padX + (1 - p) * rect.width;
      if (!glCtx && rawT < 0.96) {
        const edgeA = Math.max(0, 1 - Math.max(0, p - 0.72) / 0.28);
        const grad = ctx.createLinearGradient(fx - 14, 0, fx + 4, 0);
        grad.addColorStop(0, "rgba(38,24,18,0)");
        grad.addColorStop(0.6, `rgba(235,98,26,${(edgeA * 0.72).toFixed(2)})`);
        grad.addColorStop(1, `rgba(255,212,96,${(edgeA * 0.85).toFixed(2)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(fx - 14, padTop, 18, rect.height);
      }
      if (rawT < 0.88 && particles.length < 32) {
        for (let k = 0; k < 2; k++) {
          const ash = Math.random() < 0.42;
          particles.push({
            x: fx + (Math.random() - 0.5) * 8,
            y: padTop + Math.random() * rect.height,
            vx: 6 + Math.random() * 26,
            vy: -20 - Math.random() * 48,
            r: ash ? 1.4 + Math.random() * 1.8 : 1.1 + Math.random() * 1.6,
            life: 0,
            maxLife: 0.34 + Math.random() * 0.38,
            ash,
          });
        }
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i]!;
        pt.life += dt;
        if (pt.life >= pt.maxLife) { particles.splice(i, 1); continue; }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += (pt.ash ? 18 : -12) * dt;
        const a = Math.max(0, 1 - pt.life / pt.maxLife);
        ctx.fillStyle = pt.ash
          ? (dark ? `rgba(180,170,158,${(a * 0.45).toFixed(2)})` : `rgba(55,48,42,${(a * 0.42).toFixed(2)})`)
          : `rgba(244,122,38,${(a * 0.92).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (rawT < 1) {
      raf = requestAnimationFrame(tick);
    } else if (collapsed) {
      cleanupGpu();
      collapseTimer = window.setTimeout(finish, 140);
    } else {
      finish();
    }
  };

  raf = requestAnimationFrame(tick);
  timer = window.setTimeout(finish, durationMs + 280);
  return () => {
    done = true;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (timer) { window.clearTimeout(timer); timer = 0; }
    if (collapseTimer) { window.clearTimeout(collapseTimer); collapseTimer = 0; }
    cleanupGpu();
    targetEl.style.clipPath = "";
    targetEl.style.opacity = "";
    delete targetEl.dataset.collapsed;
  };
}
