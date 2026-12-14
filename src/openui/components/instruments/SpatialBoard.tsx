import { useEffect, useId, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { Link2, Unlink, Undo2, LocateFixed, RotateCw, AlertTriangle, Check, Plus, Trash2 } from "lucide-react";
import { useFormaHost } from "../../hostContext";
import { byKind, collisions, effectiveFootprint, groupPieces, isFitting, movePiece, readLayout, rotatePiece, siblings, size, staged, validId, type Piece, type Pieces } from "./spatialModel";
import { SpatialFloor } from "./SpatialFloor";

const entry = z.object({ id: z.string(), label: z.string(), w: z.number().nullable().optional(), h: z.number().nullable().optional(), kind: z.string() });
const fmt = (n: number, fr: boolean) => n.toLocaleString(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 2 });

function MeasureInput({ value, label, max, onChange, fr, locked, allowZero = false }: {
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
      {invalid && <span role="alert">{allowZero ? `0–${fmt(max, fr)} m` : `${fr ? "Maximum " : "Max "}${fmt(max, fr)} m`}</span>}
    </label>
  );
}

export const SpatialBoard = defineComponent({
  name: "SpatialBoard",
  description: "An overhead layout in metres. Drag, group and resize named objects, check clashes for measured footprints. Supply real room widthM and heightM. Each item needs unique id, label, w and h in metres (null if unknown), kind object, wall, fixture, zone or door-south/north/east/west. Bind layout to a fresh JSON string state. Never invent sizes.",
  props: z.object({
    title: z.string(), widthM: z.number(), heightM: z.number(), items: z.array(entry),
    layout: reactive(z.string()), lang: z.enum(["fr", "en"]),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField("layout", props.layout);
    const locked = Boolean(useFormaHost()?.readOnly), uid = useId(), fr = props.lang === "fr";
    const [active, setActive] = useState<string>();
    const [undo, setUndo] = useState<string>();
    const [link, setLink] = useState(false);
    const [preview, setPreview] = useState<{ pieces: Pieces; id: string }>();
    const [rename, setRename] = useState<string>();
    const [newLabel, setNewLabel] = useState("");
    const [touched, setTouched] = useState(false);
    const [proof, setProof] = useState("");
    const width = size(props.widthM), height = size(props.heightM);
    const entries = Array.isArray(props.items) ? props.items.filter((item) => item && typeof item.kind === "string") : [];
    const door = entries.find((item) => /^door-(north|south|east|west)$/.test(item.kind));
    const propItems = entries.filter((item) => !item.kind.startsWith("door-")).map((item) => ({ ...item, w: item.w ?? null, h: item.h ?? null }));
    const propIds = new Set(propItems.map((item) => item.id));
    const saved = readLayout(field.value);
    const customItems = width && height
      ? Object.entries(saved.pieces)
          .filter(([key, piece]) => !propIds.has(key) && Boolean(piece.name))
          .map(([key, piece]) => ({ id: key, label: piece.name!, w: piece.w, h: piece.h, kind: "object" }))
      : [];
    const items = [...propItems, ...customItems].sort(byKind);
    const ids = new Set(items.map((item) => item.id));
    if (!width || !height || !items.length || items.length > 48 || ids.size !== items.length || items.some((item) => !validId(item.id))) {
      return (
        <section className="fm-spatial" {...bindSource?.()}>
          <h2>{props.title}</h2>
          <p role="status">{fr ? "Indique la largeur, la profondeur et le nom des objets à placer." : "Enter the room dimensions and name the items to place."}</p>
        </section>
      );
    }
    const fixed = staged(items, saved.pieces, width, height);
    const draft = preview && items.every((item) => Object.hasOwn(preview.pieces, item.id)) ? preview : undefined;
    const pieces = draft?.pieces ?? fixed;
    const subjects = items.filter((item) => !isFitting(item.kind));
    const countable = subjects.length ? subjects : items;
    const current = items.find((item) => item.id === (draft?.id ?? active ?? saved.selected)) ?? countable[0]!;
    const id = current.id, piece = pieces[id]!, confirmed = fixed[id]!.placed;
    const labelOf = (set: Pieces, key: string) => set[key]?.name || items.find((item) => item.id === key)?.label || key;
    const name = (key: string) => labelOf(pieces, key);
    const placed = countable.filter((item) => fixed[item.id]?.placed).length;
    const fittings = subjects.length ? items.filter((item) => isFitting(item.kind)) : [];
    const fitted = fittings.filter((item) => fixed[item.id]?.placed).length;
    const pairs = collisions(pieces);
    const outside = items.find(({ id: key }) => {
      const p = pieces[key];
      const eff = p ? effectiveFootprint(p.w, p.h, p.rot ?? 0) : null;
      return (eff?.w ?? 0) > width + 1e-6 || (eff?.h ?? 0) > height + 1e-6;
    });
    const combined = siblings(pieces, id);
    function save(next: Pieces, selected = id) {
      if (locked) return;
      const raw = JSON.stringify({ pieces: next, selected });
      if (field.value !== raw) { setUndo(field.value); field.setValue(raw); }
      setActive(selected); setLink(false); setTouched(true);
      const moved = next[selected], who = labelOf(next, selected) || "Plan";
      setProof(collisions(next).length || !moved?.placed ? "" : moved.w && moved.h
        ? `${who} · ${fmt(moved.w, fr)} m × ${fmt(moved.h, fr)} m · ${fr ? "Aucun conflit" : "Clear fit"}`
        : `${who} · ${fr ? "position ajustée · aucun conflit" : "position adjusted · clear fit"}`);
    }
    function edit(changes: Partial<Piece>) {
      const updated = { ...fixed[id]!, ...changes };
      save(staged(items, { ...fixed, [id]: updated }, width!, height!));
    }
    const nextRot = ((piece.rot ?? 0) + 90) % 360;
    const rotSize = effectiveFootprint(piece.w, piece.h, nextRot);
    const canRotate = !locked && Boolean(piece.w && piece.h && (rotSize.w ?? 0) <= width + 1e-6 && (rotSize.h ?? 0) <= height + 1e-6);
    useEffect(() => {
      if (!canRotate || rename !== undefined) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key.toLowerCase() !== "r" || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
        const el = e.target as HTMLElement | null;
        if (el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) return;
        e.preventDefault();
        save(rotatePiece(fixed, id, nextRot, width!, height!));
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    });
    function select(key: string) {
      if (locked) return;
      setRename(undefined);
      if (link && id !== key) save(groupPieces(fixed, id, key));
      else { setLink(false); setActive(key); }
    }
    const warning = pairs[0]
      ? `${fr ? "Chevauchement entre" : "Overlap between"} ${name(pairs[0][0])} ${fr ? "et" : "and"} ${name(pairs[0][1])}${pairs.length > 1 ? ` +${pairs.length - 1}` : ""}`
      : outside ? `${name(outside.id)} ${fr ? "dépasse les limites du plan" : "exceeds the plan boundaries"}` : "";
    const selectedTint = String(Math.max(0, items.findIndex((item) => item.id === id)) % 5);
    const roomArea = width * height;
    const placedArea = items.reduce((sum, item) => {
      const p = pieces[item.id];
      return p?.placed && p.w && p.h ? sum + p.w * p.h : sum;
    }, 0);
    const usedPct = Math.min(100, Math.round((placedArea / roomArea) * 100));
    function addCustomItem() {
      const label = newLabel.trim().slice(0, 64);
      if (!label || locked || items.length >= 48) return;
      let n = 1; while (ids.has(`c${n}`)) n++;
      const newId = `c${n}`;
      save({ ...fixed, [newId]: { x: Math.round((width! / 2) * 100) / 100, y: Math.round((height! / 2) * 100) / 100, placed: false, w: null, h: null, name: label } }, newId);
      setNewLabel("");
    }
    const isCustom = !propIds.has(id);
    function removeCustomItem() {
      if (locked || !isCustom) return;
      const nextPieces = Object.fromEntries(
        Object.entries(fixed).filter(([key]) => key !== id).map(([key, p]) => [key, p.group === id ? { ...p, group: undefined } : p]),
      );
      for (const key of Object.keys(nextPieces)) {
        if (nextPieces[key]?.group && siblings(nextPieces, key).length <= 1) nextPieces[key] = { ...nextPieces[key]!, group: undefined };
      }
      save(nextPieces, items.find((item) => item.id !== id)?.id ?? "");
    }
    return (
      <section className="fm-spatial" data-testid="spatial-board" aria-labelledby={uid} {...bindSource?.()}>
        <div className="fm-spatial-head">
          <h2 id={uid}>{props.title}</h2>
          <span className="fm-spatial-summary tabular-nums" data-testid="spatial-summary">
            {fmt(roomArea, fr)} m² · {usedPct}% {fr ? "placé" : "placed"}
          </span>
          <button
            type="button" className="forma-press" data-testid="spatial-undo" aria-label={fr ? "Annuler dans le plan" : "Undo on plan"}
            disabled={locked || undo === undefined}
            onClick={() => { if (undo !== undefined) field.setValue(undo); setUndo(undefined); setActive(undefined); setLink(false); setRename(undefined); }}
          >
            <Undo2 size={16} aria-hidden="true" />
          </button>
        </div>
        {!locked && (
          <p data-testid="spatial-gesture-hint" aria-hidden={touched || undefined}
            className="motion-safe:transition-opacity motion-safe:duration-200 motion-safe:ease-[var(--ease-morph)]"
            style={{ margin: "0 0 10px", fontSize: 12, lineHeight: 1.45, color: "var(--fg-muted)", opacity: touched ? 0 : 1, pointerEvents: touched ? "none" : undefined }}>
            {fr ? "Glisse un objet pour le placer · Les collisions s'allument en direct · Flèches pour ajuster." : "Drag any piece to place it · Overlaps highlight live · Arrow keys nudge cleanly."}
          </p>
        )}
        <div className="fm-spatial-grid" data-gesture={draft !== undefined}>
          <SpatialFloor
            items={items} width={width} height={height} door={door} current={id} members={combined}
            pieces={pieces} base={fixed} clashes={pairs} fr={fr} locked={locked} link={link}
            select={select} onPreview={setPreview} save={save}
          >
            <div className="fm-rack-label">
              <span className="fm-rack-counts" aria-live="polite" aria-atomic="true">
                <span data-testid="spatial-count">{fr ? "Objets" : "Items"} <b>{placed}/{countable.length}</b></span>
                {fittings.length > 0 && <span>{fr ? "Équipements" : "Fittings"} <b>{fitted}/{fittings.length}</b></span>}
              </span>
              {!locked && items.length < 48 && (
                <form className="fm-spatial-add" onSubmit={(e) => { e.preventDefault(); addCustomItem(); }}>
                  <input
                    type="text" maxLength={64} value={newLabel} onChange={(e) => setNewLabel(e.currentTarget.value)}
                    aria-label={fr ? "Nom du nouvel objet" : "New item name"} placeholder={fr ? "Ajouter un objet…" : "Add item…"}
                  />
                  <button type="submit" className="forma-press" disabled={!newLabel.trim()} data-testid="spatial-add">
                    <Plus size={14} aria-hidden="true" /><span>{fr ? "Ajouter" : "Add"}</span>
                  </button>
                </form>
              )}
            </div>
          </SpatialFloor>
          <div className="fm-spatial-inspector" data-tint={selectedTint}>
            <div className="fm-location">
              <span className="fm-location-state" data-placed={confirmed}>
                {draft ? fr ? "En main" : "Moving" : confirmed ? fr ? "En place" : "Placed" : fr ? "À placer" : "To place"}
              </span>
              <span className="fm-location-coords">
                {fmt(piece.x, fr)} × {fmt(piece.y, fr)} m{piece.rot ? ` · ${Math.round(piece.rot)}°` : ""}
              </span>
            </div>
            <div className="fm-spatial-name">
              <input
                key={id} aria-label={fr ? "Nom de l’objet" : "Object name"} maxLength={64} disabled={locked}
                value={rename ?? name(id)} onChange={(e) => setRename(e.currentTarget.value)}
                onBlur={() => { if (rename?.trim() && rename.trim() !== name(id)) edit({ name: rename.trim() }); setRename(undefined); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } if (e.key === "Escape") { e.stopPropagation(); setRename(undefined); } }}
              />
              <button
                type="button" className="forma-press" disabled={!canRotate}
                aria-label={fr ? "Tourner de 90 degrés" : "Rotate 90 degrees"} title={fr ? "Tourner (R)" : "Rotate (R)"}
                onClick={() => save(rotatePiece(fixed, id, nextRot, width, height))}
              >
                <RotateCw size={17} /><kbd className="fm-keycap">R</kbd>
              </button>
              {!locked && isCustom && (
                <button
                  type="button" className="forma-press fm-spatial-remove" data-testid="spatial-remove"
                  aria-label={fr ? "Supprimer cet objet" : "Remove item"} title={fr ? "Supprimer cet objet" : "Remove item"}
                  onClick={removeCustomItem}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="fm-spatial-actions">
              <button
                type="button" disabled={locked} className="forma-press" data-primary={!confirmed} data-testid="spatial-place"
                onClick={() => confirmed ? edit({ placed: false, group: undefined }) : save(movePiece(fixed, id, piece.x, piece.y, width, height))}
              >
                <LocateFixed size={15} />{confirmed ? fr ? "Retirer du plan" : "Unplace" : fr ? "Placer ici" : "Place here"}
              </button>
              {items.length > 1 && (
                <button
                  type="button" className="forma-press" data-testid="spatial-pair" disabled={locked} aria-pressed={link}
                  onClick={() => combined.length > 1 ? save(groupPieces(fixed, id)) : setLink(!link)}
                >
                  {combined.length > 1 ? <Unlink size={15} /> : <Link2 size={15} />}
                  {combined.length > 1 ? fr ? "Délier" : "Unlink" : link ? fr ? "Annuler" : "Cancel" : fr ? "Lier" : "Link"}
                </button>
              )}
            </div>
            <p className="fm-spatial-status" role="status" aria-live="polite" data-testid="spatial-eval-proof"
              data-warning={!!warning} data-conflicts={pairs.length}
              style={{ display: warning || proof ? "flex" : "none", color: warning ? undefined : "var(--positive)" }}>
              {warning ? <AlertTriangle size={15} aria-hidden="true" /> : proof ? <Check size={15} aria-hidden="true" /> : null}
              <span data-testid="spatial-conflicts" data-conflicts={pairs.length} data-warning={!!warning}>{warning || proof}</span>
            </p>
            <p className="fm-section-label">{fr ? "Position" : "Position"}</p>
            <div className="fm-spatial-sizes" key={`${id}-pos`}>
              <MeasureInput label="X (m)" fr={fr} max={width} allowZero locked={locked} value={Math.round(piece.x * 1000) / 1000}
                onChange={(x) => { if (x !== null) save(movePiece(fixed, id, x, piece.y, width, height)); }} />
              <MeasureInput label="Y (m)" fr={fr} max={height} allowZero locked={locked} value={Math.round(piece.y * 1000) / 1000}
                onChange={(y) => { if (y !== null) save(movePiece(fixed, id, piece.x, y, width, height)); }} />
            </div>
            {piece.w !== null || piece.h !== null ? (
              <>
                <p className="fm-section-label fm-format-note">{fr ? "Dimensions au sol" : "Footprint"}</p>
                <div className="fm-spatial-sizes" key={id}>
                  <MeasureInput label={fr ? "Largeur (m)" : "Width (m)"} fr={fr} max={width} locked={locked} value={piece.w} onChange={(w) => edit({ w })} />
                  <MeasureInput label={fr ? "Profondeur (m)" : "Depth (m)"} fr={fr} max={height} locked={locked} value={piece.h} onChange={(h) => edit({ h })} />
                </div>
              </>
            ) : (
              <details className="fm-spatial-size-disclosure" open key={`${id}-size`}>
                <summary className="fm-size-summary">
                  <span className="fm-section-label">{fr ? "Format non renseigné" : "Size not provided"}</span>
                  {!locked && <span className="fm-size-chip">{fr ? "Définir" : "Set size"}</span>}
                </summary>
                <div className="fm-spatial-sizes" key={id}>
                  <MeasureInput label={fr ? "Largeur (m)" : "Width (m)"} fr={fr} max={width} locked={locked} value={piece.w} onChange={(w) => edit({ w })} />
                  <MeasureInput label={fr ? "Profondeur (m)" : "Depth (m)"} fr={fr} max={height} locked={locked} value={piece.h} onChange={(h) => edit({ h })} />
                </div>
              </details>
            )}
            {(link || combined.length > 1) && (
              <p className="fm-spatial-tip">{link ? (fr ? "Sélectionne le deuxième objet." : "Select a second item.") : combined.map(name).join(" + ")}</p>
            )}
          </div>
        </div>
      </section>
    );
  },
});
