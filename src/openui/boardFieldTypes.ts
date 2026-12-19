export const boardTypes = { ChecklistBoard: "checklist", TimelineBoard: "timeline", WeightedMatrix: "matrix" } as const;
export type StatefulBoardType = keyof typeof boardTypes;
export type BoardAddress = { key: string; legacy?: string };
export type MatrixBadgeSource = { address: BoardAddress; baseIds: readonly string[] };
export type ResolveBoardAddress = (type: StatefulBoardType, id: string | undefined) => BoardAddress | undefined;

export function chooseBoardField(address: BoardAddress, read: (key: string) => unknown): [string, unknown] {
  const value = read(address.key);
  if (value !== undefined || !address.legacy) return [address.key, value];
  const previous = read(address.legacy);
  return previous === undefined ? [address.key, undefined] : [address.legacy, previous];
}
