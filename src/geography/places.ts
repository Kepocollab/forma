import type { GeoSource, PointFeature } from "./geojson";

// This is the entire persisted state. Neither coordinates nor a verification flag are writable through OpenUI.
export interface Place { id: string; label: string; revision: number }
export interface PlaceState { rows: Place[]; selected: string; next: number }
export const MAX_PLACES = 48;
const MAX_LENGTH = 256;
function label(text: unknown) {
  return typeof text === "string" ? text.slice(0, MAX_LENGTH) : "";
}

export function parsePlaceState(raw: unknown): PlaceState | null {
  if (typeof raw === "string" && raw.length <= 64_000 && raw) {
    try {
      const data: unknown = JSON.parse(raw);
      if (data && typeof data === "object" && "rows" in data && Array.isArray(data.rows) && data.rows.length <= MAX_PLACES) {
        const ids = new Set<string>();
        const rows: Place[] = [];
        for (const row of data.rows as unknown[]) {
          if (!row || typeof row !== "object" || !("id" in row) || typeof row.id !== "string"
            || !/^p[1-9]\d{0,7}$/.test(row.id) || ids.has(row.id)) throw new Error("Invalid place");
          ids.add(row.id);
          const revision = "revision" in row && typeof row.revision === "number" && Number.isSafeInteger(row.revision)
            && row.revision >= 0 && row.revision < Number.MAX_SAFE_INTEGER ? row.revision : 0;
          rows.push({ id: row.id, label: label("label" in row ? row.label : ""), revision });
        }
        const selected = "selected" in data && typeof data.selected === "string" && ids.has(data.selected)
          ? data.selected : rows[0]?.id ?? "";
        const sequence = "next" in data && typeof data.next === "number" && Number.isSafeInteger(data.next)
          && data.next < 100_000_000 ? data.next : 1;
        return { rows, selected, next: Math.max(1, sequence, ...rows.map(row => Number(row.id.slice(1)) + 1)) };
      }
    } catch { /* Malformed state cannot confer a geographic claim. */ }
  }
  return null;
}

export function readPlaces(names: unknown, raw: unknown): PlaceState {
  const saved = parsePlaceState(raw);
  if (saved) return saved;
  const clean = Array.isArray(names) ? names.slice(0, MAX_PLACES).map(label).filter(Boolean) : [];
  const rows = clean.map((text, i) => ({ id: "p" + (i + 1), label: text, revision: 0 }));
  return { rows, selected: rows[0]?.id ?? "", next: rows.length + 1 };
}

export function addPlace(state: PlaceState, value: string): PlaceState {
  const clean = label(value).trim();
  if (!clean || state.rows.length >= MAX_PLACES || state.next >= 100_000_000 ||
    state.rows.some(place => placeLabelKey(place.label) === placeLabelKey(clean))) return state;
  const place = { id: "p" + state.next, label: clean, revision: 0 };
  return { rows: [...state.rows, place], selected: place.id, next: state.next + 1 };
}

export function editPlace(state: PlaceState, id: string, value: string): PlaceState {
  const clean = label(value).trim();
  const row = state.rows.find(place => place.id === id);
  if (!row || !clean || clean === row.label || row.revision >= Number.MAX_SAFE_INTEGER - 1 ||
    state.rows.some(place => place.id !== id && placeLabelKey(place.label) === placeLabelKey(clean))) return state;
  return { ...state, rows: state.rows.map(place => place.id === id
    ? { id, label: clean, revision: place.revision + 1 } : place) };
}

export function deletePlace(state: PlaceState, id: string): PlaceState {
  const rows = state.rows.filter(p => p.id !== id);
  return rows.length === state.rows.length ? state : { ...state, rows, selected: state.selected === id ? rows[0]?.id ?? "" : state.selected };
}

export function movePlace(state: PlaceState, id: string, index: number): PlaceState {
  const from = state.rows.findIndex(row => row.id === id);
  if (from < 0 || !Number.isInteger(index) || index < 0 || index >= state.rows.length || index === from) return state;
  const rows = state.rows.slice();
  rows.splice(index, 0, rows.splice(from, 1)[0]!);
  return { ...state, rows, selected: id };
}

export function placeLabelKey(s: string) {
  return s.trim().normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[’‘]/gu, "'").replace(/[\s,]+/gu, " ");
}
function key(s: string) {
  return s.trim().normalize("NFC").toLowerCase().replace(/[\s,]+/gu, " ");
}
export function streetWithoutNumber(s: string) {
  const clean = s.replace(/\b\d{1,2}\s*(?:h\s*(?:\d{2})?|:\d{2}|am|pm)\b/giu, " ");
  const street = /\b(?:rue|route|allée|chemin|quai|avenue|boulevard|road|street|lane)\b/iu.exec(clean);
  return !!street && !/\b\d{1,5}[a-z]?\b/iu.test(clean.slice(0, street.index));
}

export function fullName(p: PointFeature) {
  let full = p.address || p.name;
  for (const part of [p.city, p.country]) {
    if (part && !(" " + key(full)).endsWith(" " + key(part))) full += ", " + part;
  }
  return full;
}

export interface Choice { source: GeoSource; label: string; revision: number; pointId: string }
export interface Resolution {
  status: "unknown" | "ambiguous" | "approximate" | "exact";
  point?: PointFeature;
  choices: PointFeature[];
}

/** No fuzzy geocoding. Only a source feature at the requested precision can create a pin. */
export function resolvePlace(place: Place, source: GeoSource | null, choice?: Choice): Resolution {
  const query = key(place.label);
  const none: Resolution = { status: "unknown", choices: [] };
  if (!source || !query) return none;
  const matches = source.points.filter(p => {
    const aliases = [p.name, p.address, fullName(p)];
    if (p.city) aliases.push([p.name, p.city].join(" "), [p.address || p.name, p.city].join(" "));
    return aliases.some(alias => key(alias) === query);
  });
  if (!matches.length) return none;
  const candidates = matches.filter(p => p.precision !== "approximate"
    && !streetWithoutNumber(p.address || p.name));
  if (choice?.source === source && choice.revision === place.revision && choice.label === place.label) {
    const point = candidates.find(p => p.id === choice.pointId);
    if (point) return { status: "exact", point, choices: [] };
  }
  if (matches.length > 1) return { status: "ambiguous", choices: candidates };
  const only = candidates[0];
  if (!only) return { status: "approximate", choices: [] };
  if (only.precision !== "point" || key(fullName(only)) !== query || streetWithoutNumber(query)) {
    return { status: "ambiguous", choices: candidates };
  }
  return { status: "exact", point: only, choices: [] };
}
