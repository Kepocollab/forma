import type { PlacementPlot } from "@/composition/assignmentReturn";

/** An actual count, not a drawing of a generic stack of cards. */
export function PlacementStamp({chart}:{chart:PlacementPlot}) {
  const compact=chart.groups.reduce((sum,g)=>sum+g.size,0)>32;
  return <span className="fs-places-stamp" aria-hidden="true">
    {chart.groups.map(({name,size,used},i)=><span key={i}>
      <bdi>{name}</bdi><small>{used}/{size}</small>
      {!compact && <span className="fs-seat-marks">{Array.from({length:size},(_,n)=>
        <i key={n} data-assignment-place={n<used ? "filled" : "open"}/>)}</span>}
    </span>)}
  </span>;
}

export function placementLabel(chart:PlacementPlot|undefined,fr:boolean) {
  const next=chart?.next;
  if (!next) return "";
  return next.field ? next.fieldName+(fr?" : ":": ")+next.label : (fr?"Placer ":"Place ")+next.label;
}
