import type { ASTNode } from "@openuidev/lang-core";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { readRefineProgram } from "@/engine/refineLists";
import { instrument } from "@/engine/homePreviewInstruments";
import { dayStatus, readBudget } from "@/openui/components/instruments/instrumentModel";
import { readLayout, validId } from "@/openui/components/instruments/spatialModel";
import { formatCentsValue } from "@/openui/contextFunctions";

type Fact = { label:string; value:string; point?:boolean };
type Budget = { amount:number; currency:string };
const text = (node?:ASTNode) => node?.k === "Str" ? node.v.trim() : "";
const num = (node?:ASTNode) => node?.k === "Num" ? node.v : undefined;
const list = (node?:ASTNode) => node?.k === "Arr" ? node.els : [];
const objects = (node?:ASTNode) => list(node).map(obj => new Map(obj.k === "Obj" ? obj.entries : []));

/** Use the same values as the actual tool, not a truncated string of serialized UI state. */
export function extractInstrumentFacts(ws:SavedWorkspace, fr:boolean) {
  const facts = new Map<string,Fact>();
  const money = new Map<string,Budget>();
  if (!/\b(SpatialBoard|EnvelopeBoard|DayMeasure|ReviewDeck|AssignmentBoard|MarkupBoard|PlaceBoard)\s*\(/.test(ws.code)) {
    return { facts,money };
  }
  try {
    const program = readRefineProgram(ws.code);
    const root = program.get("root")?.node;
    const ids = root?.k === "Comp" && root.name === "Surface"
      ? list(root.args[0]).flatMap(arg => arg.k === "Ref" ? [arg.n] : []) : [];
    for (const id of ids) {
      const node = program.get(id)?.node;
      const tool = instrument(id,program,ws,fr);
      if (!tool || node?.k !== "Comp") continue;
      const args = node.args;
      const raw = (arg?:ASTNode) => {
        if (arg?.k !== "StateRef") return text(arg);
        const key = arg.n.startsWith("$") ? arg.n : "$" + arg.n;
        return String(ws.state[key] ?? text(program.get(key)?.node));
      };
      const title = text(args[0]);
      const key = node.name + ":" + id;
      const add = (suffix:string, label:string, value = "—", point?:boolean) =>
        facts.set(key + ":" + suffix, { label,value,point });
      switch (node.name) {
        case "EnvelopeBoard": {
          if (tool.chart?.type !== "amounts" || !tool.currency) break;
          const values = tool.chart.values, entries = objects(args[1]);
          const groups = [...new Set(list(args[2]).map(x => text(x).slice(0,40)).filter(Boolean))].slice(0,4);
          const moves = readBudget(raw(args[4])).moves;
          const keys = entries.map(e => text(e.get("id")));
          const valid = entries.length > 0 && entries.length <= 24 && new Set(keys).size === keys.length &&
            keys.every(validId) && entries.every(e => groups.includes(text(e.get("group"))));
          if (!valid) break;
          const balance = tool.remainingCents;
          if (typeof balance === "number") {
            money.set(key,{ amount:balance,currency:tool.currency });
          }
          add("total",title || "Budget",tool.primary);
          entries.forEach((e,i) => {
            const item = text(e.get("id")), label = text(e.get("label")), value = values[i];
            const shifted = moves[item];
            const group = shifted && groups.includes(shifted) ? shifted : text(e.get("group"));
            const cost = typeof value === "number" ? formatCentsValue(value,tool.currency) : fr ? "À préciser" : "Unknown";
            add("cost:" + item,label,cost);
            add("group:" + item,label + (fr ? " · groupe" : " · group"),group);
          });
          break;
        }
        case "SpatialBoard": {
          if (tool.chart?.type !== "spatial") break;
          const marks = tool.chart.marks, saved = readLayout(tool.layout ?? "").pieces;
          const width = num(args[1]), height = num(args[2]);
          if (!width || !height) break;
          const metres = (n:number) => n.toLocaleString(fr ? "fr-FR" : "en-US",{ maximumFractionDigits:3 });
          add("area",title || (fr ? "Surface" : "Area"),metres(width) + " × " + metres(height) + " m");
          add("result","Placement",tool.primary);
          objects(args[3]).filter(e => !text(e.get("kind")).startsWith("door-")).forEach((e,i) => {
            const item = text(e.get("id")), label = saved[item]?.name || text(e.get("label"));
            const mark = marks[i];
            if (!mark) return;
            const position = mark.placed
              ? "x " + metres(mark.x * width) + " · y " + metres(mark.y * height) + " m"
              : fr ? "À placer" : "Unplaced";
            add("position:" + item, label, position,mark.placed);
            const dimension = (n:number) => n ? metres(n) : "?";
            if (mark.w || mark.h) add("size:" + item,label + (fr ? " · taille" : " · size"),
              dimension(mark.w * width) + " × " + dimension(mark.h * height) + " m");
          });
          break;
        }
        case "DayMeasure": {
          add("days",title || (fr ? "Durée" : "Duration"), tool.primary);
          if (!tool.dayEdit) break;
          const milestones = objects(args[4]).map(m => ({
            id:text(m.get("id")),label:text(m.get("label")),daysBefore:num(m.get("daysBefore")) ?? -1,
          }));
          for (const m of dayStatus(milestones,tool.dayEdit.value,raw(args[5]))) {
            const state = m.done ? (fr ? "Fait" : "Done") : m.late
              ? m.late + (fr ? " j de retard" : " d late") : (fr ? "À faire" : "Pending");
            add("step:" + m.id,m.label,state);
          }
          break;
        }
        case "PlaceBoard": add("places",fr ? "Lieux" : "Places",[tool.primary,tool.secondary].filter(Boolean).join(" · ") || "—"); break;
        case "AssignmentBoard": add("assigned",fr ? "Répartition" : "Assignments",tool.primary); break;
        default: add("value", title || ws.title,tool.primary);
      }
    }
  } catch {
    // A damaged or partial program cannot be evidence of an unchanged tool.
    facts.clear();
    money.clear();
  }
  return { facts,money };
}
