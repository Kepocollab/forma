export type Item = { id: string; label: string; kind: string; w: number | null; h: number | null };
export type Piece = {
  x: number;
  y: number;
  placed: boolean;
  w: number | null;
  h: number | null;
  rot?: number;
  group?: string;
  name?: string;
};
export type Pieces = Record<string, Piece>;
export type Layout = { pieces: Pieces; selected?: string };

export const validId = (id: string) => /^[a-z0-9_-]{1,64}$/i.test(id) && !Object.hasOwn(Object.prototype, id);
export const size = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 10000 ? n : null);
const clamp = (n: number, min: number, max: number) => (min > max ? (min + max) / 2 : Math.max(min, Math.min(max, n)));

export function normalizeRot(n: unknown): number | undefined {
  if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
  return Math.round((((n % 360) + 360) % 360) * 10) / 10;
}

/** Axis-aligned bounding footprint for a rotated piece. */
export function effectiveFootprint(w: number | null, h: number | null, rot = 0): { w: number | null; h: number | null } {
  if (w === null || h === null) return { w, h };
  const deg = ((rot % 360) + 360) % 360;
  if (deg === 0 || deg === 180) return { w, h };
  if (deg === 90 || deg === 270) return { w: h, h: w };
  const rad = (deg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return { w: w * c + h * s, h: w * s + h * c };
}

export function pieceHalfExtents(p: Pick<Piece, "w" | "h" | "rot">): { hw: number; hh: number } {
  const eff = effectiveFootprint(p.w, p.h, p.rot ?? 0);
  return { hw: (eff.w ?? 0) / 2, hh: (eff.h ?? 0) / 2 };
}

export function readLayout(raw: string): Layout {
  const clean: Layout = { pieces: {} };
  try {
    const source = JSON.parse(raw) as Layout;
    if (source?.selected && typeof source.selected === "string" && validId(source.selected)) clean.selected = source.selected;
    for (const [id, item] of Object.entries(source?.pieces ?? {}).slice(0, 64)) {
      if (!validId(id) || !item || !Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
      const { x, y, w, h, rot, group, name } = item;
      const angle = normalizeRot(rot);
      clean.pieces[id] = {
        x,
        y,
        placed: item.placed === true,
        w: size(w),
        h: size(h),
        ...(angle !== undefined ? { rot: angle } : {}),
        group: typeof group === "string" && validId(group) ? group : undefined,
        name: typeof name === "string" ? name.trim().slice(0, 64) : undefined,
      };
    }
  } catch { /* An empty board has no placements. */ }
  return clean;
}

// Number the movable cards independently of the furniture included in a prompt.
export const isFitting = (kind: string) => ["wall", "fixture", "zone"].includes(kind);
export const byKind = (a: Item, b: Item) => Number(isFitting(a.kind)) - Number(isFitting(b.kind));

// Staging slots are not measurements. An unknown dimension stays unknown until entered.
export function staged(items: Item[], saved: Pieces, width: number, height: number): Pieces {
  const pieces: Pieces = {};
  const cols = Math.max(1, Math.min(items.length, Math.ceil(Math.sqrt(items.length * clamp(width / height, 0.5, 2)))));
  const rows = Math.ceil(items.length / cols);
  [...items].sort(byKind).forEach((item, i) => {
    const old = saved[item.id];
    const w = old ? old.w : size(item.w), h = old ? old.h : size(item.h);
    const angle = old?.rot !== undefined ? normalizeRot(old.rot) : undefined;
    const { hw, hh } = pieceHalfExtents({ w, h, rot: angle });
    const x = old?.x ?? ((i % cols + 0.5) / cols) * width;
    const y = old?.y ?? ((Math.floor(i / cols) + 0.5) / rows) * height;
    pieces[item.id] = {
      ...old,
      ...(angle !== undefined ? { rot: angle } : {}),
      x: clamp(x, hw, width - hw),
      y: clamp(y, hh, height - hh),
      w,
      h,
      placed: old?.placed ?? false,
    };
  });
  return pieces;
}

export const siblings = (pieces: Pieces, id: string) =>
  Object.keys(pieces).filter((key) => id === key || (pieces[id]?.group && pieces[id]?.group === pieces[key]?.group));

// One translation for a whole selection, clamped to the most restrictive edge.
export function movePiece(pieces: Pieces, id: string, x: number, y: number, width: number, height: number): Pieces {
  const origin = pieces[id];
  if (!origin || !Number.isFinite(x) || !Number.isFinite(y)) return pieces;
  const ids = siblings(pieces, id);
  const group = ids.map((key) => pieces[key]!);
  const dx = clamp(
    x - origin.x,
    Math.max(...group.map((q) => pieceHalfExtents(q).hw - q.x)),
    Math.min(...group.map((q) => width - pieceHalfExtents(q).hw - q.x)),
  );
  const dy = clamp(
    y - origin.y,
    Math.max(...group.map((q) => pieceHalfExtents(q).hh - q.y)),
    Math.min(...group.map((q) => height - pieceHalfExtents(q).hh - q.y)),
  );
  const updated = { ...pieces };
  for (const key of ids) {
    const q = pieces[key]!;
    updated[key] = { ...q, x: q.x + dx, y: q.y + dy, placed: true };
  }
  return updated;
}

/** Rotate a measured piece to an absolute angle (deg) and clamp its rotated footprint within the room. */
export function rotatePiece(pieces: Pieces, id: string, nextRot: number, width: number, height: number): Pieces {
  const origin = pieces[id];
  const rot = normalizeRot(nextRot);
  if (!origin || rot === undefined) return pieces;
  const nextPiece: Piece = { ...origin, rot };
  const { hw, hh } = pieceHalfExtents(nextPiece);
  return {
    ...pieces,
    [id]: { ...nextPiece, x: clamp(origin.x, hw, width - hw), y: clamp(origin.y, hh, height - hh) },
  };
}

function obbOverlap(a: Piece, b: Piece): boolean {
  const ra = ((a.rot ?? 0) * Math.PI) / 180;
  const rb = ((b.rot ?? 0) * Math.PI) / 180;
  const ax: [number, number] = [Math.cos(ra), Math.sin(ra)];
  const ay: [number, number] = [-Math.sin(ra), Math.cos(ra)];
  const bx: [number, number] = [Math.cos(rb), Math.sin(rb)];
  const by: [number, number] = [-Math.sin(rb), Math.cos(rb)];
  const ahw = a.w! / 2, ahh = a.h! / 2, bhw = b.w! / 2, bhh = b.h! / 2;
  const dx = b.x - a.x, dy = b.y - a.y;
  for (const [lx, ly] of [ax, ay, bx, by]) {
    const dist = Math.abs(dx * lx + dy * ly);
    const projA = ahw * Math.abs(ax[0] * lx + ax[1] * ly) + ahh * Math.abs(ay[0] * lx + ay[1] * ly);
    const projB = bhw * Math.abs(bx[0] * lx + bx[1] * ly) + bhh * Math.abs(by[0] * lx + by[1] * ly);
    if (dist + 1e-8 >= projA + projB) return false;
  }
  return true;
}

export function piecesOverlap(a: Piece, b: Piece): boolean {
  if (!a.w || !a.h || !b.w || !b.h) return false;
  const ra = (normalizeRot(a.rot) ?? 0) % 90;
  const rb = (normalizeRot(b.rot) ?? 0) % 90;
  if (ra < 1e-4 && rb < 1e-4) {
    const ea = pieceHalfExtents(a), eb = pieceHalfExtents(b);
    return Math.abs(a.x - b.x) + 1e-8 < ea.hw + eb.hw && Math.abs(a.y - b.y) + 1e-8 < ea.hh + eb.hh;
  }
  return obbOverlap(a, b);
}

export function collisions(pieces: Pieces): [string, string][] {
  const ids = Object.keys(pieces).filter((key) => pieces[key]?.placed && pieces[key]?.w && pieces[key]?.h);
  const clashes: [string, string][] = [];
  ids.forEach((id, i) => {
    const a = pieces[id]!;
    for (const other of ids.slice(i + 1)) {
      if (piecesOverlap(a, pieces[other]!)) clashes.push([id, other]);
    }
  });
  return clashes;
}

export function groupPieces(pieces: Pieces, id: string, partner?: string) {
  if (partner === id) return pieces;
  const keys = new Set([...siblings(pieces, id), ...(partner ? siblings(pieces, partner) : [])]);
  return Object.fromEntries(
    Object.entries(pieces).map(([key, q]) => [key, keys.has(key) ? { ...q, group: partner ? id : undefined } : q]),
  );
}
