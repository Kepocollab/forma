import { Fragment, type ReactNode } from "react";
import { isElementNode } from "@openuidev/lang-core";
import type { TableRowWitness } from "./tableLiteralEdits";

/** The editor is always one keyed child, even when the filter hides its row. */
export function renderTableRows(rows: readonly unknown[], renderNode: (node: unknown) => ReactNode,
  order: ReadonlyMap<string, number>, anchor: TableRowWitness | undefined, editor: ReactNode) {
  const ordered = rows.map((node, index) => {
    const element = isElementNode(node) ? node : null;
    const id = typeof element?.props.id === "string" ? element.props.id : "";
    return { node, index, id, statement: element?.statementId, key: (element?.componentId ?? element?.statementId ?? "row") + ":" + index };
  }).sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER) || a.index - b.index);
  const children = ordered.map(row => <Fragment key={row.key}>{renderNode(row.node)}</Fragment>);
  if (editor) {
    const after = anchor && order.has(anchor.id) ? ordered.findIndex(row => row.id === anchor.id && row.statement === anchor.row) : -1;
    children.splice(after + 1, 0, <Fragment key="inline-editor">{editor}</Fragment>);
  }
  return children;
}
