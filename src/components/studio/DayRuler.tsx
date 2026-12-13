import { useId, type CSSProperties } from "react";
import { timeLabel } from "@/day/clock";
import type { DayRulerChart } from "@/engine/dayRuler";
import "@/styles/dayRuler.css";

const WIDTH=1000;

export function DayRuler({chart}:{chart:DayRulerChart}) {
  const {fr,start,deadline,end,finish,slots,busy,ticks}=chart;
  const hatch=useId();
  const late=finish>deadline, exact=finish===deadline;
  const x=(minute:number)=>(minute-start)/(end-start)*WIDTH;
  const left=x(finish);
  const deadlineLabel=fr ? "Limite" : "Deadline";
  return <span className="fs-day-ruler" data-testid="day-ruler" data-late={late}
    lang={fr?"fr":"en"} style={{"--day-finish":(left/10)+"%"} as CSSProperties}>
    <span className="fs-day-ruler-ends">
      <span className="fs-day-axis-bound">
        <span className="fs-day-axis-label">{fr?"Début":"Start"}</span>{" "}<bdi>{timeLabel(start,fr)}</bdi>
      </span>
      {!late && !exact && <span className="fs-day-axis-bound" data-ruler="deadline">
        <span className="fs-day-axis-label">{deadlineLabel}</span>{" "}<bdi>{timeLabel(deadline,fr)}</bdi>
      </span>}
    </span>
    <svg className="fs-day-ruler-drawing" viewBox={"0 0 "+WIDTH+" 46"} preserveAspectRatio="none"
      aria-hidden="true" focusable="false">
      <defs><pattern id={hatch} width="20" height="20" patternUnits="userSpaceOnUse">
        <path d="M-10 10L10-10 M0 20L20 0 M10 30L30 10" className="fs-day-ruler-hatch"
          fill="none" vectorEffect="non-scaling-stroke"/>
      </pattern></defs>
      {ticks.map(({minute,major})=><line key={minute} x1={x(minute)} x2={x(minute)}
        y1={major?0:4} y2={major?11:8} data-ruler-tick={major?"major":"minor"} vectorEffect="non-scaling-stroke"/>)}
      <rect className="fs-day-ruler-track" width={WIDTH} height="12" y="15"/>
      {busy.map(span=><rect key={span.start} data-ruler-segment="busy"
        x={x(span.start)} width={x(span.end)-x(span.start)} height="12" y="15" fill={"url(#"+hatch+")"}/>)}
      {slots.map(span=><rect key={span.start} data-ruler-segment="work" x={x(span.start)}
        width={x(span.end)-x(span.start)} height="12" y="15"/>)}
      {slots.slice(1).map((span,i)=>slots[i]?.end===span.start &&
        <path key={span.start} d={"M"+x(span.start)+" 15v12"} className="fs-day-ruler-join" vectorEffect="non-scaling-stroke"/>)}
      {!exact && <line data-ruler-mark="deadline" x1={x(deadline)} x2={x(deadline)} y1="11" y2="31"
        vectorEffect="non-scaling-stroke"/>}
      <path data-ruler-mark="finish" d={"M"+left+" 14v23h"+(left>WIDTH*.76?-25:25)}
        fill="none" vectorEffect="non-scaling-stroke"/>
    </svg>
    <span className="fs-day-ruler-reading">
      <strong data-ruler="finish-time"><bdi>{timeLabel(finish,fr)}</bdi></strong>{" "}
      <span>{exact ? fr?"À l’heure limite":"On the deadline" : fr?"Fin prévue":"Planned finish"}</span>
    </span>
    {late && <span className="fs-day-ruler-limit" data-ruler="deadline">
      {deadlineLabel}{" "}<bdi>{timeLabel(deadline,fr)}</bdi>
    </span>}
    {busy.length>0 && <span className="sr-only">
      {fr?"Créneaux indisponibles : ":"Blocked intervals: "}
      {busy.map(span=>timeLabel(span.start,fr)+"–"+timeLabel(span.end,fr)).join(", ")}.
    </span>}
  </span>;
}

