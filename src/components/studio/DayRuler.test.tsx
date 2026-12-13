import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DayRuler } from "./DayRuler";
import { dayRuler } from "@/engine/dayRuler";
import { scheduleDay } from "@/day/schedule";

function render(fr:boolean, deadline:number, start=540) {
  const chart=dayRuler(scheduleDay({
    lang:fr?"fr":"en",date:"2026-12-13",start,deadline,split:true,
    tasks:[{label:"Fixture named secretly",minutes:60}],
    busy:[{label:"Private break name",start:start+10,end:start+20}],
  }),fr,"Today")!;
  return renderToStaticMarkup(<DayRuler chart={chart}/>);
}

describe("DayRuler",()=>{
  it("prints one readable finish with differing work/blocked marks and no private task or action",()=>{
    const html=render(true,1080);
    expect(html).toContain("Fin prévue");
    expect(html.match(/10:10/g)).toHaveLength(1);
    expect(html.match(/data-ruler-segment="work"/g)).toHaveLength(2);
    expect(html.match(/data-ruler-segment="busy"/g)).toHaveLength(1);
    expect(html).not.toMatch(/Fixture named secretly|Private break name|<button|<a href|tabindex/i);
  });
  it("shows the limit separately from an actual late finish, with an honest next-day label",()=>{
    const html=render(false,1460,1410);
    expect(html).toContain('data-late="true"');
    expect(html).toContain("Planned finish");
    expect(html).toContain("00:40 next day");
    expect(html).toContain("00:20 next day");
  });
  it("never repeats the clock when the plan finishes exactly on the deadline",()=>{
    const html=render(false,610);
    expect(html.match(/10:10/g)).toHaveLength(1);
    expect(html).toContain("On the deadline");
    expect(html).toContain('data-late="false"');
  });
});

