export const boardTypes = { ChecklistBoard: "checklist", TimelineBoard: "timeline", WeightedMatrix: "matrix" } as const;
export type StatefulBoardType = keyof typeof boardTypes;
export type BoardAddress = { key: string; legacy?: string };
export type MatrixBadgeSource = { address: BoardAddress; baseIds: readonly string[] };
export type ResolveBoardAddress = (type: StatefulBoardType, id: string | undefined) => BoardAddress | undefined;

const matrixLegacy = "weightedMatrix.customCandidates";
const scopedPrefix = "forma.board.";

export function boardKey(type: StatefulBoardType, id: string) {
  return scopedPrefix + boardTypes[type] + ":" + id;
}

export function legacyKey(type: StatefulBoardType, title: unknown): string | undefined {
  return type === "WeightedMatrix" ? matrixLegacy : typeof title === "string" ? boardTypes[type] + ":" + title : undefined;
}

export function isBoardStateKey(key: string) {
  return key === matrixLegacy || key.startsWith("checklist:") || key.startsWith("timeline:") || key.startsWith(scopedPrefix);
}

export function chooseBoardField(address: BoardAddress, read: (key: string) => unknown): [string, unknown] {
  const value = read(address.key);
  if (value !== undefined || !address.legacy) return [address.key, value];
  const previous = read(address.legacy);
  return previous === undefined ? [address.key, undefined] : [address.legacy, previous];
}

export function unwrapBoardField(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) && "value" in value ? value.value : value;
}

