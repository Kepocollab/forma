export type Item = { id:string; label:string; kind:string; w:number|null; h:number|null };
export type Piece = { x:number; y:number; placed:boolean; w:number|null; h:number|null; group?:string; name?:string };
export type Pieces = Record<string, Piece>;
export type Layout = { pieces: Pieces; selected?:string };

export const validId = (id:string) => /^[a-z0-9_-]{1,64}$/i.test(id) && !Object.hasOwn(Object.prototype,id);
export const size = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 10000 ? n : null;
const clamp = (n:number, min:number, max:number) => min > max ? (min + max)/2 : Math.max(min, Math.min(max, n));

export function readLayout(raw:string): Layout {
  const clean:Layout = {pieces:{}};
  try {
    const source = JSON.parse(raw) as Layout;
    if (source?.selected && typeof source.selected === "string" && validId(source.selected)) clean.selected = source.selected;
    for (const [id,item] of Object.entries(source?.pieces ?? {}).slice(0,64)) {
      if (!validId(id) || !item || !Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
      const {x,y,w,h,group,name} = item;
      clean.pieces[id] = {x, y, placed:item.placed === true, w:size(w), h:size(h),
        group:typeof group === "string" && validId(group) ? group : undefined,
        name:typeof name === "string" ? name.trim().slice(0,64) : undefined};
    }
  } catch { /* An empty board has no placements. */ }
  return clean;
}

// Number the movable cards independently of the furniture included in a prompt.
export const isFitting = (kind:string) => ["wall","fixture","zone"].includes(kind);
export const byKind = (a:Item,b:Item) => Number(isFitting(a.kind))-Number(isFitting(b.kind));

// Staging slots are not measurements. An unknown dimension stays unknown until entered.
export function staged(items: Item[], saved: Pieces, width:number, height:number): Pieces {
  const pieces:Pieces = {};
  const cols = Math.max(1, Math.min(items.length, Math.ceil(Math.sqrt(items.length * clamp(width/height,.5,2)))));
  const rows = Math.ceil(items.length/cols);
  [...items].sort(byKind).forEach((item,i) => {
    const old = saved[item.id];
    const w=old ? old.w : size(item.w), h=old ? old.h : size(item.h);
    const x=old?.x ?? ((i%cols + .5)/cols)*width, y=old?.y ?? ((Math.floor(i/cols)+.5)/rows)*height;
    pieces[item.id] = { ...old, x:clamp(x,(w??0)/2,width-(w??0)/2), y:clamp(y,(h??0)/2,height-(h??0)/2),
      w,h,placed:old?.placed ?? false };
  });
  return pieces;
}
export const siblings = (pieces:Pieces, id:string) => Object.keys(pieces).filter(key =>
  id === key || (pieces[id]?.group && pieces[id]?.group === pieces[key]?.group));

// One translation for a whole selection, clamped to the most restrictive edge.
export function movePiece(pieces:Pieces, id:string, x:number, y:number, width:number, height:number): Pieces {
  const origin=pieces[id];
  if (!origin || !Number.isFinite(x) || !Number.isFinite(y)) return pieces;
  const ids=siblings(pieces,id);
  const group=ids.map(key => pieces[key]!);
  const dx=clamp(x-origin.x,Math.max(...group.map(q=>(q.w??0)/2-q.x)),Math.min(...group.map(q=>width-(q.w??0)/2-q.x)));
  const dy=clamp(y-origin.y,Math.max(...group.map(q=>(q.h??0)/2-q.y)),Math.min(...group.map(q=>height-(q.h??0)/2-q.y)));
  const updated={...pieces};
  for (const key of ids) {
    const q=pieces[key]!;
    updated[key] = {...q, x:q.x+dx, y:q.y+dy, placed:true};
  }
  return updated;
}

export function collisions(pieces:Pieces): [string,string][] {
  const ids=Object.keys(pieces).filter(key => pieces[key]?.placed && pieces[key]?.w && pieces[key]?.h);
  const clashes: [string,string][] = [];
  ids.forEach((id,i) => {
    const a=pieces[id]!;
    for (const other of ids.slice(i+1)) {
      const b=pieces[other]!;
      if (Math.abs(a.x-b.x)*2 + 1e-8 < a.w!+b.w! && Math.abs(a.y-b.y)*2 + 1e-8 < a.h!+b.h!) clashes.push([id,other]);
    }
  });
  return clashes;
}

export function groupPieces(pieces:Pieces, id:string, partner?:string) {
  if (partner === id) return pieces;
  const keys = new Set([...siblings(pieces,id), ...(partner ? siblings(pieces,partner) : [])]);
  return Object.fromEntries(Object.entries(pieces).map(([key,q]) =>
    [key, keys.has(key) ? { ...q, group:partner ? id : undefined } : q]));
}
