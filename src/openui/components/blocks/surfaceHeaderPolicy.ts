import { autoClose, isElementNode, parseExpression, split, tokenize, type ASTNode } from "@openuidev/lang-core";

export interface RedundantHeaderProof {
  headerId: string;
  toolId: string;
  toolType: string;
  title: string;
  childIds: readonly string[];
}

// These instruments render a visible heading with the full literal title.
// Multiple independently rendered tools keep their own headings.
const headingTools=new Map<string,number>([
  ["ChecklistBoard",2],["ReviewDeck",4],["DataTable",3],["TimelineBoard",3],["DayMeasure",4],["EnvelopeBoard",6],["SpatialBoard",6],["MarkupBoard",3],
]);
const joinedHeaders=new Set(["ReviewDeck","DataTable","ChecklistBoard","TimelineBoard"]);
const normalize=(value:unknown)=>typeof value==="string" ? value.normalize("NFC").trim().replace(/\s+/gu," ").toLowerCase() : "";
const titleOf=(node?:ASTNode)=>node?.k==="Str" ? normalize(node.v) : "";
const emptyLiteral=(node:ASTNode)=>node.k==="Null" || node.k==="Str" && !normalize(node.v);
const emptyText=(value:unknown)=>value===undefined || value===null || typeof value==="string" && !normalize(value);

/** Match the current TimelineBoard child-list and phase shape, not any
 * call that starts with a title while a streamed argument is unresolved. */
function isTimelineHeadingShape(args:readonly ASTNode[]):boolean {
  const [,phase,items]=args;
  return args.length===3 && (phase?.k==="Str" || phase?.k==="Ref" || phase?.k==="StateRef") &&
    (items?.k==="Arr" || items?.k==="Ref");
}

/** Structural evidence only. Later tools may still be incomplete, but their places in root may not be. */
export function proveRedundantHeader(code: string): RedundantHeaderProof | undefined {
  if (!code || code.length>200_000 || !/\bSurfaceHeader\s*\(/u.test(code)) return;
  try {
    const raw=code.trimEnd();
    const statements=split(tokenize(raw));
    const named=(id:string)=>{
      const matches=statements.filter(statement=>statement.id===id);
      const match=matches.length===1 ? matches[0] : undefined;
      const source=match ? raw.slice(match.start,match.end).trimEnd() : "";
      return match && source && !autoClose(source).wasIncomplete ? parseExpression(match.tokens) : undefined;
    };
    const root=named("root");
    if (root?.k!=="Comp" || root.fn || root.name!=="Surface" || root.args.length!==1) return;
    const children=root.args[0];
    if (children?.k!=="Arr" || children.els.length<2 || children.els.length>24) return;
    const childIds=children.els.flatMap(node=>node.k==="Ref" ? [node.n] : []);
    if (childIds.length!==children.els.length || new Set(childIds).size!==childIds.length || childIds.includes("root")) return;
    const [headerId,toolId]=childIds;
    if (!headerId || !toolId) return;
    const header=named(headerId), instrument=named(toolId);
    if (header?.k!=="Comp" || header.fn || header.name!=="SurfaceHeader" || header.args.length>4 || !header.args.slice(1).every(emptyLiteral)) return;
    if (instrument?.k!=="Comp" || instrument.fn) return;
    if (childIds.length>2 && !joinedHeaders.has(instrument.name)) return;
    const required=headingTools.get(instrument.name);
    if (required===undefined || instrument.args.length<required) return;
    if (instrument.name==="TimelineBoard" && !isTimelineHeadingShape(instrument.args)) return;
    const title=titleOf(header.args[0]);
    if (!title || titleOf(instrument.args[0])!==title) return;
    return {headerId,toolId,toolType:instrument.name,title,childIds};
  } catch {
    return undefined;
  }
}

export function hasSurfaceTool(children:readonly unknown[]) {
  return children.some(node=>isElementNode(node) && node.typeName!=="SurfaceHeader");
}

/** Confirm the mounted prefix against the original root; keep identity and all following data. */
export function visibleSurfaceChildren<T>(children:readonly T[],proof?:RedundantHeaderProof,keepMountedHeader=false):readonly T[] {
  if (keepMountedHeader || !proof || children.length<2 || children.length>proof.childIds.length ||
    children.some((node,index)=>!isElementNode(node) || node.statementId!==proof.childIds[index])) return children;
  const [header,tool]=children;
  if (!isElementNode(header) || !isElementNode(tool) || header.partial || tool.partial ||
    header.statementId!==proof.headerId || header.typeName!=="SurfaceHeader" ||
    tool.statementId!==proof.toolId || tool.typeName!==proof.toolType ||
    normalize(header.props.title)!==proof.title || normalize(tool.props.title)!==proof.title ||
    !emptyText(header.props.badge) || !emptyText(header.props.actionLabel) || header.props.onPress!=null ||
    Object.keys(header.props).some(key=>!["title","badge","actionLabel","onPress"].includes(key))) return children;
  // A reference to the milestones may have been declared but not delivered.
  if (tool.typeName==="TimelineBoard" && !Array.isArray(tool.props.items)) return children;
  return children.slice(1);
}
