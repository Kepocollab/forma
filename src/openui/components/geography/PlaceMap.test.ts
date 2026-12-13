import { describe, expect, it } from "vitest";
import { revealMapPin } from "./PlaceMap";

describe("Keyboard focus on a magnified local map",()=>{
  const size={width:200,height:100}, zoom=2;
  it("keeps a fully visible marker at the same spot",()=>{
    const offset={x:50,y:56};
    expect(revealMapPin({x:100,y:40},zoom,size,offset)).toBe(offset);
  });
  it("pans the minimum necessary for a clipped target and does not touch the other axis",()=>{
    expect(revealMapPin({x:100,y:40},zoom,size,{x:50,y:80})).toEqual({x:50,y:56});
    expect(revealMapPin({x:135,y:30},zoom,size,{x:50,y:15})).toEqual({x:94,y:15});
  });
  it("stays within the actual bounds and cannot pan the fitted map",()=>{
    expect(revealMapPin({x:1,y:1},zoom,size,{x:50,y:60})).toEqual({x:0,y:0});
    expect(revealMapPin({x:1,y:1},1,size,{x:0,y:0})).toEqual({x:0,y:0});
  });
});
