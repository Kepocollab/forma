import { z, type ZodType } from "zod";
import { computeFingerprint } from "@/context/sources/limits";

/** Unsubmitted values and local view preferences never enter the program or public exports. */
const memory = new Map<string, Record<string, unknown>>();
const volatile = new Map<string, Set<string>>();
const listeners = new Set<() => void>();
const storageKey = (id: string) => "forma-unsubmitted-v1:" + id;
const viewField = "__forma_view_v1";
const fingerprint = z.string().regex(/^[a-f0-9]{16}$/u);
const viewTypes = {
  "table-point": z.object({ schema:fingerprint, row:fingerprint, column:z.number().int().min(0).max(63) }).strict(),
  "table-sort": z.object({ schema:fingerprint, column:z.number().int().min(0).max(63), direction:z.enum(["asc","desc"]) }).strict(),
  "map-view": z.object({ zoom:z.union([z.literal(1),z.literal(2),z.literal(4),z.literal(8),z.literal(16)]),
    panXRatio:z.number().min(0).max(1), panYRatio:z.number().min(0).max(1) }).strict()
    .refine(view=>view.zoom!==1 || view.panXRatio===0 && view.panYRatio===0),
} as const;
const MAX_VIEWS = 64;
export type TabViewKind = keyof typeof viewTypes;
export type TabView<K extends TabViewKind> = z.output<(typeof viewTypes)[K]>;
const viewRevisions = new Map<string, Partial<Record<TabViewKind,number>>>();
export const tabViewRevision = (id:string,kind:TabViewKind) => viewRevisions.get(id)?.[kind] ?? 0;

function checkedRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value==="object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value)) : null;
}

function readDisk(id: string): Record<string, unknown> | null {
  try {
    const raw = sessionStorage.getItem(storageKey(id));
    return raw===null ? {} : checkedRecord(JSON.parse(raw));
  } catch { return null; }
}

function writeDisk(id: string, values: Record<string, unknown>) {
  try {
    if (Object.keys(values).length) sessionStorage.setItem(storageKey(id),JSON.stringify(values));
    else sessionStorage.removeItem(storageKey(id));
  } catch { /* Memory still spans space switches. */ }
}

function tabRecord(id: string): Record<string, unknown> {
  const cached = memory.get(id);
  if (cached) return cached;
  const fields = readDisk(id);
  if (fields && Object.keys(fields).length) memory.set(id, fields);
  return fields ?? {};
}

function notify() { listeners.forEach(fn => fn()); }

export function watchTabDrafts(onChange: () => void) {
  listeners.add(onChange);
  return () => { listeners.delete(onChange); };
}

/** Only actual forms: WorkspaceMenu passes this into the strict local backup. */
export function tabDrafts(id: string): Record<string, unknown> {
  const fields = tabRecord(id);
  return Object.hasOwn(fields,viewField)
    ? Object.fromEntries(Object.entries(fields).filter(([name])=>name!==viewField)) : fields;
}

export const hasTabDraft = (id: string) => Boolean(id && Object.keys(tabDrafts(id)).length);

export function readTabDraft<T>(id: string, field: string, schema: ZodType<T>): T | undefined {
  if (!id || field===viewField) return;
  const parsed = schema.safeParse(tabRecord(id)[field]);
  return parsed.success ? parsed.data : undefined;
}

function replace(id: string, values: Record<string, unknown>) {
  const excluded = volatile.get(id);
  const diskFields = excluded ? Object.fromEntries(Object.entries(values).filter(([field]) => !excluded.has(field))) : values;
  memory.set(id, values);
  writeDisk(id,diskFields);
  notify();
}

/** One namespace per known presentation type and stable OpenUI symbol. Never store the symbol or user text. */
function viewKey(id:string, kind:TabViewKind, target:string): string | undefined {
  if (!id || id.length>160 || !Object.hasOwn(viewTypes,kind) || !/^[A-Za-z_][\w-]{0,63}$/u.test(target)) return;
  return kind + ":" + computeFingerprint(target);
}

export function readTabView<K extends TabViewKind>(id:string, kind:K, target:string): TabView<K> | undefined {
  const key=viewKey(id,kind,target);
  if (!key) return;
  const value=checkedRecord(tabRecord(id)[viewField])?.[key];
  const result=viewTypes[kind].safeParse(value);
  return result.success ? result.data as TabView<K> : undefined;
}

function checkedViews(raw:unknown): Record<string, unknown> {
  const checked: [string, unknown][]=[];
  for (const [key,value] of Object.entries(checkedRecord(raw)??{}).slice(-MAX_VIEWS)) {
    const split=key.indexOf(":");
    const kind=key.slice(0,split) as TabViewKind;
    if (split<1 || !Object.hasOwn(viewTypes,kind) || !fingerprint.safeParse(key.slice(split+1)).success) continue;
    const result=viewTypes[kind].safeParse(value);
    if (result.success) checked.push([key,result.data]);
  }
  return Object.fromEntries(checked);
}

function withViews(record:Record<string,unknown>, views:Record<string,unknown>) {
  const next={...record};
  if (Object.keys(views).length) next[viewField]=views;
  else delete next[viewField];
  return next;
}

/** Write only the view bucket on disk. Never reserialize drafts from RAM to change a view. */
export function writeTabView<K extends TabViewKind>(id:string, kind:K, target:string, value:TabView<K>|null) {
  const key=viewKey(id,kind,target);
  if (!key) return;
  const parsed=value!==null ? viewTypes[kind].safeParse(value) : null;
  if (parsed && !parsed.success) return;
  const record=tabRecord(id), disk=readDisk(id);
  const views=checkedViews(record[viewField]);
  if (value===null && !Object.hasOwn(views,key)) return;
  delete views[key];
  if (parsed?.success) views[key]=parsed.data;
  const bounded=Object.fromEntries(Object.entries(views).slice(-MAX_VIEWS));
  memory.set(id,withViews(record,bounded));
  // A failed read must not turn an old, potentially recoverable envelope into a blank write.
  if (disk) writeDisk(id,withViews(disk,bounded));
  viewRevisions.set(id,{...viewRevisions.get(id),[kind]:tabViewRevision(id,kind)+1});
  notify();
}

export type TableViewSort = Omit<TabView<"table-sort">, "schema">;
export function readTableViewSort(id:string, target:string, schema:string): TableViewSort | undefined {
  const result=readTabView(id,"table-sort",target);
  if (result?.schema!==schema) return;
  return { column:result.column, direction:result.direction };
}

export function writeTableViewSort(id:string, target:string, schema:string, sort:TableViewSort|null) {
  if (!fingerprint.safeParse(schema).success) return;
  // Clearing a temporary display of incompatible columns must not delete the
  // saved preference for a compatible schema (for example after undo).
  if (sort===null && !readTableViewSort(id,target,schema)) return;
  writeTabView(id,"table-sort",target,sort ? {schema,...sort} : null);
}

export function isVolatileTabDraft(id: string, field: string): boolean {
  return volatile.get(id)?.has(field) ?? false;
}

export function setVolatileTabDraft(id: string, field: string, value: unknown) {
  writeField(id, field, value, value !== null);
}

export function setTabDraft(id: string, field: string, value: unknown) {
  writeField(id, field, value, false);
}

function writeField(id: string, field: string, value: unknown, memoryOnly: boolean) {
  if (!id || field===viewField) return;
  const old = tabRecord(id);
  let privateFields = volatile.get(id);
  if (memoryOnly) {
    if (!privateFields) { privateFields = new Set(); volatile.set(id, privateFields); }
    privateFields.add(field);
  } else if (privateFields) {
    privateFields.delete(field);
    if (!privateFields.size) volatile.delete(id);
  }
  if (value === null && !Object.hasOwn(old, field)) return;
  const fields = { ...old, [field]: value };
  if (value === null) delete fields[field];
  replace(id, fields);
}

/** A late completion may match its request, never a newer draft in the same tab. */
export function completeHomeRequest(prompt?: string) {
  const draft = tabDrafts("home").prompt;
  if (prompt && typeof draft === "string" && draft.trim() === prompt.trim()) setTabDraft("home", "prompt", null);
}

export function clearTabDrafts(id: string) {
  volatile.delete(id);
  viewRevisions.delete(id);
  replace(id, {});
}
