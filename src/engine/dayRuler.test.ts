import { describe, expect, it } from "vitest";
import { scheduleDay, type DayPlan } from "@/day/schedule";
import { buildDayProgram } from "@/day/program";
import { previewOf } from "./homePreview";
import { dayRuler } from "./dayRuler";

const day: DayPlan = {
  lang:"fr", date:"2026-12-13", start:540, deadline:1080, split:true,
  tasks:[{label:"Intitulé privé fictif",minutes:60}], busy:[],
};
const ruler = (patch: Partial<DayPlan> = {}) => dayRuler(scheduleDay({...day,...patch}),true,"Aujourd’hui");

describe("a ruler for the plan, not a generic clock",()=>{
  it("uses the actual bounds and tasks, not a decorative position",()=>{
    const chart=ruler()!;
    expect(chart).toMatchObject({type:"day", start:540, deadline:1080, end:1080, finish:600, used:1/9});
    expect(chart.slots).toEqual([{start:540,end:600}]);
    expect(chart.busy).toEqual([]);
    expect(chart.ticks.at(0)?.minute).toBe(540);
    expect(chart.ticks.at(-1)?.minute).toBe(1080);
  });
  it("keeps clipped pauses, actual segments and the exact overrun of a split task",()=>{
    const chart=ruler({deadline:575,busy:[
      {label:"Avant fictif",start:525,end:545},{label:"Pause confidentielle fictive",start:565,end:595},
      {label:"Après fictif",start:680,end:742},
    ]})!;
    expect(chart).toMatchObject({start:540,deadline:575,finish:635,end:635,used:1});
    expect(chart.slots).toEqual([{start:545,end:565},{start:595,end:635}]);
    expect(chart.busy).toEqual([{start:540,end:545},{start:565,end:595}]);
    expect(JSON.stringify(chart)).not.toMatch(/privé|confidentiel|ficti|"task":/);
  });
  it("does not color time that the non-split plan left unused",()=>{
    const chart=ruler({split:false,busy:[{label:"Busy",start:560,end:600}]})!;
    expect(chart.slots).toEqual([{start:600,end:660}]);
    expect(chart.busy).toEqual([{start:560,end:600}]);
  });
  it("does not manufacture a window for an unknown deadline, an invalid plan or a blank tool",()=>{
    expect(ruler({deadline:null})).toBeUndefined();
    expect(ruler({tasks:[{label:"Draft",minutes:null}]})).toBeUndefined();
    expect(ruler({tasks:[]})).toBeUndefined();
  });
  it("preserves true rollover marks and limits tick density on an exceptionally long saved plan",()=>{
    const overnight=ruler({start:1423,deadline:1505})!;
    expect(overnight.finish).toBe(1483);
    expect(overnight.ticks.some((tick)=>tick.minute===1440 && tick.major)).toBe(true);
    const long=ruler({start:30,deadline:1339,tasks:Array.from({length:48},()=>({label:"Test",minutes:1440}))})!;
    expect(long.ticks.length).toBeLessThanOrEqual(66);
    expect(long.ticks.at(-1)?.minute).toBe(long.finish);
  });
  it("keeps the old secondary string while offering a caption without the already drawn finish",()=>{
    const { initialState,code,title }=buildDayProgram("2026-12-31. Départ à 9h. Finir avant 18h. Préparation 60 min.")!;
    const saved={id:"ruler",scenarioId:"day",code,title,state:initialState,patchCount:0,updatedAt:1,localOnly:true};
    const preview=previewOf(saved,"fr",new Date(2026,11,31,8));
    expect(preview.secondary).toBe("Aujourd’hui · Fin 10:00");
    expect(preview.chart).toMatchObject({type:"day",caption:"Aujourd’hui",start:540,deadline:1080,finish:600});
  });
});

