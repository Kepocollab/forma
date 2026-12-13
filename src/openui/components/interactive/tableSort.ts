import { useMemo, useState, useSyncExternalStore } from "react";
import { computeFingerprint } from "@/context/sources/limits";
import { readTableViewSort, watchTabDrafts, writeTableViewSort, type TableViewSort } from "@/engine/tabDraft";

import { parseMeasuredText } from "@/engine/measuredText";
import { measureMagnitude, monetary, recognizedMeasureUnit } from "@/engine/measurementUnits";

const collator = new Intl.Collator(undefined, { numeric:true, sensitivity:"base" });
type Quantity = { family:string; value:number; displayed:number };
const plain = /^([+−-]?)([$¥€£]?)\s*((?:[0-9]{1,3}(?:[\s,][0-9]{3})+|[0-9]+)(?:[.,][0-9]+)?)\s*([\p{L}°%€£¥$/Δµ]*)$/u;

/** No loose digit extraction: a serial number, date or room label is not a quantity. */
function quantity(text:string):Quantity|"ambiguous"|null {
  if (text.length>96 || !/[0-9]/u.test(text)) return null;
  const parsed=parseMeasuredText(text);
  if (parsed) {
    const normalized=measureMagnitude(parsed.value, parsed.unit);
    return normalized ? {...normalized,displayed:parsed.value} : "ambiguous";
  }
  // Keep numeric labels, conventional $1,200 prices and rates such as 9,400 ops/s.
  // Other symbols only compare with *exactly* the same printed unit.
  const match=plain.exec(text);
  if (!match || match[2] && match[4]) return null;
  const unit=match[2]||match[4]||"";
  const key=recognizedMeasureUnit(unit);
  if (key && !monetary(key)) return "ambiguous";
  let raw=match[3]!.replace(/\s/gu,"");
  if (/^[1-9][0-9]{0,2}(?:,[0-9]{3})+(?:\.[0-9]+)?$/u.test(raw)) raw=raw.replace(/,/gu,"");
  else raw=raw.replace(",",".");
  const value=Number((match[1]??"").replace("−","-")+raw);
  if (!Number.isFinite(value) || Math.abs(value)>Number.MAX_SAFE_INTEGER) return "ambiguous";
  const measure=key && unit!=="$" && unit!=="¥" ? measureMagnitude(value,key) : null;
  return {family:measure?.family??"printed:"+unit,value,displayed:value};
}

export function parseTableNumber(cell:string): number|null {
  const v=quantity(cell.trim());
  return v && v!=="ambiguous" ? v.displayed : null;
}

function entry(text:string) {
  const label=text.trim();
  return {label,measurement:quantity(label)};
}

function compare(a:ReturnType<typeof entry>, b:ReturnType<typeof entry>, factor:number):number {
  if (!a.label || !b.label) return Number(!a.label)-Number(!b.label);
  const x=a.measurement, y=b.measurement;
  if (x==="ambiguous" || y==="ambiguous") return 0;
  if (x && y) return x.family===y.family ? (x.value-y.value)*factor : 0;
  if (x || y) return x ? -1 : 1;
  return collator.compare(a.label,b.label)*factor;
}

export function compareTableCells(a:string,b:string):number {
  return compare(entry(a),entry(b),1);
}

export type TableSort = { col:number;dir:TableViewSort["direction"] };

/** Classify once for the whole column. A pairwise lexical fallback isn't transitive. */
export function orderTable<T>(rows:readonly T[], sort:TableSort|null, cell:(row:T,column:number)=>string) {
  if (!sort) return {rows,blocked:false};
  const indexed=rows.map((row,index)=>({row,index,...entry(cell(row,sort.col))}));
  let family="";
  for (const {measurement} of indexed) {
    if (!measurement) continue;
    if (measurement==="ambiguous" || family && measurement.family!==family) return {rows,blocked:true};
    family=measurement.family;
  }
  const factor=sort.dir==="asc" ? 1 : -1;
  indexed.sort((a,b)=>compare(a,b,factor)||a.index-b.index);
  return {rows:indexed.map(item=>item.row),blocked:false};
}

export function sortTableRows<T>(rows:readonly T[], sort:TableSort|null, cell:(row:T,column:number)=>string):readonly T[] {
  return orderTable(rows,sort,cell).rows;
}

function nextSort(sort:TableSort|null,col:number):TableSort|null {
  return !sort || sort.col!==col ? {col,dir:"asc"} : sort.dir==="asc" ? {col,dir:"desc"} : null;
}

/** Same statement + exact column layout, irrespective of row updates or the displayed workspace title. */
export function tableSchema(columns:readonly string[]):string {
  if (!columns.length || columns.length>64 || columns.some(c=>!c.trim() || c.length>256) ||
    new Set(columns.map(c=>c.normalize("NFC").trim())).size!==columns.length) return "";
  return computeFingerprint(JSON.stringify(columns));
}

export function restoredTableSort(owner:string,id:string,columns:readonly string[],schema=tableSchema(columns)):TableSort|null {
  if (!schema) return null;
  const view=readTableViewSort(owner,id,schema);
  return view && columns[view.column]!==undefined ? {col:view.column,dir:view.direction} : null;
}

/** This remains a view, even when the real user clicks a live sorting header. */
export function useTableSort(owner:string,id:string,columns:readonly string[],readOnly=false) {
  const schema=useMemo(()=>tableSchema(columns),[columns]);
  const anchor=owner && owner.length<=160 && /^[A-Za-z_][\w-]{0,63}$/u.test(id) && schema ? owner+"/"+id+"/"+schema : "";
  const context=anchor || owner+"/"+id+"/"+JSON.stringify(columns);
  const state=useSyncExternalStore(watchTabDrafts,()=>{
    if (!anchor) return "";
    const value=restoredTableSort(owner,id,columns,schema);
    return value ? value.col+":"+value.dir : "";
  },()=>"");
  const [temporary,setTemporary]=useState<{ context:string;value:TableSort|null }>();
  const saved=useMemo<TableSort|null>(()=>{
    if (!state) return null;
    const [col,dir]=state.split(":");
    return dir==="asc" || dir==="desc" ? {col:Number(col),dir} : null;
  },[state]);
  const sort=temporary?.context===context && (!anchor || readOnly) ? temporary.value : saved;
  function change(col:number,clear=false) {
    if (columns[col]===undefined) return;
    if (!anchor || readOnly) {
      setTemporary(current=>({context,value:clear ? null : nextSort(current?.context===context ? current.value : saved,col)}));
      return;
    }
    const next=clear ? null : nextSort(restoredTableSort(owner,id,columns,schema),col);
    writeTableViewSort(owner,id,schema,next ? {column:next.col,direction:next.dir} : null);
  }
  return [sort,change] as const;
}
