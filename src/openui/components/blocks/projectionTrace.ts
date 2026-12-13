import { PLOT_B, PLOT_T } from "./projectionDomain";

export interface ProjectionSnapshot {
  label:string; horizon:string; symbol:string; count:number;
  value:number; min:number; max:number;
}

/** Re-express the old amount on today's scale, not the old pixel position. */
export function previousEndY(previous:ProjectionSnapshot|null,current:ProjectionSnapshot|null) {
  if (!previous || !current || previous.label!==current.label || previous.horizon!==current.horizon ||
    previous.symbol!==current.symbol || previous.count!==current.count || previous.value===current.value) return null;
  const {min,max}=current;
  if (!Number.isFinite(previous.value) || !Number.isFinite(min) || !Number.isFinite(max) || max<=min ||
    previous.value<min || previous.value>max) return null;
  return PLOT_T+(1-(previous.value-min)/(max-min))*(PLOT_B-PLOT_T);
}

export function placeProjectionTrace(mark:SVGEllipseElement,previous:ProjectionSnapshot|null,current:ProjectionSnapshot|null) {
  const y=previousEndY(previous,current);
  if (y===null) return false;
  mark.setAttribute("cy",String(y));
  return true;
}
