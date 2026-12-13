import { readRefineProgram } from "@/engine/refineLists";
import { addPlace, deletePlace, editPlace, MAX_PLACES, movePlace, parsePlaceState, placeLabelKey, readPlaces, type PlaceState } from "./places";

/** A command only proposes one local value. Failure must not fall through to a provider. */
export type PlaceRefineResult =
  | { kind: "apply"; stateChanges: Record<string, string> }
  | { kind: "clarify"; message: string };

type Lang = "fr" | "en";
type Action = "add" | "remove" | "move" | "replace";
const verbs = new Map<string, Action>([
  ["ajoute", "add"], ["ajouter", "add"], ["add", "add"],
  ["retire", "remove"], ["retirer", "remove"], ["supprime", "remove"], ["remove", "remove"], ["delete", "remove"],
  ["déplace", "move"], ["deplace", "move"], ["déplacer", "move"], ["move", "move"],
  ["remplace", "replace"], ["remplacer", "replace"], ["replace", "replace"],
]);
const messages = {
  instruction: ["Précise un seul lieu à ajouter, retirer, déplacer ou remplacer.", "Name one place to add, remove, move or replace."],
  target: ["Indique le nom complet ou le numéro du lieu dans la liste.", "Use the full name or the place number in the list."],
  position: ["Indique une position dans la liste, ou un autre lieu devant lequel le déplacer.", "Use a list position or name the place to move it before."],
  duplicate: ["Ce lieu est déjà dans la liste. Précise le nom complet s’il s’agit d’un autre lieu.", "This place is already in the list. Use the full name if it is a different place."],
  multiple: ["Plusieurs cartes sont ouvertes ici. Choisis le lieu dans la carte à modifier.", "There is more than one map here. Choose a place on the map you want to edit."],
  unsafe: ["Impossible de modifier cette liste sans toucher à une autre valeur. Utilise la carte.", "This list can't be updated on its own. Edit the place on the map."],
  full: ["La liste est pleine. Retire un lieu avant d’en ajouter un autre.", "This list is full. Remove one place before adding another."],
  unchanged: ["La liste est déjà dans cet état.", "The list already matches that change."],
} as const;

const fieldName = (name: string) => name.startsWith("$") ? name : "$" + name;
const quotePairs: Record<string, string> = { '"': '"', "«": "»", "“": "”" };
const polite = /^(?:please|can you|could you|peux-tu|pouvez-vous)(?:\s*,\s*|\s+)/iu;
const mapSuffix = /\s+(?:sur\s+(?:la|cette)\s+carte|(?:to|from|on)\s+(?:the|this)\s+map)$/iu;
const actionChain = /\b(?:et|and|puis|then)\s+(?:ajoute|retire|déplace|deplace|remplace|add|remove|delete|move|replace)\b/iu;

function unquote(input: string): string {
  const clean = input.trim();
  const end = quotePairs[clean[0] ?? ""];
  if (!end) return clean;
  return clean.length > 1 && clean.endsWith(end) ? clean.slice(1, -1).trim() : "";
}

function entryLabel(input: string): string {
  const value = unquote(input.replace(mapSuffix, ""));
  if (!value || value.length > 256 || /[\r\n;]/u.test(value) ||
    /^(?:it|that|there|this place|ici|là|là-bas|ce lieu|un lieu|a place)$/iu.test(value) ||
    /^[\s\d.,+\-°()[\]]+$/u.test(value)) return "";
  return value;
}

function readTarget(state: PlaceState, input: string) {
  const raw = input.trim();
  const number = /^(?:#\s*|(?:le\s+)?lieu\s+(?:n°\s*)?|(?:the\s+)?place\s+#?)([1-9]\d?)$/iu.exec(raw);
  if (number) return state.rows[Number(number[1]) - 1];
  const wanted = placeLabelKey(unquote(raw));
  if (!wanted) return;
  const matches = state.rows.filter(row => placeLabelKey(row.label) === wanted);
  return matches.length === 1 ? matches[0] : undefined;
}

/** Find exactly one grammatical separator, ignoring literal text between quotes. */
function separate(body: string, separator: RegExp): [string, string, string] | null {
  const outside = body.replace(/"[^"]*"|«[^»]*»|“[^”]*”/gu, quoted => " ".repeat(quoted.length));
  const hits = [...outside.matchAll(separator)];
  const hit = hits[0];
  if (hits.length !== 1 || !hit || hit.index === undefined) return null;
  const before = body.slice(0, hit.index).trim(), after = body.slice(hit.index + hit[0].length).trim();
  return before && after ? [before, after, hit[0].toLowerCase()] : null;
}

function moveRequest(state: PlaceState, body: string): PlaceState | keyof typeof messages {
  const at = /^(.+?)\s+(?:en\s+position\s+|à\s+la\s+position\s+|to\s+(?:position\s+|#))([1-9]\d?)$/iu.exec(body)
    ?? /^(.+?)\s+en\s+([1-9]\d?)(?:re|ère|e|ème)?\s+position$/iu.exec(body);
  if (at) {
    const row = readTarget(state, at[1]!);
    if (!row) return "target";
    const index = Number(at[2]) - 1;
    return index >= state.rows.length ? "position" : movePlace(state, row.id, index);
  }
  const relation = separate(body, /(?<=\s)(?:avant|apr[eè]s|before|after)(?=\s)/giu);
  if (!relation) return "position";
  const [label, anchor, direction] = relation;
  const row = readTarget(state, label), other = readTarget(state, anchor);
  if (!row || !other || row.id === other.id) return "target";
  const from = state.rows.indexOf(row), to = state.rows.indexOf(other);
  const after = direction === "after" || /^apr[eè]s$/iu.test(direction);
  return movePlace(state, row.id, to - Number(from < to) + Number(after));
}

function changePlaces(state: PlaceState, instruction: string): PlaceState | keyof typeof messages {
  const clean = instruction.trim().replace(polite, "").replace(/[.!?\s]+$/u, "").replace(mapSuffix, "");
  const match = /^(\p{L}+)\s+([^\r\n;]+)$/u.exec(clean);
  if (!match || actionChain.test(clean)) return "instruction";
  const action = verbs.get(match[1]!.toLowerCase());
  if (!action) return "instruction";
  const body = match[2]!.trim();
  if (action === "move") return moveRequest(state, body);
  if (action === "remove") {
    const row = readTarget(state, body);
    return row ? deletePlace(state, row.id) : "target";
  }
  const pair = action === "replace" ? separate(body, /(?<=\s)(?:par|with)(?=\s)/giu) : null;
  const target = pair ? readTarget(state, pair[0]) : undefined;
  if (action === "replace" && !target) return "target";
  const label = entryLabel(pair?.[1] ?? body);
  if (!label) return "instruction";
  if (state.rows.some(row => row.id !== target?.id && placeLabelKey(row.label) === placeLabelKey(label))) return "duplicate";
  if (!target && state.rows.length >= MAX_PLACES) return "full";
  if (!target) return addPlace(state, label);
  const next = editPlace(state, target.id, label);
  return next === state ? state : { ...next, selected: target.id };
}

function usesField(node: unknown, field: string): number {
  if (!node || typeof node !== "object") return 0;
  if ("k" in node && node.k === "StateRef" && "n" in node && typeof node.n === "string") {
    return Number(fieldName(node.n) === field);
  }
  return Object.values(node).reduce<number>((count, value) => count + usesField(value, field), 0);
}

/** Finds one reachable PlaceBoard and refuses shared or computed state. Never rewrites OpenUI or coordinates. */
export function refinePlaceBoard(code: string, liveState: Record<string, unknown>, instruction: string): PlaceRefineResult | null {
  if (!/\bPlaceBoard\s*\(/u.test(code)) return null;
  const program = readRefineProgram(code);
  const visited = new Set<string>();
  const maps = [];
  const pending = ["root"];
  while (pending.length) {
    const id = pending.pop()!;
    const current = program.get(id);
    if (!current || visited.has(id)) continue;
    visited.add(id);
    if (current.node.k === "Comp" && current.node.name === "PlaceBoard") maps.push(current.node);
    for (const children of current.lists.values()) pending.push(...children);
  }
  const board = maps[0];
  if (!board) return null;
  const [names, language, locations] = board.args;
  const lang: Lang = language?.k === "Str" && language.v === "fr" ? "fr" : "en";
  const clarify = (what: keyof typeof messages): PlaceRefineResult => ({
    kind: "clarify", message: messages[what][lang === "fr" ? 0 : 1],
  });
  if (maps.length !== 1) return clarify("multiple");
  if (names?.k !== "Arr" || names.els.some(value => value.k !== "Str") || locations?.k !== "StateRef") return clarify("unsafe");
  const field = fieldName(locations.n);
  if ([...program.values()].reduce((count, row) => count + usesField(row.node, field), 0) !== 1) return clarify("unsafe");
  const declared = program.get(field)?.node;
  if (declared?.k !== "Str") return clarify("unsafe");
  const labels = names.els.flatMap(value => value.k === "Str" ? [value.v] : []);
  const current = Object.hasOwn(liveState, field) ? liveState[field] : declared.v;
  const state = current === "" ? readPlaces(labels, "") : parsePlaceState(current);
  if (!state) return clarify("unsafe");
  const result = changePlaces(state, instruction);
  if (typeof result === "string") return clarify(result);
  return result === state ? clarify("unchanged") : { kind: "apply", stateChanges: { [field]: JSON.stringify(result) } };
}
