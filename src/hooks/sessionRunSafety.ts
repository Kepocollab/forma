import { validateOpenUiProgram } from "@/engine/liveRepair";
import { parseFormaProgram } from "@/engine/openuiParser";
import { hasRenderableSurface } from "@/engine/transport";

export function renderableProgram(code: string): boolean {
  if (!hasRenderableSurface(code)) return false;
  return validateOpenUiProgram(code).errors.every(message => message.startsWith("orphaned:"));
}

/** Authored $state cannot silently disappear or change type on regeneration. */
export function preservesBindings(code: string, state: Record<string, unknown>): boolean {
  if (Object.keys(state).length === 0) return true;
  const declarations = parseFormaProgram(code).stateDeclarations;
  return Object.entries(state).every(([key, value]) => {
    const defaultValue = declarations[key];
    return Object.hasOwn(declarations, key) &&
      (defaultValue === null || (typeof defaultValue === typeof value && Array.isArray(defaultValue) === Array.isArray(value)));
  });
}

export function changedBinding(code: string, patch: string): Record<string, unknown> {
  const keys = [...patch.matchAll(/^\s*(\$[A-Za-z_]\w*)\s*=/gm)].flatMap(match => match[1] ?? []);
  if (!keys.length) return {};
  const declarations = parseFormaProgram(code).stateDeclarations;
  return Object.fromEntries(keys.filter(key => Object.hasOwn(declarations, key)).map(key => [key, declarations[key]]));
}

export function editedBinding(initial: Record<string, unknown>, now: Record<string, unknown>, writes: Record<string, unknown>): boolean {
  return Object.keys(writes).some(key =>
    JSON.stringify(initial[key]) !== JSON.stringify(now[key]) && JSON.stringify(now[key]) !== JSON.stringify(writes[key]));
}