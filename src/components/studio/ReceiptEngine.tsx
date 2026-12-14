import { useEffect, useLayoutEffect, useRef } from "react";

type Phase = "waiting" | "received" | "repairing";
type Pose = { speed: number; radius: number; amplitude: number; twist: number };
type Paint = {
  face: string;
  contour: string;
  line: string;
  base: string;
  stroke: string;
  signal: string;
  iris: string;
  positive: string;
  warm: string;
  warning: string;
};
type Point = readonly [number, number];

const POSES: Record<Phase, Pose> = {
  waiting: { speed: 0.42, radius: 124, amplitude: 24, twist: 0.16 },
  received: { speed: 0.68, radius: 142, amplitude: 18, twist: 0.36 },
  repairing: { speed: -0.34, radius: 108, amplitude: 13, twist: -0.15 },
};

const TAU = 2 * Math.PI;
const TEETH = Array.from({ length: 48 }, (_, i) => (i * TAU) / 48);

function paint(ctx: CanvasRenderingContext2D, angle: number, pose: Pose, timeSec: number, stage: Phase, pen: Paint) {
  const { radius, amplitude, twist } = pose;
  ctx.clearRect(0, 0, 360, 236);

  const poly = (fill: string, points: Point[], outline?: string, lineWidth = 0.7, strokeAlpha = 1) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (outline) {
      const previous = ctx.globalAlpha;
      ctx.globalAlpha = previous * strokeAlpha;
      ctx.strokeStyle = outline;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
      ctx.globalAlpha = previous;
    }
  };

  const ellipse = (fill: string, y: number, r: number, stroke?: string) => {
    ctx.beginPath();
    ctx.ellipse(180, y, r, r * 0.505, 0, 0, TAU);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  };

  ctx.globalAlpha = 0.05;
  for (let j = 0; j < 8; j++) ellipse(pen.contour, 151, radius * 0.63 + j * 4);
  ctx.globalAlpha = 1;

  const deck = TEETH.map((a, idx) => {
    const blade = a + angle;
    const sine = Math.sin(blade);
    const wave =
      amplitude * Math.cos(a * 2 + angle * 2 + timeSec * 1.65) +
      4.5 * Math.sin(a * 3 - timeSec * 1.25);
    const h = 114 + radius * 0.49 * sine - wave;
    const point = (r: number, side: number, depth = 0): Point => {
      const t = blade + side + twist * (1 - r / radius);
      return [180 + r * Math.cos(t), 114 + r * 0.49 * Math.sin(t) - wave * (r / radius) + depth];
    };
    const rimWave = Math.sin(a * 2 - timeSec * 2.2) * 0.5 + 0.5;
    return { point, h, sine, idx, rimWave };
  }).sort((a, b) => a.h - b.h);

  for (const { point: p, sine, idx, rimWave } of deck) {
    const u = 0.053;
    const end = radius;
    const start = radius * 0.38;
    const a = p(start, -u);
    const b = p(end, -u);
    const c = p(end, u);
    const d = p(start, u);
    const accent =
      stage === "repairing"
        ? idx % 2 === 0 ? pen.warm : pen.warning
        : stage === "received"
          ? rimWave > 0.48 ? pen.positive : pen.signal
          : rimWave > 0.5 ? pen.signal : pen.iris;

    poly(pen.line, [a, b, p(end, -u, 8), p(start, -u, 8)]);
    poly(pen.contour, [d, c, p(end, u, 8), p(start, u, 8)]);
    poly(pen.stroke, [b, c, p(end, u, 8), p(end, -u, 8)]);
    poly(pen.face, [a, b, c, d], pen.contour, 0.7, 0.62);

    // Prismatic / signal rim highlight reactive to phase & wave crest.
    ctx.globalAlpha = 0.38 + rimWave * 0.58;
    poly(accent, [p(end - 7, -u), p(end, -u), p(end, u), p(end - 7, u)]);
    ctx.globalAlpha = 1;

    if (sine > -0.7) {
      poly(pen.contour, [p(start + 6, -u), p(start + 7, -u), p(start + 7, u), p(start + 6, u)]);
    }
  }

  const hub = 43;
  const hubAccent = stage === "repairing" ? pen.warm : stage === "received" ? pen.positive : pen.signal;
  ellipse(pen.line, 110, hub);
  ellipse(pen.contour, 106, hub);
  ellipse(pen.stroke, 99, hub);
  ellipse(pen.base, 99, hub - 1.5);
  ellipse(pen.line, 99, hub - 9, hubAccent);
  ellipse(pen.face, 98, hub - 10);
  ellipse(hubAccent, 98, 7);
  ellipse(pen.base, 99, 5.5);
}

/**
 * Continuous 60fps 48-blade radial turbine reactive to waiting/received/repairing phases.
 * Pauses cleanly when tab is hidden or prefers-reduced-motion is enabled.
 */
export function ReceiptEngine({ stage }: { stage: Phase }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<Phase>(stage);
  const stateRef = useRef<{ angle: number; pose: Pose }>({
    angle: -0.24,
    pose: { ...POSES[stage] },
  });
  stageRef.current = stage;

  useLayoutEffect(() => {
    const node = canvasRef.current;
    const ctx = node?.getContext("2d");
    if (!node || !ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let rafId = 0;
    let pen: Paint;
    let lastNow = performance.now();

    function readPaint(): Paint {
      const style = getComputedStyle(node!);
      const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
      return {
        face: color("--surface", "#FFFFFF"),
        contour: color("--control-edge", "#6E665C"),
        line: color("--line-strong", "rgba(24,22,19,0.17)"),
        base: color("--bg-canvas", "#FAF7F2"),
        stroke: color("--fg", "#181613"),
        signal: color("--signal", "#1E5A78"),
        iris: color("--ink-iris", "#B84A27"),
        positive: color("--positive", "#1D6B52"),
        warm: color("--prism-warm", "#B8333A"),
        warning: color("--warning", "#B45309"),
      };
    }

    function adapt() {
      if (!node || !ctx || node.clientWidth === 0) return;
      pen = readPaint();
      const scale = Math.min(2, Math.max(1, (node.clientWidth / 360) * Math.min(2, devicePixelRatio || 1)));
      node.width = Math.round(360 * scale);
      node.height = Math.round(236 * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      paint(ctx, stateRef.current.angle, stateRef.current.pose, lastNow * 0.001, stageRef.current, pen);
    }

    function tick(now: number) {
      rafId = 0;
      if (!ctx || !pen) return;
      if (reduce.matches || document.hidden) {
        const rest = POSES[stageRef.current];
        stateRef.current.pose = { ...rest };
        paint(ctx, stateRef.current.angle, rest, 0, stageRef.current, pen);
        return;
      }

      if (now - lastNow < 15.5) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      const target = POSES[stageRef.current];
      const damp = 1 - Math.exp(-dt * 6.5);
      const cur = stateRef.current.pose;
      cur.speed += (target.speed - cur.speed) * damp;
      cur.radius += (target.radius - cur.radius) * damp;
      cur.amplitude += (target.amplitude - cur.amplitude) * damp;
      cur.twist += (target.twist - cur.twist) * damp;
      stateRef.current.angle = (stateRef.current.angle + cur.speed * dt) % TAU;

      paint(ctx, stateRef.current.angle, cur, now * 0.001, stageRef.current, pen);
      rafId = window.requestAnimationFrame(tick);
    }

    function syncMotion() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastNow = performance.now();
      if (reduce.matches || document.hidden) {
        const rest = POSES[stageRef.current];
        stateRef.current.pose = { ...rest };
        if (pen && ctx) paint(ctx, stateRef.current.angle, rest, 0, stageRef.current, pen);
      } else {
        rafId = window.requestAnimationFrame(tick);
      }
    }

    adapt();
    syncMotion();

    const sizeObserver = new ResizeObserver(adapt);
    sizeObserver.observe(node);
    const themeObserver = new MutationObserver(adapt);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    reduce.addEventListener("change", syncMotion);
    document.addEventListener("visibilitychange", syncMotion);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      sizeObserver.disconnect();
      themeObserver.disconnect();
      reduce.removeEventListener("change", syncMotion);
      document.removeEventListener("visibilitychange", syncMotion);
    };
  }, []);

  useEffect(() => {
    const node = canvasRef.current;
    if (!node) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches || document.hidden) {
      stateRef.current.pose = { ...POSES[stage] };
    }
  }, [stage]);

  return (
    <canvas
      className="fs-spindle"
      data-testid="receipt-engine"
      ref={canvasRef}
      width={360}
      height={236}
      aria-hidden="true"
    />
  );
}
