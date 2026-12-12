import type { ZodType } from "zod";

/** Unsubmitted values stay separate from the OpenUI data, totals, AI, and public exports. */
const memory = new Map<string, Record<string, unknown>>();
const listeners = new Set<() => void>();
const storageKey = (id: string) => `forma-unsubmitted-v1:${id}`;

export function watchTabDrafts(onChange: () => void) {
  listeners.add(onChange);
  return () => { listeners.delete(onChange); };
}

export function tabDrafts(id: string): Record<string, unknown> {
  const cached = memory.get(id);
  if (cached) return cached;
  try {
    const data: unknown = JSON.parse(sessionStorage.getItem(storageKey(id)) ?? "null");
    if (data && typeof data === "object" && !Array.isArray(data)) {
      const fields = Object.fromEntries(Object.entries(data));
      memory.set(id, fields);
      return fields;
    }
  } catch { /* Missing or disabled storage. */ }
  return {};
}

export const hasTabDraft = (id: string) => Boolean(id && Object.keys(tabDrafts(id)).length);

export function readTabDraft<T>(id: string, field: string, schema: ZodType<T>): T | undefined {
  if (!id) return;
  const parsed = schema.safeParse(tabDrafts(id)[field]);
  return parsed.success ? parsed.data : undefined;
}

function replace(id: string, values: Record<string, unknown>) {
  const hasContent = Boolean(Object.keys(values).length);
  memory.set(id, values);
  try {
    if (hasContent) sessionStorage.setItem(storageKey(id), JSON.stringify(values));
    else sessionStorage.removeItem(storageKey(id));
  } catch { /* The in-memory version still spans space switches. */ }
  listeners.forEach(fn => fn());
}

export function setTabDraft(id: string, field: string, value: unknown) {
  if (!id) return;
  const old = tabDrafts(id);
  if (value === null && !Object.hasOwn(old, field)) return;
  const fields = { ...old, [field]: value };
  if (value === null) delete fields[field];
  replace(id, fields);
}

export function clearTabDrafts(id: string) {
  replace(id, {});
}
