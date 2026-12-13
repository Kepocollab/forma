import type { WorkspaceContextRecord } from "@/context/types";
import { emptyContextRecord } from "./contextWorkspaceHelpers";

export function attachmentDestination(home: boolean, workspaceId: string): string | null {
  return home ? "draft" : workspaceId || null;
}

type ContextRead = {
  mayAttach: () => boolean;
  current: (id: string) => WorkspaceContextRecord | undefined;
  load: (id: string) => Promise<WorkspaceContextRecord | null>;
};

/** Never replace unread sources, nor write into a space that stopped owning the attachment. */
export async function readAttachmentBase(owner: string, port: ContextRead): Promise<WorkspaceContextRecord | null> {
  if (!port.mayAttach()) return null;
  const cached = port.current(owner);
  if (cached) return cached.workspaceId === owner ? cached : null;
  const loaded = await port.load(owner);
  if (!port.mayAttach()) return null;
  const current = port.current(owner) ?? loaded;
  if (current && current.workspaceId !== owner) return null;
  return current ?? emptyContextRecord(owner);
}

/** A composer can wait for its own file without disabling any other space. */
export function createPendingAttachments() {
  const counts = new Map<string, number>();
  return {
    reading: (owner: string) => counts.has(owner),
    begin(owner: string) {
      counts.set(owner, (counts.get(owner) ?? 0) + 1);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        const remaining = (counts.get(owner) ?? 1) - 1;
        if (remaining > 0) counts.set(owner, remaining); else counts.delete(owner);
      };
    },
  };
}

export async function serialAttachmentReads<T, R>(
  files: readonly T[], owner: string,
  read: (file: T, owner: string) => Promise<R>,
  accept: (result: R, owner: string) => void | Promise<void>,
  unreadable: () => void,
) {
  for (const file of files) {
    try { await accept(await read(file, owner), owner); }
    catch { unreadable(); }
  }
}
