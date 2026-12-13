import { isElementNode, isReactiveAssign } from "@openuidev/lang-core";
import { parseChecklistStored } from "@/openui/components/interactive/checklistContext";
import { parseTimelineStored } from "@/openui/components/interactive/timelineContext";
import { boardIndex, chooseBoardField, instrumentAddress, unwrapBoardField, type StoredBoard } from "./instrumentOwnership";
import { parseFormaProgram } from "./openuiParser";
import type { SavedWorkspace } from "./workspaceStore";

type Tool="checklist"|"timeline";
type Row={label:string;checked:boolean};
type Board={id:string;tool:Tool;title:string;rows:Row[]};

/** Read only rendered children and the form field owned by this specific
 * board. Strings in a title, orphan declarations, and sibling lists are not rows. */
function readBoard(ws:SavedWorkspace,board:StoredBoard,defaults:Record<string,unknown>):Board|undefined {
  if (board.type!=="ChecklistBoard" && board.type!=="TimelineBoard") return;
  const checklist=board.type==="ChecklistBoard";
  const items:unknown=board.node.props.items;
  const address=instrumentAddress(ws.code,board.type,board.id);
  if (!address || !Array.isArray(items)) return;
  const [,extra]=chooseBoardField(address,field=>ws.state[field]);
  const value=unwrapBoardField(extra);
  const local=checklist ? parseChecklistStored(value) : parseTimelineStored(value);
  const rows:Row[]=[];
  const ids=new Set<string>();
  for (const item of items) {
    if (!isElementNode(item) || item.typeName!==(checklist?"CheckItem":"TimelineItem")) return;
    const id=item.props.id;
    if (typeof id!=="string" || ids.has(id)) return;
    ids.add(id);
    const flag=checklist?item.props.checked:item.props.done;
    const key=isReactiveAssign(flag) ? flag.target :
      flag && typeof flag==="object" && "k" in flag && flag.k==="StateRef" && "n" in flag && typeof flag.n==="string"
        ? flag.n : undefined;
    const checked=key ? unwrapBoardField(ws.state[key] ?? ws.state[key.slice(1)] ?? defaults[key]) : flag;
    const label=local.renamed[id] ?? (checklist?item.props.label:item.props.title);
    if (typeof checked!=="boolean" || typeof label!=="string") return;
    rows.push({label,checked});
  }
  for (const item of local.customItems) {
    if (ids.has(item.id)) return;
    ids.add(item.id);
    const label=local.renamed[item.id] ?? ("label" in item ? item.label : item.title);
    rows.push({label,checked:"checked" in item ? item.checked : item.done});
  }
  const title=typeof board.node.props.title==="string"?board.node.props.title:"";
  return {id:board.id,title,tool:checklist?"checklist":"timeline",rows};
}

export function progressBoards(ws:SavedWorkspace):Board[] {
  if (!/\b(?:ChecklistBoard|TimelineBoard)\s*\(/u.test(ws.code)) return [];
  try {
    const parsed=parseFormaProgram(ws.code);
    if (parsed.rootExpression) return [];
    const visible=boardIndex(ws.code).visible.filter(board=>board.type!=="WeightedMatrix");
    const boards=visible.map(board=>readBoard(ws,board,parsed.stateDeclarations));
    return boards.every((board):board is Board=>!!board) ? boards : [];
  } catch { return []; }
}

export type Leaf={rank:number;done:boolean};
export type Progress={done:number;total:number;target?:string;leaves?:Leaf[]};

function returnLeaves(rows:Row[]):Leaf[] {
  const next=rows.findIndex(item=>!item.checked);
  const start=Math.max(0,Math.min(rows.length-3,next<0 ? rows.length : next-1));
  return rows.slice(start,start+3).map(({checked},index)=>({rank:start+index+1,done:checked}));
}
const counts=(boards:Board[])=>{
  let done=0,total=0;
  for (const {rows} of boards) for (const item of rows) { total++; if (item.checked) done++; }
  return {done,total};
};

export function progressVerdict(ws:SavedWorkspace,tool:Tool) {
  const boards=progressBoards(ws).filter(board=>board.tool===tool);
  const {done,total}=counts(boards);
  if (!total) return null;
  const pill=done+"/"+total+" done";
  const title=tool==="timeline" && boards.length===1 && boards[0]?.title;
  return {pill,headline:title?title+": "+pill:pill,numericValue:done,unit:""};
}

function label(tool:Tool,{done,total}:Progress,fr:boolean) {
  const left=total-done;
  if (tool==="timeline") {
    if (!total) return fr?"Frise vide":"Empty timeline";
    if (!left) return fr?"Étapes terminées":"All steps complete";
    return left+(fr ? left===1?" étape restante":" étapes restantes" : left===1?" step left":" steps left");
  }
  if (!total) return fr?"Liste vide":"Empty list";
  if (!left) return fr?"Liste terminée":"List complete";
  return left+(fr ? left===1?" tâche restante":" tâches restantes" : left===1?" task left":" tasks left");
}

/** Never copy labels, notes, or titles into the home summary. Pinning names
 * a board; unpinned summaries cover all boards of the same kind. */
export function progressChoices(ws:SavedWorkspace,pin:string,fr:boolean,surfaceIds:readonly string[]) {
  const boards=progressBoards(ws);
  return (["checklist","timeline"] as const).flatMap(tool=>{
    const group=boards.filter(board=>board.tool===tool);
    const pinned=group.find(entry=>entry.id===pin);
    const target=pinned ?? group.find(entry=>entry.rows.some(row=>!row.checked)) ?? group[0];
    if (!target) return [];
    const tally=counts(pinned?[pinned]:group);
    const direct=ws.status!=="locked" && surfaceIds.includes(target.id);
    const progress:Progress={...tally};
    if (direct && tally.total>tally.done) progress.target=target.id;
    // A rank has a meaning only inside a single, unfiltered, reachable list.
    if (direct && tally.total && tool==="checklist" && (pinned || group.length===1)) {
      progress.leaves=returnLeaves(target.rows);
    }
    return [{id:target.id,tool,priority:tally.total>tally.done?40:28,kind:"other" as const,
      primary:label(tool,tally,fr),progress}];
  });
}
