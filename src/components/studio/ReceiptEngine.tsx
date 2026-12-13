import { useLayoutEffect, useRef } from "react";

type Phase = "waiting" | "received" | "repairing";
type Pose = { angle: number; radius: number; amplitude: number; twist: number };
type Paint = { face: string; edge: string; line: string; base: string; stroke: string };
type Point = readonly [number, number];

const origin: Pose = { angle: -.42, radius: 94, amplitude: 0, twist: 0 };
const poses: Record<Phase, Pose> = {
  waiting: { angle: -.07, radius: 122, amplitude: 26, twist: .13 },
  received: { angle: .52, radius: 144, amplitude: 18, twist: .38 },
  repairing: { angle: -.33, radius: 104, amplitude: 12, twist: -.14 },
};
const tau = 2*Math.PI;
const teeth = Array.from({length: 48}, (_, i) => i * tau / 48);

function paint(ctx: CanvasRenderingContext2D, pose: Pose, pen: Paint) {
  const {angle, radius, amplitude, twist} = pose;
  ctx.clearRect(0,0,360,236);
  const poly = (fill: string, points: Point[], outline?: string) => {
    ctx.beginPath();
    points.forEach(([x,y],i)=>i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (outline) { ctx.strokeStyle = outline; ctx.lineWidth = .7; ctx.stroke(); }
  };
  const ellipse = (fill: string, y: number, r: number) => {
    ctx.beginPath(); ctx.ellipse(180,y,r,r*.505,0,0,tau);
    ctx.fillStyle = fill; ctx.fill();
  };
  // One neutral physical object, never a completion gauge. No text, source
  // or guessed model result is used to draw it.
  ctx.globalAlpha = .035;
  for (let j=0;j<8;j++) ellipse(pen.line, 151, radius*.63 + j*4);
  ctx.globalAlpha = 1;
  const deck = teeth.map(a => {
    const blade = a + angle;
    const sine = Math.sin(blade);
    const wave = amplitude * Math.cos(a*2 + angle*3);
    const h = 114 + radius*.49*sine - wave;
    const point = (r: number, side: number, depth=0): Point => {
      const t = blade + side + twist*(1-r/radius);
      return [180+r*Math.cos(t), 114+r*.49*Math.sin(t)-wave*(r/radius)+depth];
    };
    return { point, h, sine };
  }).sort((a,b)=>a.h-b.h);
  for (const { point:p, sine } of deck) {
    const u = .053, end = radius, start = radius*.38;
    const a = p(start,-u), b = p(end,-u), c = p(end,u), d = p(start,u);
    poly(pen.line, [a,b,p(end,-u,8),p(start,-u,8)]);
    poly(pen.edge, [d,c,p(end,u,8),p(start,u,8)]);
    poly(pen.stroke, [b,c,p(end,u,8),p(end,-u,8)]);
    poly(pen.face, [a,b,c,d],pen.line);
    poly(pen.stroke,[p(end-6,-u),p(end-3,-u),p(end-3,u),p(end-6,u)]);
    if (sine>-.7) poly(pen.edge,[p(start+6,-u),p(start+7,-u),p(start+7,u),p(start+6,u)]);
  }
  // A stationary hub recalls the adjustment dial, not a second logo.
  const hub = 43;
  ellipse(pen.line,110,hub); ellipse(pen.edge,106,hub); ellipse(pen.stroke,99,hub);
  ellipse(pen.base,99,hub-1.5); ellipse(pen.line,99,hub-9);
  ellipse(pen.face,98,hub-10); ellipse(pen.edge,98,7); ellipse(pen.base,99,6);
}

/** Move only when a real phase changes. A burst of fragments cannot restart
 * this animation; a new target continues from the last displayed position. */
export function ReceiptEngine({stage}: {stage:Phase}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pose = useRef(origin);
  useLayoutEffect(() => {
    const node=canvas.current;
    const ctx=node?.getContext("2d");
    if(!node || !ctx) return;
    const reduce=matchMedia("(prefers-reduced-motion: reduce)");
    const start=pose.current, end=poses[stage], began=performance.now();
    let id=0,pen:Paint;
    function adapt() {
      if (!node || !ctx || node.clientWidth===0) return;
      const style=getComputedStyle(node);
      const color=(name:string)=>style.getPropertyValue(name).trim();
      pen={face:color("--surface"),edge:color("--control-edge"),line:color("--line-strong"),
        base:color("--bg-canvas"),stroke:color("--fg")};
      const scale=Math.min(3,Math.max(1.5,(node.clientWidth/360)*devicePixelRatio*1.5));
      node.width=Math.round(360*scale);node.height=Math.round(236*scale);
      ctx.setTransform(scale,0,0,scale,0,0);
      paint(ctx,pose.current,pen);
    }
    function step(now:number) {
      if(!ctx || !pen) return;
      const t=reduce.matches || document.hidden ? 1 : Math.min(1,Math.max(0,now-began)/620);
      const at=(key:keyof Pose)=>end[key]-(end[key]-start[key])*(1-t)**3;
      pose.current={angle:at("angle"),radius:at("radius"),amplitude:at("amplitude"),twist:at("twist")};
      paint(ctx,pose.current,pen);
      if(t<1) id=requestAnimationFrame(step);
    }
    const settle=()=>{cancelAnimationFrame(id);pose.current=end;if(pen)paint(ctx,end,pen);};
    adapt();
    if(reduce.matches || document.hidden) settle();
    else id=requestAnimationFrame(step);
    const size=new ResizeObserver(adapt); size.observe(node);
    const theme=new MutationObserver(adapt);
    theme.observe(document.documentElement,{attributes:true,attributeFilter:["data-theme"]});
    reduce.addEventListener("change",settle);
    document.addEventListener("visibilitychange",settle);
    return () => {
      cancelAnimationFrame(id);size.disconnect();theme.disconnect();
      reduce.removeEventListener("change",settle);
      document.removeEventListener("visibilitychange",settle);
    };
  },[stage]);
  return <canvas className="fs-spindle" data-testid="receipt-engine" ref={canvas} width={360} height={236} aria-hidden="true"/>;
}
