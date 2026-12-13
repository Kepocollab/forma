import { ArrowRight } from "lucide-react";
import type { Leaf } from "@/engine/boardProgress";

/** A short cut through the actual task order, not a second progress meter.
 * The tab that slips out is the one the user will land on when they open it. */
export function ListReturn({ leaves,fr }:{ leaves:readonly Leaf[]; fr:boolean }) {
  const next=leaves.find(entry=>!entry.done)?.rank;
  const action=next ? fr?"Reprendre la liste":"Resume list" : fr?"Relire la liste":"Review list";
  return <span className="fs-list-return">
    <span data-resume-sheet="" data-progress-origin="" data-next={next} aria-hidden="true">
      <svg viewBox="0 0 150 114">
        {leaves.map(({rank,done},i)=>{
          const active=rank===next;
          const y=16+(3-leaves.length)*15+i*29;
          const text=active ? "var(--surface)" : "var(--fg)";
          return <g key={rank} transform={"translate("+(active?5:19)+" "+y+") rotate(-5)"}>
            <g data-place={active?"next":done?"read":"later"}>
              <path d="M2 0h107l14 15-14 15H2Z" stroke={active?"var(--ink-data)":"var(--line-strong)"}
                fill={active?"var(--ink-data)":"var(--surface)"}/>
              <text x="13" y="20.5" fill={text} fontSize={rank>99 ? 13:16}>{String(rank).padStart(2,"0")}</text>
              {active ? <path d="M73 15h22l-6-6m6 6-6 6" fill="none" stroke={text} strokeWidth={1.8}/> :
                done ? <path d="M49 15h33m5 1 3 3 6-7" stroke="var(--fg-muted)" strokeWidth={1.4} fill="none"/> :
                <rect x="87" y="11" width="8" height="8" rx="1" stroke="var(--fg-muted)" fill="none"/>}
            </g>
          </g>;
        })}
      </svg>
    </span>
    <span className="fs-list-link">
      {next ? <><span className="sr-only">{action}{fr?", ligne ":", row "}{next}</span><span aria-hidden="true" className="fs-list-long">
        {fr?"Reprendre à la ligne ":"Resume at row "}{next}</span><span aria-hidden="true" className="fs-list-short">{action}</span></> : action}<ArrowRight size={17} aria-hidden="true"/>
    </span>
  </span>;
}
