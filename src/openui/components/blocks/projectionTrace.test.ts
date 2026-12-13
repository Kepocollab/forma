import { describe, expect, it } from "vitest";
import { previousEndY, type ProjectionSnapshot } from "./projectionTrace";
import { PLOT_B, PLOT_T } from "./projectionDomain";

const base:ProjectionSnapshot={label:"Projection",horizon:"3 months",symbol:"€",count:4,value:50,min:0,max:100};

describe("The previous point is a trace, not a new forecast",()=>{
  it("places the previous amount within the actual scale now shown",()=>{
    expect(previousEndY(base,{...base,value:125,max:200})).toBe(PLOT_T+.75*(PLOT_B-PLOT_T));
  });
  it("does not leave a misleading trace across units, periods or series",()=>{
    for (const next of [{...base,value:60,symbol:"$"},{...base,value:60,horizon:"3 years"},
      {...base,value:60,count:5},{...base,value:60,label:"Another series"},
      {...base,value:60,min:51},base]) {
      expect(previousEndY(base,next)).toBeNull();
    }
  });
});
