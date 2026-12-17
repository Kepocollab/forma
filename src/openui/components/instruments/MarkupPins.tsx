import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { X } from "lucide-react";
import type { Mark } from "./imageMarkupState";
import { markPercent, overlappingPins, pinGeometry, type PhotoSize, type Position } from "./markupPositions";

type Props = {
  img: string;
  marks: readonly Mark[];
  active: number;
  locked: boolean;
  fr: boolean;
  select: (index: number) => void;
  add: (x: number, y: number) => void;
  update: (index: number, x: number, y: number) => void;
};
type Picker = { seed: number; chosen: number | null };
type Grip = { index: number; pointer: number; x: number; y: number; at: Position; rect: DOMRect };
type FocusTarget = { role: "picker" | "pin" | "pile"; index: number };
const arrows = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];

function placement(point: Position, size: PhotoSize): CSSProperties {
  const { offset } = pinGeometry(point, size);
  return {
    left: point.x + "%", top: point.y + "%",
    "--pin-offset-x": offset.x + "px", "--pin-offset-y": offset.y + "px",
  } as CSSProperties;
}

export function MarkupPins({ img, marks, active, locked, fr, select, add, update }: Props) {
  const plane = useRef<HTMLDivElement | null>(null);
  const chooser = useRef<HTMLDivElement | null>(null);
  const focusAfter = useRef<FocusTarget | null>(null);
  const grip = useRef<Grip | null>(null);
  const prevPins = useRef(new Map<string, { relX: number; relY: number }>());
  const pinAnims = useRef(new Map<string, Animation>());
  const id = useId();
  const [size, setSize] = useState<PhotoSize>({ width: 0, height: 0 });
  const [picker, setPicker] = useState<Picker | null>(null);
  const [draft, setDraft] = useState<{ index: number; point: Position }>();
  useEffect(() => () => { pinAnims.current.forEach((a) => a.cancel()); pinAnims.current.clear(); }, []);
  useLayoutEffect(() => {
    const area = plane.current;
    if (!area) return;
    const base = area.getBoundingClientRect();
    if (!base.width || !base.height) return;
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    const dragging = Boolean(grip.current || draft);
    const nextMap = new Map<string, { relX: number; relY: number }>();
    const moves: Array<{ key: string; el: HTMLElement; dx: number; dy: number }> = [];
    for (const el of area.querySelectorAll<HTMLElement>("[data-mark-pin]")) {
      const key = el.dataset.markPin;
      if (key === undefined) continue;
      const r = el.getBoundingClientRect();
      const cur = { relX: r.left - base.left, relY: r.top - base.top };
      nextMap.set(key, cur);
      if (reduce || dragging) continue;
      const prev = prevPins.current.get(key);
      if (!prev) continue;
      const dx = prev.relX - cur.relX, dy = prev.relY - cur.relY;
      if (Math.hypot(dx, dy) >= 2) moves.push({ key, el, dx, dy });
    }
    prevPins.current = nextMap;
    for (const { key, el, dx, dy } of moves) {
      if (typeof el.animate !== "function") continue;
      pinAnims.current.get(key)?.cancel();
      try {
        const anim = el.animate([{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }], { duration: 240, easing: "cubic-bezier(0.45, 0, 0.15, 1)" });
        pinAnims.current.set(key, anim);
      } catch { /* Ignore in JSDOM. */ }
    }
  });
  const groups = useMemo(() => overlappingPins(marks, size), [marks, size]);
  const open = picker ? groups.find(group => group.length > 1 && group.includes(picker.seed)) : undefined;
  const chosen = open && picker?.chosen !== null && picker?.chosen !== undefined && open.includes(picker.chosen) ? picker.chosen : null;

  useLayoutEffect(() => {
    const el = plane.current;
    if (!el) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = el;
      setSize(old => old.width === width && old.height === height ? old : { width, height });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [img]);

  useLayoutEffect(() => {
    const wanted = focusAfter.current;
    if (!wanted) return;
    const area = wanted.role === "picker" ? chooser.current : plane.current;
    const trigger = area?.querySelector<HTMLButtonElement>(`[data-mark-${wanted.role}="${wanted.index}"]`);
    if (!trigger) { focusAfter.current = null; return; }
    focusAfter.current = null;
    trigger.focus({ preventScroll: true });
    const r = trigger.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight - 64) trigger.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  useLayoutEffect(() => {
    if (active < 0 || locked) {
      setPicker(null);
      grip.current = null;
      setDraft(undefined);
    }
  }, [active < 0, locked]);

  const title = (i: number) => (fr ? "Repère " : "Mark ") + (i + 1);
  const selectionLabel = (i: number) => title(i) + (marks[i]?.label ? " : " + marks[i]!.label : "");
  const groupTitle = fr ? "Repères proches" : "Nearby marks";

  function openPicker(group: number[]) {
    const first = group[0]!;
    focusAfter.current = { role: "picker", index: first };
    setPicker({ seed: first, chosen: null });
  }
  function choose(index: number) {
    select(index);
    focusAfter.current = { role: "pin", index };
    setPicker({ seed: index, chosen: index });
  }
  function closePicker() {
    const index = open?.[0];
    if (index !== undefined) focusAfter.current = { role: "pile", index };
    setPicker(null);
  }

  function pin(event: MouseEvent<HTMLImageElement>) {
    if (locked) return;
    const r = event.currentTarget.getBoundingClientRect();
    if (!r.width || !r.height) return;
    setPicker(null);
    add((event.clientX-r.left)*100/r.width, (event.clientY-r.top)*100/r.height);
  }
  function begin(event: PointerEvent<HTMLButtonElement>, index: number) {
    const at = marks[index], rect = plane.current?.getBoundingClientRect();
    if (locked || event.button !== 0 || !event.isPrimary || !at || !rect?.width || !rect.height) return;
    select(index);
    event.currentTarget.setPointerCapture(event.pointerId);
    grip.current = { index, pointer: event.pointerId, x: event.clientX, y: event.clientY, at, rect };
  }
  function cancel(event?: PointerEvent<HTMLButtonElement>) {
    if (event && grip.current?.pointer !== event.pointerId) return;
    grip.current = null;
    setDraft(undefined);
  }
  function move(event: PointerEvent<HTMLButtonElement>, end = false) {
    const g = grip.current;
    if (!g || g.pointer !== event.pointerId || locked) return;
    const mark = marks[g.index];
    if (!mark || mark.x !== g.at.x || mark.y !== g.at.y) { cancel(); return; }
    const x = markPercent(g.at.x + (event.clientX - g.x) * 100 / g.rect.width);
    const y = markPercent(g.at.y + (event.clientY - g.y) * 100 / g.rect.height);
    if (!end) { setDraft({ index: g.index, point: { x, y } }); return; }
    if (x !== mark.x || y !== mark.y) {
      setPicker({ seed: g.index, chosen: g.index });
      update(g.index, x, y);
    }
    cancel();
  }
  function key(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "Escape" && (grip.current || open)) {
      event.preventDefault(); event.stopPropagation();
      if (grip.current) cancel();
      else closePicker();
      return;
    }
    const point = marks[index];
    if (!point || locked || !arrows.includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const step = event.shiftKey ? 5 : 1;
    const x = markPercent(point.x + (event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0));
    const y = markPercent(point.y + (event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0));
    if (x === point.x && y === point.y) return;
    select(index);
    setPicker({ seed: index, chosen: index });
    update(index, x, y);
  }

  const displayed = groups.flatMap(group => {
    const i = group[0]!;
    if (group.length === 1) return [{ i, pile: false, group }];
    if (group === open && chosen !== null) return [{ i: chosen, pile: false, group }];
    return [{ i, pile: true, group }];
  });
  const connectors = displayed.flatMap(({ i }) => {
    const point = draft?.index === i ? draft.point : marks[i]!;
    const { anchor, center, offset } = pinGeometry(point, size);
    return Math.hypot(offset.x, offset.y) > 3 ? [{ i, anchor, center }] : [];
  });

  return <div className="fm-image-work">
    <div className="fm-image-plane" ref={plane}>
      <img src={img} alt={fr ? "Image de cet espace" : "This workspace’s image"} onClick={pin} draggable={false}/>
      {connectors.length > 0 && size.width > 0 && size.height > 0 &&
        <svg className="fm-pin-leaders" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true">
          {connectors.map(({ i, anchor, center }) => <g key={i}>
            <path d={`M${anchor.x} ${anchor.y}L${center.x} ${center.y}`} />
            <circle cx={anchor.x} cy={anchor.y} r={3} />
          </g>)}
        </svg>}
      {displayed.map(({ i, pile, group }) => {
        const point = draft?.index === i ? draft.point : marks[i]!;
        if (pile) return <button type="button" className="fm-image-pin fm-image-pile"
          style={placement(point, size)} key={"pile-" + i} data-mark-pile={i}
          aria-expanded={group === open} aria-controls={group === open ? id : undefined}
          aria-label={`${group.length} ${fr ? "repères proches" : "nearby marks"} : ${group.map(n => n + 1).join(", ")}`}
          onClick={() => group === open ? closePicker() : openPicker(group)}>×{group.length}</button>;
        return <button type="button" className="fm-image-pin" key={"pin-" + i}
          style={placement(point, size)} data-mark-pin={i} data-testid={"image-pin-" + i}
          aria-pressed={active === i} aria-label={selectionLabel(i)}
          aria-describedby={group === open && !locked ? id + "-move" : undefined}
          onClick={() => select(i)} onFocus={() => select(i)}
          onPointerDown={e => begin(e, i)} onPointerUp={e => move(e, true)} onPointerMove={e => move(e)}
          onPointerCancel={cancel} onLostPointerCapture={e => move(e, true)} onKeyDown={e => key(e, i)}
          title={(fr ? "Flèches : déplacer" : "Arrow keys: move") + " · " + point.x + "%, " + point.y + "%"}>{i+1}</button>;
      })}
    </div>
    {open && <div className="fm-pin-picker" id={id} role="group" aria-label={groupTitle} ref={chooser}
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closePicker(); } }}>
      <div className="fm-instrument-head">
        <p>{chosen === null ? groupTitle : selectionLabel(chosen)}</p>
        <button type="button" className="fm-plain forma-press" aria-label={fr ? "Fermer le choix des repères" : "Close mark picker"} onClick={closePicker}>
          <X size={16} aria-hidden="true"/>
        </button>
      </div>
      {!locked && <p id={id + "-move"} className="sr-only">
        {fr ? "Flèches pour déplacer ce repère. Échap pour fermer le choix." : "Use arrow keys to move this mark. Escape closes the picker."}
      </p>}
      <div className="fm-pin-options">
        {open.map(index => <button type="button" className="fm-plain forma-press" key={index} data-mark-picker={index}
          aria-pressed={chosen === index}
          aria-label={(fr ? "Choisir le repère " : "Choose mark ") + (index + 1) + (marks[index]?.label ? " : " + marks[index]!.label : "")}
          title={marks[index]?.label || title(index)} onClick={() => choose(index)}>{index+1}</button>)}
      </div>
    </div>}
  </div>;
}

