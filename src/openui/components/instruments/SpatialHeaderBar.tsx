import { useState } from "react";
import { Plus, Undo2 } from "lucide-react";
import { validId } from "./spatialModel";

export const fmt = (n: number, fr: boolean) => n.toLocaleString(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 2 });

/** Persisted room overrides, stored inside the same layout JSON as the pieces. */
export interface RoomView { widthM?: number; heightM?: number; hiddenIds?: string[] }

const clampRoom = (n: number) => Math.max(1.5, Math.min(40, n));

/** Reads width/height/hidden overrides; every older layout simply has none. */
export function readRoomView(raw: string): RoomView {
  try {
    const source = JSON.parse(raw) as { widthM?: unknown; heightM?: unknown; hiddenIds?: unknown };
    const widthM = typeof source?.widthM === "number" && Number.isFinite(source.widthM) ? clampRoom(source.widthM) : undefined;
    const heightM = typeof source?.heightM === "number" && Number.isFinite(source.heightM) ? clampRoom(source.heightM) : undefined;
    const hiddenIds = Array.isArray(source?.hiddenIds)
      ? source.hiddenIds.filter((id): id is string => typeof id === "string" && validId(id)).slice(0, 64)
      : [];
    return { ...(widthM !== undefined ? { widthM } : {}), ...(heightM !== undefined ? { heightM } : {}), ...(hiddenIds.length ? { hiddenIds } : {}) };
  } catch { return {}; }
}

export function MeasureInput({ value, label, max, onChange, fr, locked, allowZero = false }: {
  value: number | null; label: string; max: number; onChange: (v: number | null) => void; fr: boolean; locked: boolean; allowZero?: boolean;
}) {
  const format = (n: number | null) => n === null ? "" : fr ? String(n).replace(".", ",") : String(n);
  const [draft, setDraft] = useState<string>();
  const input = draft ?? format(value);
  const parsed = /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(input.trim()) ? Number(input.trim().replace(",", ".")) : NaN;
  const n = Number.isFinite(parsed) && parsed <= 10000 && (allowZero ? parsed >= 0 : parsed > 0) ? parsed : null;
  const invalid = allowZero ? (!input.trim() || n === null || n > max) : (!!input.trim() && (n === null || n > max));
  return (
    <label>
      {label}
      <input
        type="text" inputMode="decimal" value={input} disabled={locked} placeholder="—" maxLength={14}
        aria-invalid={invalid} onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => { if (!invalid && draft !== undefined) onChange(n); setDraft(undefined); }}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); if (!invalid) event.currentTarget.blur(); }
          if (event.key === "Escape") { event.stopPropagation(); setDraft(undefined); }
        }}
      />
      {invalid && <span role="alert" className="font-semibold text-[var(--prism-warm)]">{allowZero ? `0–${fmt(max, fr)} m` : `≤ ${fmt(max, fr)} m`}</span>}
    </label>
  );
}

const ROOM_INPUT = "[&_input]:h-9 [@media(pointer:coarse)]:[&_input]:h-11 [@media(max-width:640px)]:[&_input]:h-11 [&_input]:w-14 [&_input]:rounded-lg [&_input]:border [&_input]:border-[var(--line)] [&_input]:bg-[var(--surface)] [&_input]:px-1 [&_input]:text-center [&_input]:text-[12px] [&_input]:text-[var(--fg)]";

interface HeaderProps {
  title: string; uid: string; fr: boolean; locked: boolean; width: number; height: number; summary: string;
  canUndo: boolean; onUndo: () => void; onResize: (next: { widthM?: number; heightM?: number }) => void;
}

export function SpatialHeaderBar({ title, uid, fr, locked, width, height, summary, canUndo, onUndo, onResize }: HeaderProps) {
  return (
    <div className="fm-spatial-head">
      <h2 id={uid}>{title}</h2>
      <span className="fm-spatial-summary tabular-nums" data-testid="spatial-summary">{summary}</span>
      <div className={`inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--surface-alt)] px-1.5 text-[12px] text-[var(--fg-muted)] ${ROOM_INPUT}`}
        data-testid="spatial-room">
        <MeasureInput label={fr ? "Largeur" : "Width"} fr={fr} max={40} locked={locked} value={width}
          onChange={(value) => { if (value !== null) onResize({ widthM: clampRoom(value) }); }} />
        <span aria-hidden="true">×</span>
        <MeasureInput label={fr ? "Profondeur" : "Depth"} fr={fr} max={40} locked={locked} value={height}
          onChange={(value) => { if (value !== null) onResize({ heightM: clampRoom(value) }); }} />
        <span aria-hidden="true" className="pr-0.5">m</span>
      </div>
      <button type="button" className="forma-press" data-testid="spatial-undo" aria-label={fr ? "Annuler dans le plan" : "Undo on plan"}
        disabled={locked || !canUndo} onClick={onUndo}>
        <Undo2 size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** The one add form, reused by the normal rack and the empty room. */
export function SpatialAddItem({ fr, locked, onAdd }: { fr: boolean; locked: boolean; onAdd: (label: string) => void }) {
  const [label, setLabel] = useState("");
  return (
    <form className="fm-spatial-add" onSubmit={(event) => {
      event.preventDefault();
      const clean = label.trim().slice(0, 64);
      if (!clean || locked) return;
      onAdd(clean); setLabel("");
    }}>
      <input type="text" maxLength={64} value={label} onChange={(event) => setLabel(event.currentTarget.value)}
        aria-label={fr ? "Nom du nouvel objet" : "New item name"} placeholder={fr ? "Ajouter un objet…" : "Add item…"} />
      <button type="submit" className="forma-press" disabled={!label.trim() || locked} data-testid="spatial-add">
        <Plus size={14} aria-hidden="true" /><span>{fr ? "Ajouter" : "Add"}</span>
      </button>
    </form>
  );
}
