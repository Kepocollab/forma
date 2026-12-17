import { progressChoices } from "./boardProgress";
import { allPeople, readAssignmentState, readSpec } from "@/composition/assignments";
import { readPlacement, type PlacementPlot } from "@/composition/assignmentReturn";
import { getAssignmentEditWitness } from "@/openui/components/instruments/reviewDeckWitness";
import type { ASTNode } from "@openuidev/lang-core";
import type { SavedWorkspace } from "./workspaceStore";
import { readRefineProgram } from "./refineLists";
import { readPlaces, type PlaceState } from "@/geography/places";
import { miniReviewCard, readReviewDeck } from "@/openui/components/instruments/reviewDeckModel";
import { formatCentsValue } from "@/openui/contextFunctions";
import { budgetStatus, dayStatus, readBudget } from "@/openui/components/instruments/instrumentModel";
import { collisions, isFitting, readLayout, size, staged, validId } from "@/openui/components/instruments/spatialModel";
import type { HomePreview } from "./homePreview";
import { restoredTableSort, sortTableRows } from "@/openui/components/interactive/tableSort";
import { parseMediaBoardState, resolveMediaEntries, type DeclaredMediaItem } from "@/openui/components/instruments/mediaModel";

export type RoomMark = { x:number; y:number; w:number; h:number; active:boolean; placed:boolean; kind:string };
export type ToolPlot =
  | PlacementPlot
  | { type:"sheet"; target:string; key:string; lines:{index:number;name:string;value:string;chosen:boolean}[] }
  | { type:"spatial"; aspect:number; marks: RoomMark[]; door?:string }
  | { type:"amounts"; values:(number|null)[] }
  | { type:"marks"; points:[number,number][] }
  | { type:"places"; target:string; places:PlaceState; fr:boolean };
export type DayEdit = { field:string; value:number; max:number };
export type IndexTool = "room" | "budget" | "measure" | "review" | "map" | "assignments" | "annotation" | "table" | "checklist" | "timeline";
type Facts = Pick<HomePreview, "kind" | "tool" | "primary" | "secondary" | "progress" | "chart" | "dayEdit" | "review" | "reviewTarget">;
export type ReviewTarget = { id:string; field:string; key:string; question:string; answer:string };
type Choice = Facts & {
  id:string; priority:number;
  layout?:string; remainingCents?:number|null; currency?:string;
};
type Program = ReturnType<typeof readRefineProgram>;
const text = (node?:ASTNode) => node?.k === "Str" ? node.v.trim() : "";
const num = (node?:ASTNode) => node?.k === "Num" && Number.isFinite(node.v) ? node.v : undefined;
const list = (node?:ASTNode) => node?.k === "Arr" ? node.els : [];
const rows = (node?:ASTNode) => list(node).map(item => new Map(item.k === "Obj" ? item.entries : []));
const binding = (node?:ASTNode) => node?.k === "StateRef" ? (node.n.startsWith("$") ? node.n : "$" + node.n) : "";

function parse(raw: string):unknown {
  try { return JSON.parse(raw); } catch { return undefined; }
}
function plural(count:number, fr:boolean, one:string, many=one+"s") {
  return count + " " + (count === 1 || (fr && count === 0) ? one : many);
}

/** Build read and write snapshots from the same reachable card definition. */
export function reviewSource(id:string, program:Program, ws:SavedWorkspace) {
  const node=program.get(id)?.node;
  if (node?.k !== "Comp" || node.name !== "ReviewDeck") return;
  const field=binding(node.args[2]);
  const raw=field ? ws.state[field] ?? text(program.get(field)?.node) : text(node.args[2]);
  const value=(n?: ASTNode) => n?.k === "Str" ? n.v : "";
  const pairs=rows(node.args[1]).slice(0,40).map(row=>({
    question:value(row.get("question")),answer:value(row.get("answer")),
  }));
  return { field, raw, pairs };
}

// A view-only sort never rewrites the original order. Resume by the real
// row key, whether the index paints the default or the remembered order.
function tablePreview(id:string, program:Program, fr:boolean, args:ASTNode[], key:string, owner:string): Choice|undefined {
  const refs=list(args[2]), columns=list(args[1]);
  if (!refs.length || refs.length>240 || !columns.length || columns.length>12 || !columns.every(col=>text(col))) return;
  const seen = new Set<string>();
  const entries = [];
  for (const ref of refs) {
    const node=ref.k==="Ref"?program.get(ref.n)?.node:undefined;
    if (node?.k!=="Comp" || node.name!=="TableRow" || node.fn || node.args.slice(2).some(arg=>arg.k!=="Null")) return;
    const rowId=node.args[0]?.k==="Str"?node.args[0].v:"", cells=list(node.args[1]);
    if (!rowId.trim() || seen.has(rowId) || cells.length!==columns.length || !text(cells[0]) || !cells.every(c=>c.k==="Str")) return;
    seen.add(rowId);
    entries.push({name:text(cells[0]),value:text(cells[1]),chosen:rowId===key,
      cells:cells.map(cell=>cell.k==="Str" ? cell.v : "")});
  }
  const names=columns.map(c=>c.k==="Str" ? c.v : "");
  const indexed=sortTableRows(entries,restoredTableSort(owner,id,names),(row,col)=>row.cells[col]??"")
    .map(({name,value,chosen},i)=>({index:i+1,name,value,chosen}));
  const selected=indexed.find(line=>line.chosen);
  const start=selected ? Math.max(0,Math.min(entries.length-3,selected.index-2)) : 0;
  const primary=selected ? selected.name.length>44 ? selected.name.slice(0,43)+"…" : selected.name
    : plural(entries.length,fr,fr?"ligne":"row");
  const secondary=selected ? fr ? "Reprendre à la ligne "+selected.index+" sur "+entries.length
    : "Resume at row "+selected.index+" of "+entries.length : columns.slice(0,2).map(c=>text(c)).join(" · ");
  return {id,priority:36,tool:"table",kind:"other",primary,secondary,
    chart:{type:"sheet",target:id,key:selected?key:"",lines:indexed.slice(start,start+3)}};
}

export function instrument(id: string, program:Program, ws:SavedWorkspace, fr:boolean): Choice | undefined {
  const node = program.get(id)?.node;
  if (node?.k !== "Comp") return;
  const args = node.args;
  const bound = (index:number) => {
    const field = binding(args[index]);
    const initial = program.get(field)?.node;
    return field ? ws.state[field] ?? num(initial) ?? text(initial) : num(args[index]) ?? text(args[index]);
  };
  const raw = (i:number) => String(bound(i) ?? "");
  if (node.name === "DataTable" && !node.fn) return tablePreview(id,program,fr,args,raw(3),ws.id);
  if (node.name === "AssignmentBoard") {
    const spec = readSpec(text(args[0]));
    if (!spec) return;
    const chart=readPlacement(id,spec,raw(1),ws.status!=="locked" && !!getAssignmentEditWitness(ws.code,id));
    if (!chart) return {id,priority:68,tool:"assignments",kind:"other",
      primary:fr?"Placement à vérifier":"Check assignments"};
    const count=allPeople(spec,readAssignmentState(raw(1))).length;
    const placed=chart.groups.reduce((sum,group)=>sum+group.used,0);
    return {id,priority:68,tool:"assignments",kind:"other",chart,
      primary:placed+"/"+Math.max(count,spec.limit)+(fr?" en place":" assigned")};
  }
  if (node.name === "SpatialBoard") {
    const width = size(num(args[1])), height = size(num(args[2]));
    if (!width || !height) return;
    const sourceItems = rows(args[3]).map(row => ({
      id:text(row.get("id")), label:text(row.get("label")), kind:text(row.get("kind")),
      w:size(num(row.get("w"))), h:size(num(row.get("h"))),
    }));
    const items = sourceItems.filter(item => !item.kind.startsWith("door-"));
    const door = sourceItems.find(item => /^door-(north|south|east|west)$/.test(item.kind))?.kind;
    if (!items.length || items.length > 48 || items.some((item,i) => !validId(item.id) || items.findIndex(x=>x.id===item.id)!==i)) return;
    const layout = readLayout(raw(4));
    const pieces = staged(items, layout.pieces, width, height);
    const subjects = items.filter(item => !isFitting(item.kind));
    const movable = subjects.length ? subjects : items;
    const count = movable.filter(item => pieces[item.id]?.placed).length;
    const conflicts = collisions(pieces).length;
    const saved = items.find(item => item.id === layout.selected);
    const selected = saved ?? movable[0];
    const name = selected && (pieces[selected.id]?.name || selected.label);
    const dims = width + " × " + height + " m";
    const mayPlace = !!selected && !pieces[selected.id]?.placed;
    const action = name && mayPlace ? ws.status === "locked" ? name : (fr ? "À placer : " : "To place: ") + name
      : name && saved ? (fr ? "Sélection : " : "Selected: ") + name : dims;
    const highlight = saved ?? (mayPlace ? selected : undefined);
    const placed = count + "/" + movable.length + (fr ? " en place" : " placed");
    const marks = items.map(({id:key,kind}) => {
      const part = pieces[key]!;
      return { x:part.x/width, y:part.y/height, w:(part.w ?? 0)/width, h:(part.h ?? 0)/height,
        active:key === highlight?.id, placed:part.placed, kind };
    });
    return { id, priority:90, tool:"room", kind:"project", layout:raw(4), primary: conflicts ? plural(conflicts,fr,fr ? "conflit" : "conflict")
      : movable.length ? placed : dims, secondary:action,
      chart:{ type:"spatial", aspect:width/height, marks, door } };
  }
  if (node.name === "EnvelopeBoard") {
    const currency = text(args[3]);
    const groups = [...new Set(list(args[2]).map(node=>text(node).slice(0,40)).filter(Boolean))].slice(0,4);
    const entries = rows(args[1]);
    const data = entries.slice(0,24).map(row => ({
      id:text(row.get("id")), amount:num(row.get("amount")) ?? null, group:text(row.get("group")),
    })).filter((item,i,all) => validId(item.id) && groups.includes(item.group) && all.findIndex(e=>e.id===item.id)===i);
    const cap = num(args[6]);
    const state = readBudget(raw(4));
    const { total:sum, remaining:balance, amount } = budgetStatus(data,cap,state);
    const partial = data.length !== entries.length;
    const total = partial ? null : sum;
    const remaining = partial ? null : balance;
    const display = (value:number) => formatCentsValue(value,currency);
    const count = plural(data.length,fr,fr ? "enveloppe" : "envelope");
    const primary = remaining !== null ? display(Math.abs(remaining)) +
      (remaining < 0 ? fr ? " hors budget" : " over budget" : fr ? " disponibles" : " available")
      : total !== null && data.length ? display(total) + (fr ? " engagés" : " committed") : count;
    return { id, priority:75, tool:"budget", kind:"ledger", remainingCents:remaining, currency, primary,
      secondary:total === null ? fr ? "Montant à préciser" : "Missing amount" : count,
      chart:{type:"amounts",values:data.map(amount)} };
  }
  if (node.name === "DayMeasure") {
    const max = Math.min(365,Math.max(1,Math.round(num(args[2]) ?? 30) || 30));
    const source = bound(1);
    const value = typeof source === "number" && Number.isFinite(source) ? Math.min(max,Math.max(0,Math.round(source))) : 0;
    const field = binding(args[1]);
    const steps = dayStatus(rows(args[4]).map(item => ({
      id:text(item.get("id")), label:text(item.get("label")), daysBefore:num(item.get("daysBefore")) ?? -1,
    })),value,raw(5));
    const missed = steps.filter(s => s.late > 0).sort((a,b) => b.late-a.late)[0];
    const secondary = missed ? missed.label + (fr ? " : " + missed.late + " j de retard" : ": " + plural(missed.late,false,"day") + " late")
      : !steps.length ? text(args[0]) : steps.every(s=>s.done) ? fr ? "Tout est terminé" : "All done"
      : fr ? "Aucune étape en retard" : "No overdue steps";
    return { id, priority:missed ? 80 : 30, tool:"measure", kind:"day", primary:value + (fr ? " j" : " d"), secondary,
      ...(field && typeof source === "number" ? { dayEdit:{field,value,max} } : {}),
      chart:{type:"column",ratio:value/max} };
  }
  if (node.name === "ReviewDeck") {
    const source=reviewSource(id,program,ws);
    if (!source) return;
    const { field, raw:stored, pairs }=source;
    const deck=readReviewDeck(pairs,stored);
    const missed=miniReviewCard(pairs,stored);
    const card=missed ?? deck.current;
    const complete=deck.state.review && !deck.state.missed.length;
    return { id, priority:60, tool:"review", kind:"other",
      primary:complete ? fr?"Révision terminée":"Review complete"
        : missed ? missed.remaining+(fr?" à revoir":" to review")
        : plural(deck.cards.length,fr,fr?"carte":"card"),
      ...(card && {review:{front:card.question,back:card.answer}}),
      ...(missed && field && !ws.run && ws.status !== "locked" && {reviewTarget:{id,field,...missed}}),
      chart:{type:"structure",count:deck.cards.length,style:"cards"} };
  }
  if (node.name === "MarkupBoard") {
    const stored = parse(raw(1));
    const points:[number,number][] = [];
    if (Array.isArray(stored)) for (const point of stored.slice(0,24)) {
      if (point && Number.isFinite(point.x) && Number.isFinite(point.y) && point.x>=0 && point.x<=100 && point.y>=0 && point.y<=100) {
        points.push([point.x,point.y]);
      }
    }
    return { id, priority:50, tool:"annotation", kind:"other", primary:plural(points.length,fr,fr ? "repère" : "mark"),
      secondary:text(args[0]), chart:{type:"marks",points} };
  }
  if (node.name === "PlaceBoard") {
    const places = readPlaces(list(args[0]).map(text),raw(2));
    return { id, priority:65, tool:"map", kind:"evidence", primary:plural(places.rows.length,fr,fr ? "lieu" : "place",fr ? "lieux" : "places"),
      secondary:places.rows.slice(0,2).map(p=>p.label).join(" · "), chart:{type:"places",target:id,places,fr} };
  }
  if (node.name === "MediaBoard") {
    const items: DeclaredMediaItem[] = [];
    for (const ref of list(args[1])) {
      const entry = ref.k === "Ref" ? program.get(ref.n)?.node : undefined;
      if (entry?.k !== "Comp" || entry.name !== "MediaItem") continue;
      const itemId = text(entry.args[0]), itemTitle = text(entry.args[1]);
      if (!itemId || !itemTitle) continue;
      items.push({ id: itemId, title: itemTitle, kind: text(entry.args[2]) === "video" ? "video" : "image" });
    }
    const resolved = resolveMediaEntries(items, parseMediaBoardState(raw(2)));
    return {
      id,
      priority: 64,
      kind: "other",
      primary: resolved.length + " " + (fr ? (resolved.length <= 1 ? "média" : "médias") : (resolved.length === 1 ? "media" : "media items")),
      secondary: resolved.slice(0, 2).map((item) => item.title).join(" · ") || text(args[0]),
      chart: { type: "structure", count: resolved.length, style: "lanes" },
    };
  }
}

/** Resolve from reachable statements only. Source order is not a user preference. */
export function composedPreview(ws:SavedWorkspace, fr:boolean, pin:string): (Facts & {pin?:string}) | undefined {
  if (!pin && !/\b(AssignmentBoard|DayMeasure|EnvelopeBoard|MarkupBoard|ReviewDeck|SpatialBoard|PlaceBoard|DataTable|TimelineBoard|ChecklistBoard|MediaBoard)\s*\(/.test(ws.code)) return;
  try {
    const program = readRefineProgram(ws.code);
    const root = program.get("root")?.node;
    const ids = root?.k === "Comp" && root.name === "Surface"
      ? list(root.args[0]).flatMap(arg => arg.k === "Ref" ? [arg.n] : []) : [];
    const choices = ids.map(id=>instrument(id,program,ws,fr)).filter((choice):choice is Choice => !!choice);
    choices.push(...progressChoices(ws,pin,fr,ids));
    choices.sort((a,b)=> b.priority-a.priority || a.id.localeCompare(b.id));
    const lead = choices.find(item=>item.id===pin) ?? choices[0];
    if (!lead || (ids.includes(pin) && lead.id!==pin)) return;
    if (!pin && lead.tool === "table" && /\b(DayPlanner|MonthlyLedger|ProjectPlan|EvidenceGrid|QuoteDecision|ChecklistBoard|TimelineBoard|WeightedMatrix|ProjectionChart|ComparisonBoard)\s*\(/u.test(ws.code)) return;
    // An explicit pin wins. Without one, the priority is a useful summary,
    // not a claim about which tool was last used.
    const { primary, kind, tool, chart, dayEdit, review, reviewTarget,progress } = lead;
    const secondary = lead.secondary && lead.secondary!==primary && lead.secondary!==ws.title ? lead.secondary : "";
    return { primary, kind, tool, chart, secondary, review, reviewTarget,...(progress?{progress}:{}),
      ...((pin === lead.id || choices.length === 1) && ws.status !== "locked" ? { dayEdit } : {}),
      ...(pin === lead.id ? { pin } : {}) };
  } catch { return; } // A half-finished or imported tool can still use the base preview.
}

export function hasNamedSection(ws:SavedWorkspace,id:string) {
  if (!id) return false;
  try {
    const program = readRefineProgram(ws.code);
    const root = program.get("root")?.node;
    return program.has(id) && root?.k === "Comp" && root.name === "Surface" &&
      list(root.args[0]).some(arg=>arg.k === "Ref" && arg.n===id);
  } catch { return false; }
}
