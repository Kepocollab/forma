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
            <span>
              <strong>{pending ? run.phase === "streaming" ? <TabRunIndicator run={run}/> : fr ? "À reprendre" : "Interrupted" : primary}</strong>
              {(failed || secondary) && <small>{failed ? fr ? "Non enregistré" : "Not saved" : secondary}</small>}
            </span>
            {chart && !pending && <Snapshot chart={chart}/>}
          </span>
        </button>;
      })}
    </div>;
}
