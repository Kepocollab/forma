import { walkAST, type ASTNode } from "@openuidev/lang-core";
import { parseAssignmentIntent } from "@/composition/program";
import { readPlaceRequest } from "@/geography/program";
import { assignmentSpec, instrumentBindingCounts, matchesAssignment, stateField as field, type InstrumentCall as Call } from "./instrumentContract";
import { readToolSpec } from "@/composition/instruments";
import { plain } from "@/composition/spatialIntent";
import { readRefineProgram } from "./refineLists";
import { asksForVerticalDays, MISSING_DAY_MEASURE } from "./verticalIntent";

type Program = ReturnType<typeof readRefineProgram>;
type Props = Record<string, string | number | null | undefined>;

export function requestedGestures(prompt:string) {
  const request = readToolSpec(prompt);
  const spec = request && !("issue" in request) ? request : null;
  const vertical = !!spec?.timing || asksForVerticalDays(prompt);
  const assignment = parseAssignmentIntent(prompt);
  const location = readPlaceRequest(prompt);
  // A direct "Where is Bristol?" can use the local map, but only an explicit
  // map request requires it from the model. Ambiguous questions remain open.
  const places = location?.explicit ? location : null;
  if (!spec && !vertical && !assignment && !places) return null;
  return { spec, vertical, assignment, places };
}

/** Follow actual references from root, not component names in labels or orphaned nodes. */
export function visibleInstruments(code:string) {
  const program = readRefineProgram(code);
  const calls:Call[] = [];
  const seen = new Set<string>();
  function visit(id:string) {
    const statement = program.get(id);
    if (!statement || seen.has(id)) return;
    seen.add(id);
    walkAST(statement.node,node=>{
      if (node.k === "Ref") visit(node.n);
      if (node.k === "Comp" && !node.fn) calls.push(node);
    });
  }
  visit("root");
  return {program,calls};
}

function primitive(node?:ASTNode) {
  if (node?.k === "Null") return null;
  if (node?.k === "Num" || node?.k === "Str") return node.v;
}

function records(node?:ASTNode):Props[] {
  if (node?.k !== "Arr") return [];
  return node.els.flatMap(item=>item.k==="Obj" ? [
    Object.fromEntries(item.entries.map(([k,v])=>[k,primitive(v)])),
  ] : []);
}

function matches(rows:Props[], expected:Props[], keys:string[]) {
  if (rows.length!==expected.length) return false;
  const ids = new Set<string>();
  const rest = expected.slice();
  for (const row of rows) {
    if (typeof row.id!=="string" || !/^[a-zA-Z0-9_-]{1,32}$/.test(row.id) || ids.has(row.id) || Object.hasOwn(Object.prototype,row.id)) return false;
    ids.add(row.id);
    const match = rest.findIndex(item=>keys.every(key=>{
      if (item[key]===null && !Object.hasOwn(row,key)) return true;
      const a = row[key], b = item[key];
      return typeof a==="string" && typeof b==="string" ? plain(a.trim())===plain(b.trim()) : a===b;
    }));
    if (match<0) return false;
    rest.splice(match,1);
  }
  return !rest.length;
}

export function dayBinding(program:Program, call:Call) {
  if (call.name!=="DayMeasure") return null;
  const name = field(call.args[1]);
  const initial = primitive(program.get(name)?.node);
  const max = primitive(call.args[2]);
  if (!name || typeof initial!=="number" || typeof max!=="number" || !Number.isInteger(max) ||
    !Number.isInteger(initial) || initial<0 || initial>max || max<=0 || max>365) return null;
  return {name,max,initial};
}

function writable(program:Program,arg?:ASTNode) {
  const name=field(arg);
  const initial=program.get(name)?.node;
  return name!=="" && initial?.k==="Str" && ["","{}","[]"].includes(initial.v.trim());
}

/** An early spatial preview is useful; an incompatible substitute never is.
 * The final check requires all requested views, exact input values and writable state. */
export function validateGestures(request:ReturnType<typeof requestedGestures>, code:string, partial=false):string[] {
  if (!request && !/\b(?:SpatialBoard|EnvelopeBoard|DayMeasure|ReviewDeck|MarkupBoard|PlaceBoard|AssignmentBoard)\s*\(/.test(code)) return [];
  const {program,calls}=visibleInstruments(code);
  const reused = [...instrumentBindingCounts(calls)].filter(([, count]) => count > 1).map(([field]) => field);
  const errors = reused.length ? ["intent: Give each instrument a separate editable state binding; never share " + reused.join(", ") + "."] : [];
  if (!request) return errors;
  const {spec,vertical,assignment,places}=request;
  const room=spec?.room, budget=spec?.budget, timing=spec?.timing;
  const first=calls.find(c=>!["Surface","SurfaceHeader","ControlPanel","SectionGrid"].includes(c.name));
  const spatial=calls.find(c=>c.name==="SpatialBoard");
  if (room && (!spatial || first?.name!=="SpatialBoard" || !writable(program,spatial.args[4]) ||
    primitive(spatial.args[1])!==room.width || primitive(spatial.args[2])!==room.height ||
    !matches(records(spatial.args[3]),room.items,["kind","w","h"]))) {
    errors.push("intent: Make SpatialBoard the first working surface, not a MarkupBoard. Use supplied dimensions in metres and items (kind, w and h as given; null if missing), unique ids and a fresh string $layout.");
  }
  const bills=calls.find(c=>c.name==="EnvelopeBoard");
  if (budget && (!partial || !room || bills)) {
    const groups=bills?.args[2], values=groups?.k==="Arr" ? groups.els.map(primitive) : [];
    if (!bills || !writable(program,bills.args[4]) || primitive(bills.args[6])!==budget.limit ||
        primitive(bills.args[3])!==budget.currency || !budget.groups.every(g=>values.includes(g)) ||
        !matches(records(bills.args[1]),budget.entries,["label","amount","group"]))
      errors.push("intent: Use EnvelopeBoard with the exact spending labels, amounts and groups, a separate $state string and the given numeric limit as seventh argument. Do not invent payments.");
  }
  const day=calls.find(c=>c.name==="DayMeasure");
  if (vertical && (!partial || !(room || budget) || day)) {
    const control=day && dayBinding(program,day);
    if (!control || (timing && control.initial!==timing.days)) errors.push(MISSING_DAY_MEASURE);
    if (timing?.milestones.length && (!day || !writable(program,day.args[5]) ||
        !matches(records(day.args[4]),timing.milestones,["label","daysBefore"])))
      errors.push("intent: Put the stated milestones (id, label, daysBefore) INSIDE DayMeasure as fifth argument and bind completion to a fresh JSON string $milestones as sixth argument.");
  }
  if (spec?.cards) {
    const cards=spec.cards;
    if (!calls.some(c=>{
      if (c.name!=="ReviewDeck" || !writable(program,c.args[2])) return false;
      const rows=records(c.args[1]);
      return rows.length===cards.length && cards.every(({question,answer},i)=>
        rows[i]?.question===question && rows[i]?.answer===answer);
    })) errors.push("intent: Supply a writable ReviewDeck with the provided question and answer pairs in order.");
  }
  if (spec?.image && !calls.some(c=>c.name==="MarkupBoard" && writable(program,c.args[1])))
    errors.push("intent: For a user-chosen image, supply a writable MarkupBoard.");
  if (assignment) {
    const matched = calls.some(call => {
      if (call.name !== "AssignmentBoard" || !writable(program, call.args[1])) return false;
      const actual = assignmentSpec(call.args[0]);
      return actual !== null && matchesAssignment(assignment, actual);
    });
    if (!matched) errors.push("intent: Use a writable AssignmentBoard with the supplied people, group capacities and together/apart constraints.");
  }
  if (places) {
    const position = calls.findIndex(call => {
      if (call.name !== "PlaceBoard" || !writable(program, call.args[2])) return false;
      const labels = call.args[0]?.k === "Arr" ? call.args[0].els.map(primitive) : null;
      return labels !== null && labels.length === places.names.length && places.names.every((name, i) => name === labels[i]);
    });
    if (position < 0) errors.push("intent: Use a writable PlaceBoard with the supplied location labels in order; do not invent coordinates.");
    else if (!places.chartFirst && calls.slice(0, position).some(call => call.name === "ProjectionChart" || call.name === "SparkBar")) {
      errors.push("intent: Put the requested PlaceBoard before any secondary chart.");
    }
  }
  if (!partial && [room,budget,vertical,spec?.cards,spec?.image,assignment,places].filter(Boolean).length>1) {
    const children=program.get("root")?.lists.get(0)??[];
    const direct=new Set(children.map(id=>program.get(id)?.node));
    const instruments=["SpatialBoard","EnvelopeBoard","DayMeasure","ReviewDeck","MarkupBoard","AssignmentBoard","PlaceBoard"];
    if (calls.some(call=>instruments.includes(call.name) && !direct.has(call)))
      errors.push("intent: Declare each requested instrument separately, by name, directly inside the root Surface list so every view can be pinned and reopened.");
  }
  return errors;
}
