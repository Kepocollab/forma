import { isElementNode, parseExpression, split, tokenize, walkAST, type ASTNode, type ElementNode } from "@openuidev/lang-core";
import { actionIndex, pure } from "./referenceAction";
import { boardIndex, provenLegacy } from "./instrumentOwnership";
import { parseFormaProgram } from "./openuiParser";

type Result = { mergedCode: string; patchCode: string };
type Lexeme = { text: string; at: number; end: number };
type Statement = { at: number; end: number; node: ASTNode };
type Program = { statements: Map<string, Statement>; lexemes: Lexeme[]; root: Statement; list: { from: number; to: number; comma: boolean }; view: ElementNode[] };

const MAX_SOURCE = 180000, MAX_STATEMENTS = 280, MAX_TOKENS = 23000;
const word = /[$@]?[A-Za-z_]\w*/y;
const number = /[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const delimiters: Readonly<Record<string, string | undefined>> = { "(":")", "[":"]", "{":"}" };
const reserved = /^\$?(?:__openui_.*|__proto__|prototype|constructor|value)$/u;
// A component with an implicit form name can read/write another tool. Restore
// independence only with a direct newly declared binding on its live inputs.
const live: Readonly<Record<string, readonly number[] | undefined>> = {
  ReviewDeck:[2], DayMeasure:[1], EnvelopeBoard:[4], PlaceBoard:[2], SpatialBoard:[4], MarkupBoard:[1],
  DataTable:[], ChecklistBoard:[], CheckItem:[2], TimelineBoard:[1], TimelineItem:[4],
  WeightedMatrix:[1], MatrixCriterion:[2], MatrixCandidate:[], ComparisonBoard:[1], OptionRow:[],
  ChoiceBar:[2], SelectControl:[2], SliderControl:[2], ToggleSwitch:[2], BudgetSlice:[2], BudgetSplit:[],
  ActionStrip:[], ActionButton:[], ControlPanel:[], SectionGrid:[], Disclosure:[], SurfaceHeader:[],
  MetricStrip:[], MetricTile:[], ProjectionChart:[], SparkBar:[],
};

function lex(source: string): Lexeme[] | null {
  const result: Lexeme[] = [], depth: string[] = [];
  for (let i=0;i<source.length;) {
    const at=i, c=source.charAt(i);
    if (/\s/u.test(c)) { i++; continue; }
    if (c === "#" || c === "/" && source.charAt(i+1) === "/") {
      const end=source.indexOf("\n",i+1);
      i=end<0 ? source.length : end; continue;
    }
    if (c === '"' || c === "'") {
      i++;
      while (i<source.length && source.charAt(i)!==c) i+=source.charAt(i)==="\\" ? 2 : 1;
      if (i>=source.length) return null;
      i++;
    } else {
      word.lastIndex=number.lastIndex=i;
      const token=word.exec(source) ?? number.exec(source);
      if (token) i+=token[0].length;
      else {
        if (!"()[]{},;:.?+*%/<>!=&|-".includes(c)) return null;
        const end=delimiters[c];
        if (end) depth.push(end);
        else if (")]}".includes(c) && depth.pop()!==c) return null;
        i++;
      }
    }
    if (result.length>=MAX_TOKENS || depth.length>48) return null;
    result.push({ text:source.slice(at,i),at,end:i });
  }
  return depth.length ? null : result;
}

function listBounds(lexemes: Lexeme[], root: Statement) {
  const part=lexemes.filter(t=>t.at>=root.at && t.end<=root.end);
  const open=part[4];
  if (part[0]?.text!=="root" || part[1]?.text!=="=" || part[2]?.text!=="Surface" || part[3]?.text!=="(" || open?.text!=="[") return null;
  let nested=0;
  for (let i=5;i<part.length;i++) {
    const token=part[i];
    if (!token) return null;
    if (token.text==="[") nested++;
    if (token.text!=="]" || nested--!==0) continue;
    const rest=part.slice(i+1).map(t=>t.text).join("");
    if (rest!==")" && rest!==");") return null;
    return { from:open.end, to:token.at, comma:part[i-1]?.text==="," };
  }
  return null;
}

function read(source: string, extra: boolean): Program | null {
  const lexemes=lex(source);
  if (!lexemes?.length) return null;
  const statements=new Map<string,Statement>();
  const raw=split(tokenize(source));
  if (!raw.length || raw.length>MAX_STATEMENTS) return null;
  for (const { id, start, end, tokens } of raw) {
    if (start===undefined || end===undefined || statements.has(id) || id.length>100) return null;
    statements.set(id,{ at:start,end,node:parseExpression(tokens) });
  }
  // Refuse even harmless-looking prose/partial declarations outside parsed statements.
  let i=0;
  for (const t of lexemes) {
    while (i<raw.length && t.at>=(raw[i]?.end ?? -1)) i++;
    if (t.at<(raw[i]?.start ?? Infinity) || t.end>(raw[i]?.end ?? -1)) return null;
  }
  const root=statements.get("root");
  if (!root || root.node.k!=="Comp" || root.node.fn || root.node.name!=="Surface" || root.node.args.length!==1 || root.node.args[0]?.k!=="Arr") return null;
  const list=listBounds(lexemes,root);
  if (!list) return null;
  const parsed=parseFormaProgram(source);
  if (parsed.rootExpression || parsed.meta.incomplete || parsed.meta.errors.length || parsed.meta.unresolved.length ||
      extra && (parsed.meta.orphaned.length || parsed.queryStatements.length || parsed.mutationStatements.length)) return null;
  const children=parsed.root?.props.children;
  if (!Array.isArray(children) || children.length!==root.node.args[0].els.length ||
      !children.every((node): node is ElementNode=>isElementNode(node) && !node.partial)) return null;
  return { statements,lexemes,root,list,view:children };
}

function supportedAddition(program: Program) {
  const { statements, root, view }=program;
  if (!view.some(node=>node.typeName!=="SurfaceHeader")) return false;
  const local=(arg: ASTNode|undefined)=>arg?.k==="StateRef" && arg.n.startsWith("$") &&
    statements.has(arg.n) && !reserved.test(arg.n);
  const optional=(arg: ASTNode|undefined)=>arg===undefined || arg.k==="Null";
  const permitted=new Set<ASTNode>();
  function admitAction(node: ASTNode | undefined) {
    if (node?.k!=="Comp") return;
    if (node.name==="Action" && node.args.length===1 && node.args[0]?.k==="Arr" &&
        node.args[0].els.length>0 && node.args[0].els.every(step=>step.k==="Comp" && (step.name==="Set" || step.name==="Reset"))) {
      permitted.add(node);
      node.args[0].els.forEach(admitAction);
    }
    if (node.name==="Set" && node.args.length===2 && local(node.args[0])) permitted.add(node);
    if (node.name==="Reset" && node.args.length>0 && node.args.every(local)) permitted.add(node);
  }
  for (const {node} of statements.values()) walkAST(node,current=>{
    if (current.k!=="Comp" || current.fn) return;
    const port=actionIndex[current.name];
    if (port!==undefined) admitAction(current.args[port]);
  });
  const ids=new Set<string>();
  let allVisible=true;
  function unique(node: ElementNode) {
    const id=node.statementId ?? node.componentId;
    if (!id || ids.has(id)) { allVisible=false; return; }
    ids.add(id);
    const descend=(v: unknown)=>{
      if (Array.isArray(v)) v.forEach(descend);
      else if (isElementNode(v)) unique(v);
    };
    Object.values(node.props).forEach(descend);
  }
  view.forEach(unique);
  if (!allVisible) return false;
  let safe=true;
  let calls=0;
  for (const [id,{node}] of statements) {
    if (id!=="root" && reserved.test(id) || id.startsWith("$") && node.k!=="Str" && node.k!=="Num" && node.k!=="Bool" ||
        id!=="root" && (node.k==="Ref" || node.k==="StateRef")) return false;
    walkAST(node,current=>{
      if (current.k==="Ref") {
        if (current.n==="root" || !statements.has(current.n) || current.n.startsWith("$")) safe=false;
      } else if (current.k==="StateRef") {
        if (!local(current)) safe=false;
      } else if (["RuntimeRef","Assign","Index","Member","Ph"].includes(current.k)) safe=false;
      else if (current.k==="Comp") {
        calls++;
        const args=current.args, name=current.name;
        if (permitted.has(current)) return;
        if (pure.has(name)) return; // The lexical call check below still requires the @ prefix.
        if (current.fn || (name==="Surface" ? current!==root.node : name!=="TableRow" && !Object.hasOwn(live,name))) { safe=false; return; }
        if (live[name]?.some(position=>!local(args[position]))) safe=false;
        if (name==="DayMeasure" &&
            (!optional(args[4]) && !(args[4]?.k==="Arr" && args[4].els.length===0) || !optional(args[5])) && !local(args[5])) safe=false;
        if (name==="DataTable" && !optional(args[3]) && !local(args[3])) safe=false;
        if ((name==="TableRow" || name==="MetricTile") && !optional(args[4])) safe=false;
        if (["ReviewDeck","MarkupBoard","PlaceBoard","SpatialBoard","EnvelopeBoard"].includes(name)) {
          const position=live[name]?.[0], reference=position!==undefined ? args[position] : undefined;
          const initial=reference?.k==="StateRef" ? statements.get(reference.n)?.node : undefined;
          if (initial?.k!=="Str" || !["","{}"].includes(initial.v)) safe=false;
        }
      }
    });
  }
  // The parser can discard unread trailing tokens; don't trust an action only
  // because it didn't make it into the AST. Strings/comments are not calls.
  const seen=program.lexemes.filter((item,i)=>program.lexemes[i+1]?.text==="(" &&
    /^[@A-Za-z_][$A-Za-z_\d]*$/u.test(item.text));
  return safe && calls===seen.length && seen.every(({text})=>text.startsWith("@") ?
    pure.has(text.slice(1)) || ["@Set","@Reset","@Action"].includes(text) : !pure.has(text));
}

function freshNames(existing: Program, addition: Program) {
  const used=new Set(existing.lexemes.flatMap(({text})=>/^\$?formaAdd_(\d+)_/u.exec(text)?.[1] ?? []));
  let index=1;
  while (used.has(String(index))) index++;
  const prefix="formaAdd_"+index+"_";
  return new Map([...addition.statements.keys()].filter(name=>name!=="root").map(name=>[name,
    name.startsWith("$") ? "$"+prefix+name.slice(1) : prefix+name]));
}

function rewrite(src: string, tokens: Lexeme[], names: ReadonlyMap<string,string>, from: number, to: number) {
  const parts:string[]=[];
  let until=from;
  for (const [index,token] of tokens.entries()) {
    if (token.at<from || token.end>to) continue;
    const value=names.get(token.text), next=tokens[index+1]?.text, before=tokens[index-1]?.text;
    if (!value || next==="(" || !token.text.startsWith("$") && next===":" && (before==="{" || before===",")) continue;
    parts.push(src.slice(until,token.at),value);
    until=token.end;
  }
  parts.push(src.slice(until,to));
  return parts.join("");
}

function keepsExistingView(current: Program, next: Program, currentCode: string, mergedCode: string, addition: Program) {
  if (next.view.length!==current.view.length+addition.view.length ||
      JSON.stringify(next.view.slice(0,current.view.length))!==JSON.stringify(current.view)) return false;
  const before=boardIndex(currentCode), after=boardIndex(mergedCode);
  if (before.visible.some(({key,legacy})=>!after.byKey.has(key) || legacy &&
      provenLegacy(before,legacy)?.key===key && provenLegacy(after,legacy)?.key!==key)) return false;
  return true;
}

/** Append a fully independent OpenUI surface while preserving the original program verbatim. */
export function appendTool(currentCode: string, addition: string): Result | null {
  if (!currentCode || !addition || currentCode.length+addition.length>MAX_SOURCE) return null;
  try {
    const current=read(currentCode,false), extra=read(addition,true);
    if (!current || !extra || !supportedAddition(extra)) return null;
    const names=freshNames(current,extra);
    const body=rewrite(addition,extra.lexemes,names,extra.list.from,extra.list.to);
    const insert=(current.view.length && !current.list.comma ? ", " : "")+body;
    const patchRoot=currentCode.slice(current.root.at,current.list.to)+insert+currentCode.slice(current.list.to,current.root.end);
    const appended=[...extra.statements].flatMap(([id,s])=>
      id==="root" ? [] : [rewrite(addition,extra.lexemes,names,s.at,s.end)]).join("\n");
    const prior=currentCode.slice(0,current.list.to)+insert+currentCode.slice(current.list.to);
    const mergedCode=prior+(appended ? "\n"+appended : "");
    if (mergedCode.length>MAX_SOURCE) return null;
    const next=read(mergedCode,false);
    if (!next || !keepsExistingView(current,next,currentCode,mergedCode,extra)) return null;
    const before=parseFormaProgram(currentCode).stateDeclarations, after=parseFormaProgram(mergedCode).stateDeclarations;
    if (Object.keys(before).some(key=>!Object.hasOwn(after,key) || JSON.stringify(before[key])!==JSON.stringify(after[key]))) return null;
    if ([...names.values()].some(id=>id.startsWith("$") && !Object.hasOwn(after,id))) return null;
    return { mergedCode, patchCode:[patchRoot,appended].filter(Boolean).join("\n") };
  } catch { return null; }
}
