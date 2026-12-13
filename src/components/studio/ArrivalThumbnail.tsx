import type { CSSProperties } from "react";
import type { QuotePlot } from "@/engine/quotePlot";
import "./arrivalThumbnail.css";

export function ArrivalThumbnail({ chart }: { chart: QuotePlot }) {
  const percent = (value: number) => `${100 * value / chart.ceiling}%`;
  const at = percent(chart.boundary ?? 0);
  const label = [chart.title, chart.rows.map(row => `${row.days} ${chart.unit}`).join(", "), chart.portion].filter(Boolean).join(" · ");
  return <span role="img" aria-label={label} className="fs-arrival" style={{ "--at-day": at } as CSSProperties}>
    <span className="fs-arrival-title">{" "}{chart.title}{" "}</span>
    <span className="fs-arrival-tracks" data-limited={chart.boundary !== null} aria-hidden="true">
      {chart.rows.map(({ days, chosen }, i) => <span key={i} className="fs-arrival-row" data-chosen={chosen}>
        <span style={{ width: percent(days) }} />
        <b>{days} {chart.unit}{" "}</b>
      </span>)}
    </span>
    {chart.portion && <span className="fs-arrival-count">{chart.portion}</span>}
  </span>;
}
