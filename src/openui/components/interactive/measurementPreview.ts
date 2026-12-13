import {
  evaluate, evaluateElementProps, isElementNode, isReactiveAssign, walkAST,
  type ASTNode, type ElementNode, type EvaluationContext, type OpenUIError,
} from "@openuidev/lang-core";
import { parseFormaProgram } from "@/engine/openuiParser";
import { readRefineProgram } from "@/engine/refineLists";
import { formatNumber } from "@/openui/format";
import { formaLibrary } from "@/openui/library";
import { prepareNumericPickup, type NumericReceipt } from "./numericReceipt";

type Reading = {id:string; label:string; before:string; after:string};
type Program = ReturnType<typeof readRefineProgram>;
type Call = Extract<ASTNode,{k:"Comp"}>;
type State = Readonly<Record<string,unknown>>;
type Scalar = string | number;
type Input = {field:string; value:number};
type Metric = {id:string; raw:Call; element:ElementNode};
const statement = /^[A-Za-z_][\w-]{0,63}$/u;
const binding = /^\$[A-Za-z][A-Za-z0-9_]{0,63}$/u;
const ports = new Map<string,readonly [number,string]>([
  ["Surface",[0,"children"]], ["ControlPanel",[1,"items"]],
  ["SectionGrid",[1,"children"]], ["MetricStrip",[0,"items"]],
]);
const binary = new Set(["+","-","*","/","%"]);
// OpenUI reserves these scalar calls without setting the custom-function flag.
const native = new Set(["Round","Abs","Floor","Ceil"]);
const custom = ["FormatCurrency","Percent","HoursPerDay","MonthlyAmount"] as const;

const finite = (value:unknown): value is number =>
  typeof value==="number" && Number.isFinite(value) && Math.abs(value)<=Number.MAX_SAFE_INTEGER;
const display = (value:unknown,limit:number):value is string =>
  typeof value==="string" && value.length<=limit && !!value.trim() &&
  !/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/u.test(value);
const scalar = (value:unknown): value is Scalar =>
  finite(value) || typeof value==="string" && (value==="" || display(value,240) || /^\s{1,12}$/u.test(value));
const number = (node:ASTNode|undefined) => node?.k==="Num" ? node.v :
  node?.k==="UnaryOp" && node.op==="-" && node.operand.k==="Num" ? -node.operand.v : undefined;
const atom = (value:Scalar):ASTNode => typeof value==="number" ? {k:"Num",v:value} : {k:"Str",v:value};
const inertText = (node:ASTNode|undefined) => !node || node.k==="Null" || node.k==="Str";

function input(raw:Call,element:ElementNode,program:Program,state:State,defaults:State):Input|undefined {
  const [name,label,ref,...rest]=raw.args;
  if (name?.k!=="Str" || label?.k!=="Str" || !display(label.v,160) || ref?.k!=="StateRef" || !binding.test(ref.n) ||
      ref.n==="$constructor" || ref.n==="$prototype" || rest.length>5 || rest.slice(3).some(node=>!inertText(node))) return;
  const [min,max,step]=rest.slice(0,3).map(number);
  const initial=number(program.get(ref.n)?.node);
  const entry=Object.getOwnPropertyDescriptor(state,ref.n);
  const value:unknown=entry ? entry.value : initial;
  if (!finite(initial) || !Object.is(defaults[ref.n],initial) || !finite(value) || !finite(min) || !finite(max) ||
      !finite(step) || step<=0 || max<=min || value<min || value>max ||
      Number(formatNumber(value,Number.isInteger(step) ? 0 : 2).replace(/,/gu,""))!==value) return;
  const port=evaluateElementProps(element,{ctx:{getState:()=>undefined,resolveRef:()=>undefined},library:formaLibrary,store:null}).props.value;
  if (!isReactiveAssign(port) || port.target!==ref.n || port.expr.k!=="StateRef" || port.expr.n!=="$value") return;
  return {field:ref.n,value};
}

/** Only the named components the static renderer will actually put in the document. */
function scope(root:ElementNode,program:Program,state:State,defaults:State) {
  const incoming=new Map<string,number>();
  for (const {node} of program.values()) walkAST(node,child=>{
    if (child.k==="Ref") incoming.set(child.n,(incoming.get(child.n)??0)+1);
  });
  const inputs=new Map<string,number>(), ambiguous=new Set<string>();
  const metrics:Metric[]=[];
  let budget=160;
  function visit(element:ElementNode,id:string,parent:string,depth:number) {
    const raw=program.get(id)?.node;
    if (--budget<0 || depth>6 || !statement.test(id) || raw?.k!=="Comp" || raw.fn || element.partial || raw.name!==element.typeName ||
        (parent ? incoming.get(id)!==1 : incoming.has(id))) return;
    if (raw.name==="MetricTile" && parent==="MetricStrip") {
      metrics.push({id,raw,element});
      return;
    }
    if (raw.name==="SliderControl") {
      const control=input(raw,element,program,state,defaults);
      if (control) {
        if (inputs.has(control.field)) ambiguous.add(control.field);
        inputs.set(control.field,control.value);
      }
      return;
    }
    if (parent==="MetricStrip" || parent && raw.name==="Surface") return;
    if (raw.name==="SectionGrid" && (raw.args[0]?.k!=="Str" || !["2","3"].includes(raw.args[0].v))) return;
    if (raw.name==="ControlPanel" && !inertText(raw.args[0])) return;
    const port=ports.get(raw.name);
    if (!port) return; // Closed disclosures and runtime selections are not visible evidence.
    const [index,key]=port, declared=raw.args[index], rendered=element.props[key];
    if (declared?.k!=="Arr" || !Array.isArray(rendered) || rendered.length!==declared.els.length) return;
    for (const [i,entry] of declared.els.entries()) {
      const node:unknown=rendered[i];
      if (entry.k==="Ref" && isElementNode(node) && node.statementId===entry.n) visit(node,entry.n,raw.name,depth+1);
    }
  }
  visit(root,"root","",0);
  for (const key of ambiguous) inputs.delete(key);
  return budget>=0 ? {inputs,metrics} : undefined;
}

function availableFunctions():EvaluationContext["functions"] {
  const schemas=formaLibrary.toJSONSchema().functions;
  return Object.fromEntries(custom.flatMap(name=>{
    const schema=schemas?.[name], fn=formaLibrary.functions[name]?.fn;
    return schema && fn ? [[name,{...schema,fn}]] : [];
  }));
}

function allowedCall(name:string,parts:Scalar[]) {
  const [x,y]=parts;
  switch (name) {
    case "Round": return finite(x) && (parts.length===1 || parts.length===2 && finite(y) &&
      Number.isInteger(y) && Math.abs(y)<=6 && Math.abs(x * 10**y)<=Number.MAX_SAFE_INTEGER);
    case "Abs": case "Floor": case "Ceil": return parts.length===1 && finite(x);
    case "FormatCurrency": return finite(x) && (parts.length===1 || parts.length===2 && typeof y==="string" && y.length<=12);
    // Validate the numeric result before the formatter turns it into text.
    case "Percent": return parts.length===2 && finite(x) && finite(y) && y>0 && finite(x/y*100);
    case "HoursPerDay": return parts.length===2 && finite(x) && finite(y) && y>0 && finite(x/y);
    case "MonthlyAmount": return parts.length===2 && finite(x) && finite(y);
    default: return false;
  }
}

function reading(metric:Metric,program:Program,values:ReadonlyMap<string,number>,target:string,
  functions:EvaluationContext["functions"]): string|undefined {
  const {raw,element}=metric, [label,value,delta,tone,source]=raw.args;
  if (label?.k!=="Str" || !display(label.v,160) || !value || !inertText(delta) || !inertText(tone) ||
      source && source.k!=="Null" || raw.args.length>5) return;
  const aliases=new Set<string>(), dependencies=new Set<string>();
  let budget=160, failed=false;
  const ctx:EvaluationContext={
    functions, getState:key=>values.get(key), resolveRef:()=>undefined, reportError:()=>{failed=true;},
  };
  function engine(node:ASTNode) {
    const result=evaluate(node,ctx);
    return !failed && scalar(result) ? result : undefined;
  }
  function prove(node:ASTNode,depth:number):Scalar|undefined {
    if (--budget<0 || depth>18) return;
    switch (node.k) {
      case "Num": case "Str": return scalar(node.v) ? node.v : undefined;
      case "StateRef": {
        const live=values.get(node.n);
        if (live===undefined) return;
        dependencies.add(node.n);
        return live;
      }
      case "Ref": {
        const alias=program.get(node.n)?.node;
        if (!statement.test(node.n) || !alias || aliases.has(node.n)) return;
        aliases.add(node.n);
        const result=prove(alias,depth+1);
        aliases.delete(node.n);
        return result;
      }
      case "UnaryOp": {
        if (node.op!=="-") return;
        const operand=prove(node.operand,depth+1);
        return finite(operand) ? engine({...node,operand:atom(operand)}) : undefined;
      }
      case "BinOp": {
        if (!binary.has(node.op)) return;
        const left=prove(node.left,depth+1), right=prove(node.right,depth+1);
        if (left===undefined || right===undefined || node.op!=="+" && (!finite(left) || !finite(right)) ||
            (node.op==="/" || node.op==="%") && right===0) return;
        return engine({...node,left:atom(left),right:atom(right)});
      }
      case "Comp": {
        if ((!node.fn && !native.has(node.name)) || node.args.length>2) return;
        const items=node.args.map(item=>prove(item,depth+1));
        if (!items.every((item):item is Scalar=>item!==undefined) || !allowedCall(node.name,items)) return;
        return engine({k:"Comp",fn:true,name:node.name,args:items.map(atom)});
      }
      default: return; // No object keys, queries, actions, implicit branch or placeholder.
    }
  }
  const checked=prove(value,0);
  if (!dependencies.has(target) || !display(checked,240) || !/\d/u.test(checked) || failed) return;
  // Use the identical renderer prop evaluator as the last gate. The safety check
  // above prevents helpers, hidden fields and overflow fallbacks from faking a number.
  const errors:OpenUIError[]=[];
  const {props}=evaluateElementProps(element,{ctx,library:formaLibrary,store:null,errors});
  return !failed && !errors.length && props.label===label.v && props.value===checked ? checked : undefined;
}

/** Preview proven local readouts, without applying a change or running the surface. */
export function measurementPreview(code:string,state:State,receipt:NumericReceipt,next:number):readonly Reading[] {
  if (!receipt || !finite(next) || code.length>180000) return [];
  try {
    const approval=prepareNumericPickup(code,state,receipt,next+" "+receipt.unit,"en");
    if (!approval.ok || approval.converted || !Object.is(approval.value,next)) return [];
    const program=readRefineProgram(code), parsed=parseFormaProgram(code);
    if (program.size>640 || parsed.root?.typeName!=="Surface" || parsed.rootExpression || parsed.meta.incomplete ||
        parsed.meta.errors.length || parsed.meta.unresolved.length || parsed.queryStatements.length || parsed.mutationStatements.length) return [];
    const mounted=scope(parsed.root,program,state,parsed.stateDeclarations);
    if (!mounted || !Object.is(mounted.inputs.get(receipt.field),receipt.before)) return [];
    const future=new Map(mounted.inputs);
    future.set(receipt.field,next);
    const functions=availableFunctions();
    return mounted.metrics.flatMap(metric=>{
      const label=metric.raw.args[0];
      if (label?.k!=="Str") return [];
      const before=reading(metric,program,mounted.inputs,receipt.field,functions);
      if (!before) return [];
      const after=reading(metric,program,future,receipt.field,functions);
      return after && after!==before ? [{id:metric.id,label:label.v,before,after}] : [];
    });
  } catch { return []; }
}
