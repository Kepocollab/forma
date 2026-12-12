import { ArrowUpRight, CalendarClock, ChartNoAxesCombined, Clock3, Files, Lock, SlidersHorizontal, Wallet } from "lucide-react";
import { workspaceInk, type Ink } from "@/openui/workspaceInk";
import { hasTabDraft } from "@/engine/tabDraft";
import type { EverydayTool, HomePreview } from "@/engine/homePreview";
import { ToolMark } from "./ToolMark";
import { TabRunIndicator } from "../TabRunIndicator";

const icons = { day: Clock3, project: CalendarClock, ledger: Wallet, quotes: Files, evidence: SlidersHorizontal, other: ChartNoAxesCombined };
const tools = ["day", "ledger", "project", "quotes"] as const;
const labels = {
  fr: ["Ma journée", "Mes comptes", "Mon projet", "Mes devis"],
  en: ["My day", "My spending", "My project", "My quotes"],
};

export function ToolShortcuts({ fr, onCreate }: { fr: boolean; onCreate: (id: EverydayTool) => void }) {
  return <div className="fs-create" data-testid="create-tools" role="group" aria-label={fr ? "Outils vierges" : "Blank tools"}>
    {tools.map((key, i) => <button type="button" key={key} className="fs-tool forma-press"
      data-testid={`start-${key}`} onClick={() => onCreate(key)}>
      <ToolMark kind={key}/>
      <strong>{key === "quotes" && hasTabDraft("home") ? (fr ? "Reprendre les devis" : "Resume quotes")
        : labels[fr ? "fr" : "en"][i]}</strong>
    </button>)}
  </div>;
}

function Snapshot({ chart }: { chart: NonNullable<HomePreview["chart"]> }) {
  if (chart.type === "column") return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
    <path d="M8 9h84M8 24h84M8 43h84" fill="none" stroke="currentColor" opacity=".23"/>
    <rect x="36" y={43 - chart.ratio*36} width="29" height={Math.max(2,chart.ratio*36)} rx="3" fill="currentColor"/>
  </svg>;
  if (chart.type === "structure") return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
    {Array.from({ length: Math.min(6,chart.count) }, (_,i) => chart.style === "points"
      ? <g key={i}><line x1={12+i*14} x2={12+i*14} y1={17} y2={37} stroke="currentColor" opacity=".25"/><circle cx={12+i*14} cy={23} r="3" fill="currentColor"/></g>
      : chart.style === "cards" ? <rect key={i} x={12 + i*6} y={5+i*4} width="46" height="22" rx="4" fill="var(--surface-alt)" stroke="currentColor"/>
      : <rect key={i} x={10+i%3*29} y={9+Math.floor(i/3)*17} width="22" height="11" rx="3" fill="currentColor" opacity={i === 0 ? "1" : ".42"}/>)}
  </svg>;
  if (chart.type === "day") return <svg className="fs-mini" viewBox="0 0 100 48" stroke="currentColor"
    fill="none" strokeLinecap="round" strokeWidth="5" aria-hidden="true">
    <g transform="translate(71 25) rotate(-90)">
      <circle r="19" opacity=".16"/>
      <circle r="19" pathLength="100" strokeDasharray={`${chart.used * 100} 100`}/>
      <path d="M0 -7V0L7 3" strokeWidth="1.9" transform="rotate(90)"/>
    </g>
  </svg>;
  const line = chart.type === "line" ? chart.data : [];
  const low = Math.min(0, ...line);
  const span = Math.max(1, Math.max(...line) - low);
  return <svg className="fs-mini" viewBox="0 0 100 48" fill="none" stroke="currentColor" aria-hidden="true">
    {chart.type === "line" && line.length === 1 && <circle cx="4" cy={44 - (line[0]! - low) * 40 / span} r="3" fill="currentColor"/>}
    {chart.type === "line" && line.length > 1 && <polyline strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
      points={line.map((value, i) => `${3 + i * 94 / Math.max(1, line.length - 1)},${44 - (value - low) * 40 / span}`).join(" ")}/>}
    {chart.type === "slots" && chart.slots.slice(0, 5).map(([start, duration, done], i) =>
      <rect key={i} x={2 + start * 94} y={5 + i * 8} width={Math.max(3, duration * 94)} height={5}
        rx={2.5} strokeWidth={done ? 1.5 : 0} fill={done ? "none" : "currentColor"}/>)}
    {chart.type === "quotes" && chart.points.map(([x, selected], i) => {
      const y = (i + .5) * 48 / chart.points.length;
      return <g key={i}><line x1="2" x2="98" y1={y} y2={y} strokeOpacity=".2"/>
        <circle cx={6 + 88 * x} cy={y} r={selected ? 4 : 2.8} fill={selected ? "currentColor" : "var(--surface)"}/></g>;
    })}
  </svg>;
}

export function WorkspaceCards({ cards, fr, onOpen }: {
  cards: readonly (HomePreview & { ink?: Ink })[];
  fr: boolean; onOpen?: (id: string) => void;
}) {
  if (!cards.length) return null;
  return <div className="fs-collection" role="group" aria-label={fr ? "Mes espaces" : "My spaces"}>
      {cards.map(({ id, title, kind = "other", ink, primary, secondary, chart, run, locked, failed }) => {
        const Icon = icons[kind];
        const action = fr ? "Ouvrir" : "Open";
        const pending = run && run.phase !== "done";
        return <button key={id} type="button" className="fs-card forma-press" data-ink={ink ?? workspaceInk({ id, kind })} data-testid={`forma-home-recent-${id}`}
          onClick={() => onOpen?.(id)} aria-label={`${action} ${title}`} aria-describedby={`card-${id}`}>
          <span className="fs-card-name"><Icon size={16}/><span>{title}</span>
            {locked && <Lock size={13}/>}<ArrowUpRight size={16}/></span>
          <span className="fs-card-body" data-kind={kind} id={`card-${id}`}>
            {chart && !pending && <span className="fs-card-art"><Snapshot chart={chart}/></span>}
            {(primary || secondary || pending || failed) && <span className="fs-card-fact">
              {pending && run.phase === "streaming" ? <TabRunIndicator run={run}/> : <strong>{pending ? fr ? "Demande interrompue" : "Request interrupted" : primary || secondary}</strong>}
              {failed && <small>{fr ? "Non enregistré" : "Not saved"}</small>}
            </span>}
          </span>
        </button>;
      })}
    </div>;
}
