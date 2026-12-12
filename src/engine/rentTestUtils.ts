import { createStore, evaluateRoot, type ElementNode, type EvaluationContext } from "@openuidev/lang-core";
import { expect } from "vitest";
import { formaLibrary } from "@/openui/library";
import { parseFormaProgram } from "./openuiParser";
import { rentVsBuyProgram } from "./programs/rentVsBuy";

export const baseCode = () => rentVsBuyProgram.code;

const schema = formaLibrary.toJSONSchema();
const functions = Object.fromEntries(
  Object.entries(schema.functions ?? {}).flatMap(([name, spec]) => {
    const fn = formaLibrary.functions?.[name]?.fn;
    return fn ? [[name, { ...spec, fn }]] : [];
  }),
);

export function expectClean(code: string, label = "rent-vs-buy"): void {
  const { root, meta } = parseFormaProgram(code);
  expect(root?.typeName, label).toBe("Surface");
  expect(meta.errors, label).toEqual([]);
  expect(meta.unresolved, label).toEqual([]);
  expect(meta.orphaned, label).toEqual([]);
  expect(meta.incomplete, label).toBeFalsy();
}

export function storeFor(code: string, state: Record<string, unknown> = {}) {
  const store = createStore();
  store.initialize(parseFormaProgram(code).stateDeclarations, state);
  return store;
}

function isElement(value: unknown): value is ElementNode {
  return typeof value === "object" && value !== null && (value as { type?: unknown }).type === "element";
}

function walkTree(node: ElementNode, visit: (element: ElementNode) => void): void {
  visit(node);
  for (const value of Object.values(node.props)) {
    if (isElement(value)) walkTree(value, visit);
    else if (Array.isArray(value)) value.filter(isElement).forEach((child) => walkTree(child, visit));
  }
}

export function renderTree(code: string, store: ReturnType<typeof createStore>): ElementNode[] {
  const ctx: EvaluationContext = {
    getState: (name) => store.get(name),
    resolveRef: () => undefined,
    functions,
    actions: schema.actions,
  };
  const root = evaluateRoot(parseFormaProgram(code), { ctx, library: formaLibrary, store });
  const nodes: ElementNode[] = [];
  if (root) walkTree(root, (node) => nodes.push(node));
  return nodes;
}
