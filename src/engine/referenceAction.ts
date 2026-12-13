import { walkAST, type ASTNode } from "@openuidev/lang-core";

/** Optional OpenUI action ports accept legacy objects as well as named calls.
 * Keep one list for filtering old definitions and validating new additions. */
export const actionIndex: Readonly<Record<string, number | undefined>> = {
  TableRow:3, OptionRow:7, MatrixCandidate:7, ActionButton:2, SurfaceHeader:3,
};

export const pure:ReadonlySet<string> = new Set(("FormatCurrency Percent CompoundTotal CompoundSeries LinearSeries MonthlyAmount HoursPerDay OffsetSeries FormatCents SumCents QuoteWinner QuoteBestTotal QuoteGap SumMinutes RemainingMinutes FormatMinutes PlanWindow EvidenceSummary Count Sum Avg Min Max First Last Sort Filter Round Abs Floor Ceil").split(" "));

export function references(node:ASTNode) {
  const ids=new Set<string>();
  walkAST(node,part=>{
    if (part.k==="Ref" || part.k==="StateRef") ids.add(part.n);
  });
  return ids;
}

/** Only literals that the renderer can really show participate in a review. */
export function concealedNote(node:ASTNode) {
  let concealed=false;
  walkAST(node,part=>{
    if (part.k!=="Comp" || !["CheckItem","TimelineItem"].includes(part.name)) return;
    const note=part.args[part.name==="CheckItem"?3:5];
    if (note && note.k!=="Null" && (note.k!=="Str" || note.v.trim().length>40)) concealed=true;
  });
  return concealed;
}

export function containsAction(entry:{source:string;node:ASTNode}) {
  for (const hit of entry.source.matchAll(/@([\w]*)/gu)) if (!pure.has(hit[1] ?? "")) return true;
  let action=false;
  walkAST(entry.node,node=>{
    if (node.k!=="Comp") return;
    const port=actionIndex[node.name];
    const value=port!==undefined ? node.args[port] : undefined;
    if (node.fn && !pure.has(node.name) || value && value.k!=="Null" ||
      /^(?:ActionButton|ActionStrip|Action|ToAssistant|PatchSurface|CopySummary)$/u.test(node.name)) action=true;
  });
  return action;
}
