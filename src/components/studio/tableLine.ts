// Navigation intent only. Nothing about the selected row is written here or sent.
let pending: { owner: string; table: string; key: string; time: number } | undefined;

export function requestTableLine(owner: string, table?: string, key?: string) {
  pending = table && key ? { owner, table, key, time: Date.now() } : undefined;
}

export function takeTableLine(owner: string, table: string, key: string) {
  if (!pending || pending.owner !== owner || pending.table !== table || pending.key !== key) return false;
  const fresh = Date.now() - pending.time < 3000;
  pending = undefined;
  return fresh;
}
