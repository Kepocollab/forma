import { isElementNode } from "@openuidev/lang-core";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { parseFormaProgram } from "@/engine/openuiParser";
import { hasRenderableSurface } from "@/engine/transport";
import { readRefineProgram } from "@/engine/refineLists";
import { visibleCustomFields, visibleEditErrors } from "@/engine/visibleEditContract";
import { removalScope, scopedRemovalErrors } from "@/engine/refineRemoval";

const groups = new Set(["ControlPanel", "SectionGrid", "Disclosure", "MetricStrip", "ActionStrip"]);

/** An empty frame or a stream of headings must not replace the editable request.
 * Walk the parsed, reachable children, never count names in data or unused statements. */
export function hasGeneratedContent(code: string) {
  const root = parseFormaProgram(code).root;
  if (root?.typeName !== "Surface") return false;
  function containsObject(value: unknown, depth: number): boolean {
    if (depth > 32 || !isElementNode(value) || value.partial || value.typeName === "SurfaceHeader") return false;
    if (!groups.has(value.typeName)) return true;
    const contents = value.props.items ?? value.props.children;
    return Array.isArray(contents) && contents.some(child => containsObject(child, depth + 1));
  }
  const items = root.props.children;
  return Array.isArray(items) && items.some(child => containsObject(child, 0));
}

export function renderableProgram(code: string): boolean {
  if (!hasRenderableSurface(code)) return false;
  return validateOpenUiProgram(code).errors.every(message => message.startsWith("orphaned:"));
}

/** Authored state keeps its type, identity, and a reachable working control on regeneration. */
export function preservesBindings(code: string, state: Record<string, unknown>, previousCode?: string): boolean {
  if (Object.keys(state).length === 0) return true;
  const declarations = parseFormaProgram(code).stateDeclarations;
  const current = readRefineProgram(code);
  const custom = visibleCustomFields(current);
  const retainsValues = Object.entries(state).every(([key, value]) => {
    if (!key.startsWith("$")) return custom.has(key);
    const defaultValue = declarations[key];
    return Object.hasOwn(declarations, key) &&
      (defaultValue === null || (typeof defaultValue === typeof value && Array.isArray(defaultValue) === Array.isArray(value)));
  });
  if (!retainsValues || !previousCode || previousCode === code) return retainsValues;
  return visibleEditErrors(readRefineProgram(previousCode), current, { liveState: state, retainLabels: true }).length === 0;
}

/** A real-time gesture made during a streamed patch can change what the final view must preserve. */
export function retainsVisiblePatchState(before: string, after: string, patch: string, state: Record<string, unknown>, instruction: string): boolean {
  const former = readRefineProgram(before), revised = readRefineProgram(after);
  const removal = removalScope(former, instruction, state);
  return scopedRemovalErrors(former, revised, removal).length === 0 && visibleEditErrors(former, revised, {
    liveState: state, patch: readRefineProgram(patch), removed: removal.removed, removedItem: removal.item, instruction,
  }).length === 0;
}

export function changedBinding(code: string, patch: string): Record<string, unknown> {
  const keys = [...readRefineProgram(patch).keys()].filter(key=>key.startsWith("$"));
  if (!keys.length) return {};
  const declarations = parseFormaProgram(code).stateDeclarations;
  return Object.fromEntries(keys.filter(key => Object.hasOwn(declarations, key)).map(key => [key, declarations[key]]));
}

export function editedBinding(initial: Record<string, unknown>, now: Record<string, unknown>, writes: Record<string, unknown>): boolean {
  return Object.keys(writes).some(key =>
    JSON.stringify(initial[key]) !== JSON.stringify(now[key]) && JSON.stringify(now[key]) !== JSON.stringify(writes[key]));
}