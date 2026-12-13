import { describe, expect, it, vi } from "vitest";
import { PeerDrafts } from "./peerDrafts";
import { createSaveQueue } from "./saveQueue";
import type { SavedWorkspace } from "@/engine/workspaceStore";

describe("browser edits in the same workspace",()=>{
  it("holds only the peer with a live draft, then re-reads it on explicit discard",async()=>{
    const hold=new PeerDrafts(), reload=vi.fn(), dirty=new Set(["owner"]);
    const unsubscribe=hold.watch(id=>dirty.has(id),reload);
    expect(hold.check("owner",true)).toBe(true);
    expect(hold.check("other",true)).toBe(false);
    expect(hold.pending("owner")).toBe(true);
    hold.changed();
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();
    dirty.clear();
    hold.changed(); hold.changed();
    await Promise.resolve();
    expect(reload).toHaveBeenCalledOnce();
    expect(hold.check("owner",true)).toBe(false);
    expect(hold.pending("owner")).toBe(false);
    unsubscribe();
  });
  it("does not resurrect a cancelled draft, peer reversion, or unmounted watcher",async()=>{
    const hold=new PeerDrafts(), reload=vi.fn();
    let active=true;
    const stop=hold.watch(()=>active,reload);
    expect(hold.check("b",true)).toBe(true);
    expect(hold.check("b",false)).toBe(false);
    expect(hold.pending("b")).toBe(false);
    expect(hold.check("a",true)).toBe(true);
    active=false;
    hold.changed(); stop();
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();
    expect(hold.pending("a")).toBe(false);
  });
  it("passes no-copy mode to the synchronous mirror without replacing a prior pending value",()=>{
    const prior={id:"a",title:"prior"} as SavedWorkspace;
    const mirror=vi.fn((_x:SavedWorkspace,strict?:boolean)=>!strict);
    const save=vi.fn(async()=>{});
    const q=createSaveQueue({mirror, save, onCommit:vi.fn(),setTimer:()=>0,clearTimer:vi.fn(),debounceMs:1});
    q.schedule(prior);
    const attempt={...prior,title:"draft"};
    expect(q.now(attempt,true)).toBe(false);
    expect(mirror).toHaveBeenCalledExactlyOnceWith(attempt,true);
    expect(save).not.toHaveBeenCalled();
    expect(q.pendingIds()).toEqual(["a"]);
  });
});
