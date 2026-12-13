import { parseExpression, split, tokenize, type ASTNode } from "@openuidev/lang-core";
import { byKind, effectiveFootprint, movePiece, normalizeRot, readLayout, rotatePiece, size, staged, validId, type Item, type Pieces } from "@/openui/components/instruments/spatialModel";
import { cornerTarget, doorSwingBox, findCollisionFreeSpot, nearAnchorCandidates, wallTarget, type DoorSide } from "@/openui/components/instruments/spatialPlacement";

export type SpatialRefineResult =
  | { kind: "state"; changes: Record<string, unknown> }
  | { kind: "error"; message: string };

type BoardContext = { layoutField: string; width: number; height: number; doorKind?: string; items: Item[]; pieces: Pieces; fr: boolean };
const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[’']/g, "'").replace(/œ/g, "oe");
const stripLead = (s: string) => s.replace(/^(?:(?:de|du|des|la|le|les|l'|the|my|your|a|an)\s+)+/i, "").trim();

const ALIAS_GROUPS: readonly string[][] = [
  ["bureau", "desk", "etabli", "workbench"],
  ["canape", "sofa", "divan", "couch"],
  ["lit", "bed"],
  ["table", "tablette"],
  ["chaise", "chair", "fauteuil", "armchair", "tabouret", "stool", "banc", "bench"],
  ["etagere", "bookshelf", "shelf", "bibliotheque"],
  ["armoire", "cabinet", "meuble", "placard", "commode", "wardrobe"],
  ["fenetre", "window", "baie", "vitre"],
  ["porte", "entree", "door", "entrance"],
  ["lampe", "lamp", "luminaire"],
  ["plante", "plant", "pot"],
  ["caisse", "crate", "boite", "box", "carton", "bac", "bin"],
  ["tableau", "painting", "cadre", "frame", "oeuvre", "artwork", "affiche", "poster", "ecran", "tv", "television"],
];

function extractItems(node: ASTNode | undefined, byName: Map<string, ASTNode>): Item[] {
  const arr = node?.k === "Ref" ? byName.get(node.n) : node;
  if (arr?.k !== "Arr") return [];
  const out: Item[] = [];
  for (const el of arr.els) {
    const obj = el.k === "Ref" ? byName.get(el.n) : el;
    if (obj?.k !== "Obj") continue;
    const map = new Map(obj.entries);
    const id = map.get("id"), label = map.get("label"), kind = map.get("kind"), w = map.get("w"), h = map.get("h");
    if (id?.k !== "Str" || label?.k !== "Str" || kind?.k !== "Str" || !validId(id.v)) continue;
    out.push({ id: id.v, label: label.v, kind: kind.v, w: w?.k === "Num" ? size(w.v) : null, h: h?.k === "Num" ? size(h.v) : null });
  }
  return out;
}

function extractSpatialBoard(code: string, liveState?: Readonly<Record<string, unknown>>): BoardContext | null {
  if (!code.includes("SpatialBoard(")) return null;
  try {
    const parsed = new Map<string, ASTNode>(split(tokenize(code)).map((st) => [st.id, parseExpression(st.tokens)]));
    for (const [, node] of parsed) {
      if (node.k !== "Comp" || node.fn || node.name !== "SpatialBoard" || node.args.length < 5) continue;
      const [_, wNode, hNode, itemsNode, stateRef, langNode] = node.args;
      const width = wNode?.k === "Num" ? size(wNode.v) : null, height = hNode?.k === "Num" ? size(hNode.v) : null;
      if (!width || !height || stateRef?.k !== "StateRef") continue;
      const layoutField = stateRef.n.startsWith("$") ? stateRef.n : `$${stateRef.n}`;
      const declaredNode = parsed.get(layoutField);
      const declaredRaw = declaredNode?.k === "Str" ? declaredNode.v : "";
      const liveRaw = liveState && Object.hasOwn(liveState, layoutField) && typeof liveState[layoutField] === "string"
        ? (liveState[layoutField] as string) : declaredRaw;
      const saved = readLayout(liveRaw);
      const rawItems = extractItems(itemsNode, parsed), door = rawItems.find((it) => /^door-(north|south|east|west)$/.test(it.kind));
      const propItems = rawItems.filter((it) => !it.kind.startsWith("door-")), propIds = new Set(propItems.map((it) => it.id));
      const customItems: Item[] = Object.entries(saved.pieces).filter(([id, p]) => !propIds.has(id) && Boolean(p.name))
        .map(([id, p]) => ({ id, label: p.name!, w: p.w, h: p.h, kind: "object" }));
      const items = [...propItems, ...customItems].sort(byKind);
      if (!items.length) continue;
      return { layoutField, width, height, doorKind: door?.kind, items, pieces: staged(items, saved.pieces, width, height), fr: langNode?.k === "Str" ? langNode.v === "fr" : false };
    }
  } catch { /* Ignore malformed snippets. */ }
  return null;
}

function synonymsFor(token: string): string[] {
  const clean = norm(token).replace(/s$/, "");
  return ALIAS_GROUPS.find((grp) => grp.includes(clean) || grp.includes(token)) ?? [clean];
}

function findMatchingItems(query: string, board: BoardContext): Item[] {
  const q = norm(query).replace(/[^a-z0-9\s-]/g, " ").trim();
  if (!q) return [];
  const scored: Array<{ item: Item; score: number }> = [];
  for (const item of board.items) {
    const label = norm(board.pieces[item.id]?.name || item.label), idNorm = norm(item.id);
    let score = 0;
    if (q === label || q === idNorm) score = 100;
    else if (q.includes(label) || (label.length >= 3 && label.includes(q))) score = 80 + label.length;
    else {
      const qWords = q.split(/\s+/).filter((w) => w.length >= 2 && !/^(le|la|les|un|une|des|du|the|my|a|an)$/.test(w));
      const lWords = label.split(/\s+/).filter((w) => w.length >= 2);
      for (const qw of qWords) {
        const syns = synonymsFor(qw);
        if (lWords.some((lw) => lw === qw || lw.replace(/s$/, "") === qw.replace(/s$/, ""))) score += 30;
        else if (lWords.some((lw) => syns.includes(lw.replace(/s$/, "")))) score += 18;
      }
      if (score > 0 && /\b(\d+)\b/.test(q) && q.match(/\b(\d+)\b/)?.[1] === label.match(/\b(\d+)\b/)?.[1]) score += 25;
    }
    if (score > 0) scored.push({ item, score });
  }
  if (!scored.length) return [];
  const top = Math.max(...scored.map((s) => s.score));
  return scored.filter((s) => s.score === top).map((s) => s.item);
}

function resolveSingle(query: string, board: BoardContext): { id: string } | { error: string } {
  const matches = findMatchingItems(stripLead(query), board);
  if (matches.length === 1) return { id: matches[0]!.id };
  if (matches.length > 1) {
    const names = matches.map((m) => board.pieces[m.id]?.name || m.label).join(", ");
    return { error: board.fr ? `Plusieurs objets correspondent (${names}). Précise lequel déplacer.` : `Multiple items match (${names}). Specify which one to move.` };
  }
  return { error: board.fr ? `Objet introuvable sur le plan (« ${query.trim()} »).` : `Could not find item "${query.trim()}" on the floor plan.` };
}

function parseWallSide(clause: string): DoorSide | null {
  if (/\b(?:nord|north|haut|top)\b/.test(clause)) return "north";
  if (/\b(?:sud|south|bas|bottom)\b/.test(clause)) return "south";
  if (/\b(?:ouest|west|gauche|left)\b/.test(clause)) return "west";
  if (/\b(?:est|east|droite|right)\b/.test(clause)) return "east";
  return null;
}

const VERB = "(?:deplace[rz]?|mets|met|mettre|place[rz]?|pousse[rz]?|decale[rz]?|glisse[rz]?|centre[rz]?|centrer|aligne[rz]?|echange[rz]?|interverti[rs]?|pivote[rz]?|tourne[rz]?|move|place|put|push|slide|shift|nudge|drag|cent(?:er|re)|align|swap|exchange|rotate|turn|spin)";
const NOT_SPATIAL = /^(?:renomme[rz]?|rename|budget|devise|currency|supprime[rz]?|remove|delete|export|ajoute[rz]?\s+(?:un|une|a|an)?\s*(?:nouvel|new)?\s*(?:objet|item))\b/i;
const commit = (board: BoardContext, pieces: Pieces, selected: string): SpatialRefineResult => ({
  kind: "state", changes: { [board.layoutField]: JSON.stringify({ pieces, selected }) },
});

/** Deterministic FR/EN spatial intent parser mapping natural-language instructions to $layout JSON updates. */
export function spatialRefine(code: string, instruction: string, liveState?: Readonly<Record<string, unknown>>): SpatialRefineResult | null {
  const t = norm(instruction.trim()).replace(/[.!?]+$/, "").trim();
  if (!t || NOT_SPATIAL.test(t) || !new RegExp(`\\b${VERB}\\b`, "i").test(t)) return null;
  const board = extractSpatialBoard(code, liveState);
  if (!board) return null;

  const swapM = /^(?:echange[rz]?|interverti[rs]?|swap|exchange)\s+(.+?)\s+(?:et|avec|and|with)\s+(.+)$/i.exec(t);
  if (swapM?.[1] && swapM[2]) {
    const a = resolveSingle(swapM[1], board), b = resolveSingle(swapM[2], board);
    if ("error" in a) return { kind: "error", message: a.error };
    if ("error" in b) return { kind: "error", message: b.error };
    if (a.id === b.id) return null;
    const pa = board.pieces[a.id]!, pb = board.pieces[b.id]!;
    return commit(board, movePiece(movePiece(board.pieces, a.id, pb.x, pb.y, board.width, board.height), b.id, pa.x, pa.y, board.width, board.height), a.id);
  }

  const rotM = /^(?:pivote[rz]?|tourne[rz]?|rotate|turn|spin)\s+(.+?)(?:\s+(?:(de|by|a|to)\s+)?(-?\d+(?:[.,]\d+)?)\s*(?:°|deg(?:re(?:e)?s?)?)|\s+(?:a\s+gauche|counterclockwise|antihoraire|left|a\s+droite|clockwise|horaire|right))?$/i.exec(t);
  if (rotM?.[1]) {
    const subject = resolveSingle(rotM[1], board);
    if ("error" in subject) return { kind: "error", message: subject.error };
    const p = board.pieces[subject.id]!;
    const dir = /\b(?:gauche|left|antihoraire|counterclockwise)\b/.test(rotM[0]) ? -90 : 90;
    const rawDeg = rotM[3] ? Number(rotM[3].replace(",", ".")) : dir;
    const targetRot = normalizeRot(rotM[2] === "a" || rotM[2] === "to" ? rawDeg : (p.rot ?? 0) + rawDeg) ?? 90;
    const eff = effectiveFootprint(p.w, p.h, targetRot);
    if ((eff.w ?? 0) > board.width + 1e-6 || (eff.h ?? 0) > board.height + 1e-6) {
      return { kind: "error", message: board.fr ? "Cette rotation dépasse les limites de la pièce." : "Rotating this item exceeds the room boundaries." };
    }
    return commit(board, rotatePiece(board.pieces, subject.id, targetRot, board.width, board.height), subject.id);
  }

  const centerM = /^(?:centre[rz]?|centrer)\s+(.+)$/i.exec(t) ??
    /^(?:deplace[rz]?|mets|met|mettre|place[rz]?|move|place|put)\s+(.+?)\s+(?:au centre|au milieu|in the cent(?:er|re)|in the middle|to the cent(?:er|re))$/i.exec(t);
  if (centerM?.[1]) {
    const subject = resolveSingle(centerM[1], board);
    if ("error" in subject) return { kind: "error", message: subject.error };
    return commit(board, findCollisionFreeSpot(board.pieces, subject.id, board.width / 2, board.height / 2, board.width, board.height, { doorKind: board.doorKind }).pieces, subject.id);
  }

  const shiftDir = "\\b(a\\s+droite|vers\\s+la\\s+droite|right|est|east|a\\s+gauche|vers\\s+la\\s+gauche|left|ouest|west|en\\s+haut|vers\\s+le\\s+haut|up|nord|north|en\\s+bas|vers\\s+le\\s+bas|down|sud|south)\\b";
  const shiftA = new RegExp(`^(?:decale[rz]?|pousse[rz]?|glisse[rz]?|deplace[rz]?|nudge|shift|push|slide|move)\\s+(.+?)\\s+(?:de\\s+|by\\s+)?(\\d+(?:[.,]\\d+)?)\\s*(mm|cm|m(?:et(?:er|re)s?)?)\\s+(?:vers\\s+)?${shiftDir}$`, "i").exec(t);
  const shiftB = new RegExp(`^(?:decale[rz]?|pousse[rz]?|glisse[rz]?|deplace[rz]?|nudge|shift|push|slide|move)\\s+(.+?)\\s+(?:vers\\s+)?${shiftDir}\\s+(?:de\\s+|by\\s+)?(\\d+(?:[.,]\\d+)?)\\s*(mm|cm|m(?:et(?:er|re)s?)?)$`, "i").exec(t);
  if (shiftA || shiftB) {
    const subjRaw = (shiftA ?? shiftB)![1]!, distNum = Number((shiftA ? shiftA[2] : shiftB![3])!.replace(",", "."));
    const unit = shiftA ? shiftA[3] : shiftB![4], dirRaw = shiftA ? shiftA[4]! : shiftB![2]!;
    const meters = distNum / (unit === "cm" ? 100 : unit === "mm" ? 1000 : 1);
    const subject = resolveSingle(subjRaw, board);
    if ("error" in subject) return { kind: "error", message: subject.error };
    const p = board.pieces[subject.id]!, side = parseWallSide(dirRaw);
    const dx = side === "east" ? meters : side === "west" ? -meters : 0, dy = side === "south" ? meters : side === "north" ? -meters : 0;
    return commit(board, movePiece(board.pieces, subject.id, p.x + dx, p.y + dy, board.width, board.height), subject.id);
  }

  const coordM = /^(?:deplace[rz]?|mets|met|mettre|place[rz]?|move|place|put)\s+(.+?)\s+(?:a|en|at|to)\s*\(?\s*(?:x\s*=\s*)?(\d+(?:[.,]\d+)?)\s*m?\s*[,;x×\s]\s*(?:y\s*=\s*)?(\d+(?:[.,]\d+)?)\s*m?\s*\)?$/i.exec(t);
  if (coordM?.[1] && coordM[2] && coordM[3]) {
    const subject = resolveSingle(coordM[1], board);
    if ("error" in subject) return { kind: "error", message: subject.error };
    return commit(board, movePiece(board.pieces, subject.id, Number(coordM[2].replace(",", ".")), Number(coordM[3].replace(",", ".")), board.width, board.height), subject.id);
  }

  const cornerPre = /^(?:deplace[rz]?|mets|met|mettre|place[rz]?|aligne[rz]?|pousse[rz]?|move|place|put|align|push)\s+(.+?)\s+(?:dans\s+le\s+coin(?:\s+d[eu])?|au\s+coin|in(?:to)?\s+(?:the\s+)?)(.+?)\s*(?:corner|coin)?$/i.exec(t);
  if (cornerPre?.[1] && cornerPre[2]) {
    const clause = cornerPre[2];
    const ny = /\b(?:nord|north|haut|top)\b/.test(clause) ? "north" : /\b(?:sud|south|bas|bottom)\b/.test(clause) ? "south" : null;
    const nx = /\b(?:ouest|west|gauche|left)\b/.test(clause) ? "west" : /\b(?:est|east|droite|right)\b/.test(clause) ? "east" : null;
    if (ny && nx) {
      const subject = resolveSingle(cornerPre[1], board);
      if ("error" in subject) return { kind: "error", message: subject.error };
      const target = cornerTarget(ny, nx, board.pieces[subject.id]!, board.width, board.height, 0);
      return commit(board, findCollisionFreeSpot(board.pieces, subject.id, target.x, target.y, board.width, board.height, { doorKind: board.doorKind }).pieces, subject.id);
    }
  }

  const prepM = /^(?:deplace[rz]?|mets|met|mettre|place[rz]?|aligne[rz]?|pousse[rz]?|move|place|put|align|push)\s+(.+?)\s+(?:dans\s+le\s+coin|in(?:to)?\s+the\s+corner|au\s+coin|contre|along|le\s+long\s+(?:du|de\s+la)|against|pres\s+de|a\s+cote\s+de|next\s+to|near|beside|devant|a\s+l'|au|on\s+the|to\s+the|at\s+the)\s+(.+)$/i.exec(t);
  if (prepM?.[1] && prepM[2]) {
    const subject = resolveSingle(prepM[1], board);
    if ("error" in subject) return { kind: "error", message: subject.error };
    const id = subject.id, p = board.pieces[id]!, clause = prepM[2], tight = /\b(?:contre|against|along|le long|coin|corner)\b/i.test(t), gap = tight ? 0 : 0.25;
    const ny = /\b(?:nord|north|haut|top)\b/.test(clause) ? "north" : /\b(?:sud|south|bas|bottom)\b/.test(clause) ? "south" : null;
    const nx = /\b(?:ouest|west|gauche|left)\b/.test(clause) ? "west" : /\b(?:est|east|droite|right)\b/.test(clause) ? "east" : null;
    if (ny && nx) {
      const target = cornerTarget(ny, nx, p, board.width, board.height, gap);
      return commit(board, findCollisionFreeSpot(board.pieces, id, target.x, target.y, board.width, board.height, { doorKind: board.doorKind }).pieces, id);
    }
    if (/\b(?:porte|entree|door|entrance)\b/.test(clause)) {
      const dBox = doorSwingBox(board.doorKind, board.width, board.height);
      if (!dBox) return { kind: "error", message: board.fr ? "Aucune porte n’est définie sur ce plan." : "No entrance door is defined on this floor." };
      return commit(board, findCollisionFreeSpot(board.pieces, id, (dBox.minX + dBox.maxX) / 2, (dBox.minY + dBox.maxY) / 2, board.width, board.height, { doorKind: board.doorKind }).pieces, id);
    }
    const wall = parseWallSide(clause);
    if (wall && /\b(?:mur|paroi|wall|side|cote|bord)\b/i.test(clause) || (wall && /^(?:mur|wall|nord|sud|est|ouest|north|south|east|west)\b/i.test(stripLead(clause)))) {
      const wTarget = wallTarget(wall, p, board.width, board.height, gap, p.placed ? p.x : board.width / 2, p.placed ? p.y : board.height / 2);
      return commit(board, findCollisionFreeSpot(board.pieces, id, wTarget.x, wTarget.y, board.width, board.height, {
        doorKind: board.doorKind, lockAxis: wTarget.lockAxis, lockValue: wTarget.lockAxis === "y" ? wTarget.y : wTarget.x,
      }).pieces, id);
    }
    const candidates = findMatchingItems(stripLead(clause), board).filter((item) => item.id !== id);
    if (!candidates.length) {
      return { kind: "error", message: board.fr ? `Impossible de situer « ${stripLead(clause)} » sur le plan. Ajoute-le ou indique un mur (nord, sud, est, ouest).` : `Cannot locate "${stripLead(clause)}" on the plan. Add it or specify a wall (north, south, east, west).` };
    }
    const anchor = candidates[0]!, anchorPiece = board.pieces[anchor.id]!;
    if (!anchorPiece.placed) {
      const anchorName = anchorPiece.name || anchor.label;
      return { kind: "error", message: board.fr ? `Place d’abord « ${anchorName} » sur le plan.` : `Place "${anchorName}" on the floor first.` };
    }
    const spots = nearAnchorCandidates(anchorPiece, p, board.width, board.height, tight ? 0.04 : 0.25);
    for (const spot of spots) {
      const sol = findCollisionFreeSpot(board.pieces, id, spot.x, spot.y, board.width, board.height, { doorKind: board.doorKind });
      if (sol.collisionFree && !sol.shifted) return commit(board, sol.pieces, id);
    }
    return commit(board, findCollisionFreeSpot(board.pieces, id, spots[0]!.x, spots[0]!.y, board.width, board.height, { doorKind: board.doorKind }).pieces, id);
  }
  return null;
}
