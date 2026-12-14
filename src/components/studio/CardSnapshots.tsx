import { useId } from "react";
import { PlaceThumbnail, useCityAtlas } from "@/openui/components/geography/PlaceThumbnail";
import type { HomePreview } from "@/engine/homePreview";
import { DayRuler } from "./DayRuler";
import { LiveSurfaceThumb } from "./LiveSurfaceThumb";
import { ArrivalThumbnail } from "./ArrivalThumbnail";
import { PlacementStamp } from "./PlacementStamp";
import { AmountThumbnail, RoomThumbnail } from "./WorkspaceThumbnail";

const STACK_PALETTE = ["var(--signal)", "var(--violet)", "var(--positive)", "var(--warning)", "var(--prism-warm)"];
export const SPECIAL_CHARTS = new Set(["spatial", "places", "placement", "quotes", "day", "sheet", "amounts"]);

export function CurveSnapshot({ data, baseline }: { data: number[]; baseline?: number[] }) {
  const gradId = useId();
  const all = baseline ? [...data, ...baseline] : data;
  if (!baseline && all.every((v) => v === 0)) {
    return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
      {[12, 22, 32].map((y) => <path key={y} d={`M3 ${y}H97`} stroke="var(--line)" strokeWidth="0.7" strokeDasharray={y < 32 ? "2 2" : undefined} />)}
      <path d="M3 32H97" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.58" />
      <circle cx="97" cy="32" r="2.4" fill="currentColor" stroke="var(--bg-canvas)" strokeWidth="1" />
    </svg>;
  }
  const low = Math.min(0, ...all), span = Math.max(1, Math.max(...all) - low);
  const pt = (v: number, i: number, len: number) => [3 + (i * 94) / Math.max(1, len - 1), 43 - ((v - low) * 37) / span] as const;
  const pts = data.map((v, i) => pt(v, i, data.length));
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = pts.length > 1 ? `M ${pts[0]![0].toFixed(1)},45 L ${line} L ${pts.at(-1)![0].toFixed(1)},45 Z` : "";
  const baseLine = baseline && baseline.length > 1 ? baseline.map((v, i) => pt(v, i, baseline.length).map((n) => n.toFixed(1)).join(",")).join(" ") : "";
  const last = pts.at(-1);
  return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
    <defs><linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.38" /><stop offset="100%" stopColor="currentColor" stopOpacity="0.02" /></linearGradient></defs>
    <path d="M3 45H97" stroke="var(--line)" strokeWidth="0.7" />
    {baseLine && <polyline fill="none" stroke="var(--fg-muted)" strokeWidth="1.2" strokeDasharray="2.5 2.5" opacity="0.65" points={baseLine} />}
    {area && <path d={area} fill={`url(#${gradId})`} />}
    {pts.length > 1 && <polyline fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.2" points={line} />}
    {pts.length > 1 && <polyline fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" points={line} />}
    {last && <circle cx={last[0]} cy={last[1]} r="2.8" fill="currentColor" stroke="var(--bg-canvas)" strokeWidth="1" />}
  </svg>;
}

export function CardSnapshot({ chart, atlas, question, liveSnap, id }: {
  chart?: NonNullable<HomePreview["chart"]>; atlas: ReturnType<typeof useCityAtlas>;
  question?: string; liveSnap?: { code: string; state: Record<string, unknown> }; id: string;
}) {
  if (liveSnap) return <LiveSurfaceThumb id={id} code={liveSnap.code} state={liveSnap.state} />;
  if (!chart) return null;
  if (chart.type === "placement") return <PlacementStamp chart={chart} />;
  if (chart.type === "quotes") return <ArrivalThumbnail chart={chart} />;
  if (chart.type === "sheet") return <span className="fs-sheet" aria-hidden="true">{chart.lines.map((l) => <span key={l.index} data-chosen={l.chosen}><b>{l.index}</b><span>{l.name}</span>{l.value && <span>{l.value}</span>}</span>)}</span>;
  if (chart.type === "places") return <PlaceThumbnail question={question} atlas={atlas} places={chart.places} fr={chart.fr} />;
  if (chart.type === "spatial") return <RoomThumbnail room={chart} />;
  if (chart.type === "amounts") return <AmountThumbnail values={chart.values} />;
  if (chart.type === "curve" || chart.type === "line") return <CurveSnapshot data={chart.data} baseline={chart.type === "curve" ? chart.baseline : undefined} />;
  if (chart.type === "stacked") {
    const total = Math.max(1, chart.slices.reduce((s, item) => s + item.value, 0));
    let cursor = 4;
  return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
      <rect x="4" y="9" width="92" height="10" rx="5" fill="var(--surface-hover)" />
      {chart.slices.map((s, i) => { const w = Math.max(4, (s.value / total) * 92), x = cursor; cursor += w; return <rect key={i} x={x} y="9" width={Math.max(2, w - 1)} height="10" rx="3" fill={STACK_PALETTE[i % STACK_PALETTE.length]} />; })}
      {chart.slices.slice(0, 3).map((s, i) => <g key={i} transform={`translate(4 ${27 + i * 7})`}><rect x="0" y="0.5" width="4" height="3" rx="1.5" fill={STACK_PALETTE[i % STACK_PALETTE.length]} /><rect x="8" y="0.5" width={Math.max(14, (s.value / total) * 74)} height="3" rx="1.5" fill="var(--fg-muted)" opacity="0.55" /></g>)}
    </svg>;
  }
  if (chart.type === "matrix") {
    const maxScore = Math.max(1, ...chart.bars.map((b) => b.score));
    const radar = chart.radar ?? [0.85, 0.72, 0.9, 0.65, 0.78];
    const poly = radar.map((v, i) => { const a = (i * Math.PI * 2) / radar.length - Math.PI / 2, r = 4 + v * 13; return `${(80 + Math.cos(a) * r).toFixed(1)},${(24 + Math.sin(a) * r).toFixed(1)}`; }).join(" ");
  return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
      {chart.bars.slice(0, 4).map((b, i) => <g key={i} transform={`translate(4 ${8 + i * 9})`}><rect width="54" height="5" rx="2.5" fill="var(--surface-hover)" /><rect width={Math.max(6, (b.score / maxScore) * 54)} height="5" rx="2.5" fill={b.chosen ? "currentColor" : "var(--fg-muted)"} opacity={b.chosen ? 1 : 0.55} /></g>)}
      <circle cx="80" cy="24" r="15" fill="none" stroke="var(--line-strong)" strokeWidth="0.7" />
      <polygon points={poly} fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.4" />
    </svg>;
  }
  if (chart.type === "grid") return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
    <rect x="4" y="6" width="92" height="36" rx="4" fill="var(--surface-alt)" stroke="var(--line-strong)" strokeWidth="0.8" />
    <rect x="4" y="6" width="92" height="9" rx="3" fill="currentColor" opacity="0.18" />
    {[15, 24, 33].map((y) => <path key={y} d={`M4 ${y}H96`} stroke="var(--line)" strokeWidth="0.7" />)}
    {[36, 68].map((x) => <path key={x} d={`M${x} 6V42`} stroke="var(--line)" strokeWidth="0.7" />)}
    <rect x="6" y="25.5" width="88" height="6" rx="1.5" fill="currentColor" opacity="0.22" />
  </svg>;
  if (chart.type === "marks") return <svg className="fs-mini" viewBox="-4 -4 108 64" aria-hidden="true"><rect width={100} height={56} rx={3} fill="var(--surface-hover)" stroke="var(--fg-muted)" strokeWidth={0.6} />{chart.points.map(([x, y], i) => <circle key={i} cx={x} cy={y * 0.56} r={3.5} fill="currentColor" stroke="var(--surface-alt)" />)}</svg>;
  if (chart.type === "column") return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true"><path d="M8 9h84M8 24h84M8 43h84" fill="none" stroke="currentColor" opacity=".23" /><rect x="36" y={43 - chart.ratio * 36} width="29" height={Math.max(2, chart.ratio * 36)} rx="3" fill="currentColor" /></svg>;
  if (chart.type === "slots") return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
    {[24, 50, 76].map((x) => <path key={x} d={`M${x} 4V44`} stroke="var(--line)" strokeWidth="0.7" strokeDasharray="1.5 2" />)}
    {chart.slots.slice(0, 5).map(([start, duration, done], i) => <g key={i}><rect x={3 + start * 92} y={5 + i * 8.2} width={Math.max(6, duration * 92)} height={5.2} rx={2.6} fill={done ? "var(--positive)" : "currentColor"} opacity={done ? 0.9 : 0.85} /><circle cx={3 + start * 92 + 2.5} cy={7.6 + i * 8.2} r="1.4" fill="var(--bg-canvas)" /></g>)}
  </svg>;
  if (chart.type === "day") return <DayRuler chart={chart} />;
  if (chart.type === "structure" && chart.style === "lanes") {
  return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
      <rect x="6" y="8" width="42" height="32" rx="5" fill="var(--surface-alt)" stroke="var(--line-strong)" strokeWidth="0.9" />
      <rect x="11" y="13" width="32" height="17" rx="2.5" fill="currentColor" opacity="0.18" />
      <circle cx="19" cy="19" r="2.2" fill="currentColor" opacity="0.7" />
      <path d="M13 28 L22 20 L29 25 L35 19 L41 28 Z" fill="currentColor" opacity="0.45" />
      <rect x="53" y="8" width="41" height="32" rx="5" fill="var(--surface-alt)" stroke="var(--line-strong)" strokeWidth="0.9" />
      <rect x="58" y="13" width="31" height="17" rx="2.5" fill="currentColor" opacity="0.14" />
      <polygon points="70,17 70,26 78,21.5" fill="currentColor" opacity="0.82" />
      <rect x="58" y="33" width="20" height="3" rx="1.5" fill="var(--fg-muted)" opacity="0.45" />
    </svg>;
  }
  if (chart.type === "wireframe" && chart.hasBars) {
    return <svg className="fs-mini" viewBox="0 0 200 124" aria-hidden="true">
      <rect x="6" y="4" width="188" height="116" rx="10" fill="var(--surface)" stroke="var(--line-strong)" strokeWidth="0.9" />
      {[0, 1, 2].map((col) => {
        const x = 14 + col * 59;
        return <g key={col}>
          <rect x={x} y="13" width="54" height="24" rx="5" fill="var(--surface-alt)" stroke={col === 0 ? "currentColor" : "var(--line)"} strokeOpacity={col === 0 ? 0.52 : 1} strokeWidth="0.85" />
          <rect x={x + 7} y="18" width={col === 0 ? 22 : 18} height="3.5" rx="1.75" fill="var(--fg-muted)" opacity="0.48" />
          <rect x={x + 7} y="26" width={col === 0 ? 32 : 26} height="5.5" rx="2.5" fill={col === 0 ? "currentColor" : "var(--fg-muted)"} opacity={col === 0 ? 0.85 : 0.36} />
        </g>;
      })}
      <rect x="14" y="45" width="172" height="7" rx="3.5" fill="var(--surface-hover)" />
      <rect x="14" y="45" width="68" height="7" rx="3.5" fill="currentColor" opacity="0.72" />
      <rect x="85" y="45" width="38" height="7" rx="3.5" fill="var(--positive)" opacity="0.56" />
      {chart.controls > 0 && <rect x="138" y="43" width="2" height="11" rx="1" fill="var(--signal)" />}
      {[
        { y: 60, w1: 66, w2: 28, tone: "currentColor", op: 0.72 },
        { y: 78, w1: 54, w2: 24, tone: "var(--positive)", op: 0.62 },
        { y: 96, w1: 74, w2: 32, tone: "var(--fg-muted)", op: 0.45 },
      ].map((row, idx) => <g key={idx}>
        {idx > 0 && <path d={`M14 ${row.y - 3}H186`} stroke="var(--line)" strokeWidth="0.75" />}
        <rect x="14" y={row.y + 3} width="8" height="8" rx="2.5" fill={row.tone} opacity={row.op} />
        <rect x="28" y={row.y + 5} width={row.w1} height="4" rx="2" fill="var(--fg-muted)" opacity="0.46" />
        <rect x={186 - row.w2} y={row.y + 4.5} width={row.w2} height="5" rx="2.5" fill={idx === 0 ? "currentColor" : "var(--fg-muted)"} opacity={idx === 0 ? 0.78 : 0.44} />
      </g>)}
    </svg>;
  }
  return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
    <rect x="4" y="6" width="92" height="36" rx="5" fill="var(--surface-alt)" stroke="var(--line-strong)" strokeWidth="0.8" />
    <rect x="10" y="12" width="22" height="7" rx="3.5" fill="currentColor" opacity="0.82" />
    <rect x="36" y="12" width="18" height="7" rx="3.5" fill="var(--fg-muted)" opacity="0.32" />
    <rect x="10" y="24" width="80" height="4" rx="2" fill="var(--surface-hover)" />
    <rect x="10" y="24" width="52" height="4" rx="2" fill="currentColor" opacity="0.75" />
    <circle cx="62" cy="26" r="3" fill="currentColor" stroke="var(--bg-canvas)" strokeWidth="1" />
    <rect x="10" y="33" width="60" height="3.5" rx="1.75" fill="var(--fg-muted)" opacity="0.28" />
  </svg>;
}
