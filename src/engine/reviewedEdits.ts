import { mergeStatements } from "@openuidev/react-lang";
import { concealedNote, containsAction, references } from "./referenceAction";
import { measurementConversion } from "./measurementUnits";
import { numericRefine } from "./numericRefine";
import { readRefineProgram } from "./refineLists";
import { conversionFields } from "./visibleEditContract";

/** A reply sees the generated declarations, not later personal entries.
 * Repeating the old defaults isn't a request to apply them to saved state.
 * Never substitute a local value into the source of a future review. */
export function selectReviewedEdits(originalCode:string,reply:string,program:string,instruction:string,local:Record<string,unknown>) {
  const original=readRefineProgram(originalCode), edited=readRefineProgram(reply);
  const permitted=readRefineProgram(program);
  const request=numericRefine(originalCode,instruction);
  if (typeof request==="string" || !edited.size) return;
  const conversions=measurementConversion(instruction) ? conversionFields(original,
    readRefineProgram(mergeStatements(originalCode,reply,"root")),edited,instruction,local) : undefined;
  const chosen:string[]=[];
  let direct=false;
  for (const [id,line] of edited) {
    const prior=original.get(id);
    if (containsAction(line) || concealedNote(line.node) || prior && (containsAction(prior) || !permitted.has(id))) return;
    for (const ref of references(line.node)) {
      const known=original.get(ref);
      if (known && (!permitted.has(ref) || containsAction(known))) return;
    }
    if (id.startsWith("$") && Object.hasOwn(local,id)) {
      if (request && Object.hasOwn(request,id)) {
        const amount=line.node.k==="Num" ? line.node.v : line.node.k==="UnaryOp" &&
          line.node.op==="-" && line.node.operand.k==="Num" ? -line.node.operand.v : undefined;
        if (amount===undefined || amount!==request[id]) return;
        direct=local[id]!==amount;
      } else if (!conversions?.has(id)) {
        if (JSON.stringify(line.node)!==JSON.stringify(prior?.node)) return;
        continue;
      }
    }
    chosen.push(line.source);
  }
  if (!chosen.length) return;
  const source=chosen.join("\n");
  const merged=mergeStatements(originalCode,source,"root");
  return {source,merged,direct};
}
