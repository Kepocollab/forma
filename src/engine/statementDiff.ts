export interface StatementDiff {
  symbols: string[];
  changedLines: number[];
}

const STATEMENT = /^\s*([A-Za-z_$][\w$]*)\s*=/;

function readStatements(code: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of code.split("\n")) {
    const match = STATEMENT.exec(line);
    if (!match?.[1]) continue;
    map.set(match[1], line.trim());
  }
  return map;
}

/**
 * Compares every `symbol = ...` line and reports the symbols and 0-based line
 * indices that were added or changed. `$state` lines are reported as changed
 * lines but kept out of `symbols`, so only visual blocks pulse in the DOM.
 */
export function diffOpenUiStatements(prevCode: string, nextCode: string): StatementDiff {
  const previous = readStatements(prevCode);
  const symbols: string[] = [];
  const changedLines: number[] = [];
  const lines = nextCode.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const match = STATEMENT.exec(line);
    if (!match?.[1]) continue;
    const symbol = match[1];
    if (previous.get(symbol) === line.trim()) continue;
    changedLines.push(index);
    if (!symbol.startsWith("$") && !symbols.includes(symbol)) symbols.push(symbol);
  }
  return { symbols, changedLines };
}
