import { measurementPreview } from "@/openui/components/interactive/measurementPreview";
import { readNumericReceipt, projectNumericPickup } from "@/openui/components/interactive/numericReceipt";
import { buildLiteralTableEdit } from "@/openui/components/interactive/tableLiteralEdits";
import { getAssignmentEditWitness, getReviewDeckEditWitness } from "@/openui/components/instruments/reviewDeckWitness";
import { inspectAssignment } from "@/hooks/sessionAssignmentConflict";
import { inspectNumber } from "@/hooks/sessionNumberConflict";
import { readCheckedMirror } from "@/engine/workspaceStore";
import type { useFormaSession } from "@/hooks/useFormaSession";
import type { FormaHost } from "@/openui/hostContext";

type Session = Pick<ReturnType<typeof useFormaSession>,"code"|"commitLocalPatch">
  & Partial<Pick<ReturnType<typeof useFormaSession>,"currentWorkspace"|"acceptNumber"|"acceptAssignment">>;

/** The host owns the real program and active space, not the visible labels. */
export function localEditors(session:Session,id:string,lang:"fr"|"en"):Pick<FormaHost,"tableEdit"|"reviewEdit"|"assignmentEdit"|"assignmentCompare"|"numericEdit"> {
  const code=session.code;
  const fr=lang==="fr";
  const singleWrite=(resolve:typeof getReviewDeckEditWitness)=>(statementId:string|undefined)=>{
    const witness=resolve(code,statementId);
    if (!witness) return;
    const {field,initial}=witness;
    return (before:string,next:string)=>session.commitLocalPatch({
      editorTarget:{id,code,watch:{field,before,initial}}, stateChanges:{[field]:next}, suppressToast:true,
    });
  };
  return {
    tableEdit: /\bDataTable\s*\(/u.test(code) ? {
      code,
      commit: intent => {
        const next = buildLiteralTableEdit(code,intent);
        return !!next && session.commitLocalPatch({ code:next, stateChanges:{}, editorTarget:{id,code},
          label: fr ? "Ligne modifiée" : "Row edited" });
      },
    } : undefined,
    numericEdit:(statementId,field,before,unit)=>{
      const saved=session.currentWorkspace?.(id);
      if (!saved || saved.code!==code || saved.run || saved.status==="locked") return;
      const receipt=readNumericReceipt(code,saved.state,statementId);
      if (!receipt || receipt.field!==field || !Object.is(receipt.before,before) || receipt.unit!==unit) return;
      return {
        key:JSON.stringify(["number",statementId,field]),
        display:String(before).replace(".",fr?",":".")+" "+unit,
        project:source=>projectNumericPickup(receipt,source,lang),
        compare:draft=>{
          const review=inspectNumber(session.currentWorkspace?.(id),readCheckedMirror(),receipt,draft);
          return review && {...review,apply:()=>session.acceptNumber?.(id,review) ?? false};
        },
        preview:source=>{
          const current=session.currentWorkspace?.(id);
          if (!current || current.code!==code || current.run || current.status==="locked") return [];
          const next=projectNumericPickup(receipt,source,lang);
          return next.ok ? measurementPreview(code,current.state,receipt,next.value) : [];
        },
        commit:value=>session.commitLocalPatch({
          editorTarget:{id,code,numeric:receipt},stateChanges:{[field]:value},suppressToast:true,
        }),
      };
    },
    reviewEdit:singleWrite(getReviewDeckEditWitness),
    assignmentEdit:singleWrite(getAssignmentEditWitness),
    assignmentCompare:(tool,person,key,before,draft)=>{
      const active=session.currentWorkspace?.(id);
      if (!active || active.code!==code) return;
      const review=inspectAssignment(active,readCheckedMirror(),{tool,person,key,before,draft});
      return review && {...review,apply:()=>session.acceptAssignment?.(id,review) ?? false};
    },
  };
}
