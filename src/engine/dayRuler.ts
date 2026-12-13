import { DAY_MINUTES } from "@/day/clock";
import type { DayResult } from "@/day/schedule";

interface Band { start:number; end:number }
interface Tick { minute:number; major:boolean }

export interface DayRulerChart {
  type:"day";
  /** Historical ratio for consumers of HomePreview, not used for geometry. */
  used:number;
  fr:boolean;
  /** The rest of the existing caption, without the finish printed by the ruler. */
  caption:string;
  start:number;
  deadline:number;
  end:number;
  finish:number;
  slots:readonly Band[];
  busy:readonly Band[];
  ticks:readonly Tick[];
}

const STEPS=[5,10,15,20,30,45,60,90,120,180,240,360,720,1440,2880] as const;

function rulerTicks(start:number,end:number):readonly Tick[] {
  const step=STEPS.find(value=>(end-start)/value<=56) ?? STEPS[STEPS.length-1]!;
  const majorStep=Math.min(step*4,DAY_MINUTES);
  const ticks:Tick[]=[{minute:start,major:true}];
  for (let minute=(Math.floor(start/step)+1)*step;minute<end;minute+=step) {
    ticks.push({minute,major:minute%majorStep===0 || minute%DAY_MINUTES===0});
  }
  return [...ticks,{minute:end,major:true}];
}

/** A drawing of the existing plan. No names, task metadata or guessed calendar. */
export function dayRuler(plan:DayResult,fr:boolean,caption:string):DayRulerChart|undefined {
  if (!plan.ready || plan.deadline===null || plan.available===null || !plan.required) return undefined;
  const {start,deadline,finish}=plan;
  const end=Math.max(deadline,finish);
  return {
    type:"day",fr,caption,start,deadline,end,finish,
    used:Math.min(1,plan.required/Math.max(1,plan.available)),
    slots:plan.slots.map(({start,end})=>({start,end})),
    busy:plan.busy.flatMap(block=>{
      const left=Math.max(start,block.start), right=Math.min(end,block.end);
      return right>left ? [{start:left,end:right}] : [];
    }),
    ticks:rulerTicks(start,end),
  };
}

