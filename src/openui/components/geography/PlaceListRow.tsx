import type { ReactNode } from "react";
import type { GeoSource, PointFeature } from "@/geography/geojson";
import type { Place, Resolution } from "@/geography/places";
import { LocationInfo, placeStatus } from "./PlaceActive";
import { PlaceOrderMenu } from "./PlaceOrderMenu";

export function formatFlightEstimate(totalRouteKm: number, fr: boolean): string {
  const totalMin = Math.round((totalRouteKm / 820 + 0.5) * 60);
  const hrs = Math.floor(totalMin / 60), mins = totalMin % 60;
  const time = `${hrs}h${mins ? String(mins).padStart(2, "0") : ""}`;
  return fr ? ` (~${time} en vol)` : ` (~${time} flight est.)`;
}

interface PlaceListRowProps {
  row: Place;
  index: number;
  rows: readonly Place[];
  result: Resolution;
  selected: boolean;
  hasActivePanel: boolean;
  editing: boolean;
  disabled: boolean;
  source: GeoSource | null;
  fr: boolean;
  editForm: ReactNode;
  actions: ReactNode;
  onSelect: () => void;
  onMove: (nextIndex: number) => void;
  onChoose: (place: Place, point: PointFeature) => void;
}

export function PlaceListRow({
  row, index, rows, result, selected, hasActivePanel, editing, disabled, source, fr,
  editForm, actions, onSelect, onMove, onChoose,
}: PlaceListRowProps) {
  const showInfo = !editing && (!hasActivePanel
    ? ((selected && (Boolean(source) || Boolean(result.point))) || (result.choices.length > 0 && (!source || selected)))
    : (!selected && !source && result.choices.length > 0));

  return (
    <div data-place-id={row.id} className="geo-row" data-location-status={result.status} data-selected={selected}>
      {editing && !hasActivePanel && !disabled ? editForm : (
        <div className="geo-choice-line">
          {selected && !hasActivePanel && rows.length > 1 && !disabled ? (
            <PlaceOrderMenu
              value={index}
              count={rows.length}
              labels={rows.map((entry) => entry.label)}
              fr={fr}
              onChange={onMove}
            />
          ) : (
            <span className="geo-order">{index + 1}</span>
          )}
          <button type="button" className="geo-choose" onClick={onSelect} aria-pressed={selected}>
            <span>{row.label}<span className="geo-text">{placeStatus(row, result, fr)}</span></span>
          </button>
          {selected && !hasActivePanel && !disabled && actions}
        </div>
      )}
      {showInfo && <LocationInfo row={row} fr={fr} result={result} choose={onChoose} disabled={disabled} />}
    </div>
  );
}
