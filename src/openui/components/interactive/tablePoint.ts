import { useCallback, useState, useSyncExternalStore } from "react";
import { computeFingerprint } from "@/context/sources/limits";
import { readTabView, writeTabView, watchTabDrafts } from "@/engine/tabDraft";
import { tableSchema } from "./tableSort";

type Table = {owner:string;table:string;columns:readonly string[];readOnly?:boolean};
type Row = {id:string;statement?:string};

function marker({owner,table,columns}:Table,row?:Row) {
  if (!row?.id || !row.statement || !owner || owner.length>160 || !/^[A-Za-z_][\w-]{0,63}$/u.test(table)) return;
  const schema=tableSchema(columns);
  if (schema) return {schema,row:computeFingerprint(JSON.stringify([row.statement,row.id]))};
}

/** The actual row selection belongs to OpenUI. A view can never select a different row. */
export function readTablePoint(at:Table,row?:Row):number|undefined {
  const key=marker(at,row);
  if (!key) return;
  const saved=readTabView(at.owner,"table-point",at.table);
  if (saved && saved.schema===key.schema && saved.row===key.row && at.columns[saved.column]!==undefined)
    return saved.column;
}

export function saveTablePoint(at:Table,row:Row,column:number):boolean {
  const key=marker(at,row);
  if (!key || at.readOnly || !Number.isInteger(column) || at.columns[column]===undefined) return false;
  if (readTablePoint(at,row)!==column) writeTabView(at.owner,"table-point",at.table,{...key,column});
  return true;
}

export function useTablePoint(at:Table,selected?:Row) {
  const {owner,table,columns,readOnly}=at;
  const [local,setLocal]=useState<{owner:string;table:string;id:string;column:number}>();
  const stored=useSyncExternalStore(watchTabDrafts,()=>readTablePoint(at,selected),()=>undefined);
  const mark=useCallback((row:Row,column:number)=>{
    if (saveTablePoint({owner,table,columns,readOnly},row,column)) setLocal(undefined);
    else setLocal({owner,table,id:row.id,column});
  },[owner,table,columns,readOnly]);
  const temporary=local?.owner===owner && local.table===table && selected?.id===local.id;
  return {column:temporary ? local.column : stored??0,mark};
}
