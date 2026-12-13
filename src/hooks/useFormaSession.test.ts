import { afterEach, describe, expect, it, vi } from "vitest";
import { readLocalWorkspaceMirror } from "@/engine/workspaceStore";
import { localStatus } from "@/engine/storageStatus";
import { useFormaSession, type ToastNotice } from "./useFormaSession";

const { updates } = vi.hoisted(() => ({ updates: [] as unknown[] }));
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useEffect: () => undefined,
  // The request coordinator marks its first epoch as soon as the view mounts.
  useLayoutEffect: (mount: () => void) => { mount(); },
  useRef: <T,>(current: T) => ({ current }),
  useState: <T,>(initial: T | (() => T)) => [
    typeof initial === "function" ? (initial as () => T)() : initial,
    (value: unknown) => updates.push(value),
  ],
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => number) => getSnapshot(),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  updates.length = 0;
});

function setup(id: string) {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
  const write = vi.spyOn(storage, "setItem");
  vi.useFakeTimers();
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("navigator", { language: "en" });
  vi.stubGlobal("window", { location: { hash: "" }, setTimeout, clearTimeout });
  const session = useFormaSession();
  session.openLocalSurface({ id, title: "Project", scenarioId: "custom", localOnly: true,
    code: '$days = 2\nroot = Surface([])', state: { $days: 2 } });
  return { session, write };
}

function notices(): string[] {
  return updates.filter((item): item is ToastNotice => Boolean(item && typeof item === "object" && "message" in item))
    .map(item => item.message);
}

describe("confirmed local workspace changes", () => {
  it.each(["owner","code","stream"])("rejects a table edit if the %s changed since opening the row", why => {
    const id = "ws-custom-table";
    const { session } = setup(id);
    const initial = session.currentWorkspace(id)!;
    if (why === "stream") session.registry.start(id, "create", "My other request");
    const editorTarget = { id:why === "owner" ? "ws-other" : id, code:why === "code" ? "prior" : initial.code };
    expect(session.commitLocalPatch({ editorTarget, code: "replacement", stateChanges: {} })).toBe(false);
    expect(session.currentWorkspace(id)).toEqual(initial);
  });

  it("preserves existing fields in a table edit and stores the edit locally", () => {
    const id = "ws-custom-table";
    const { session } = setup(id);
    const editorTarget = { id, code: session.currentWorkspace(id)!.code };
    expect(session.commitLocalPatch({ editorTarget, code: editorTarget.code + '\nrow = TableRow("1",["Amira"])', stateChanges: {} })).toBe(true);
    expect(session.currentWorkspace(id)?.code).toContain('TableRow("1",["Amira"])');
    expect(session.currentWorkspace(id)?.state).toEqual({ $days: 2 });
    expect(readLocalWorkspaceMirror()[0]?.localOnly).toBe(true);
  });

  function deckEditor() {
    const id="ws-custom-card";
    const {session,write}=setup(id);
    const code='root = Surface([deck])\n$cards = ""\ndeck = ReviewDeck("Nuancier", [{question:"Indigo", answer:"Bleu"}], $cards, "fr")';
    const original='{"i":0,"back":true}';
    const updated='{"i":0,"back":false,"edits":{"a-b-0":{"question":"Indigo","answer":"Bleu foncé"}}}';
    const state={$cards:original, $neighbour:"Not shared"};
    session.openLocalSurface({id,title:"Nuancier",scenarioId:"live",code,state});
    const editorTarget={id,code,watch:{field:"$cards",before:original,initial:""}};
    return {session,write,editorTarget,id,code,original,updated,state};
  }

  it.each(["stale","owner","stream","code","neighbour","replacement","state-drop"])("refuses a card edit on %s",why=>{
    const {session,id,editorTarget,updated}=deckEditor();
    const entry=session.currentWorkspace(id);
    if (why==="stale") editorTarget.watch.before="";
    if (why==="owner") editorTarget.id="ws-neighbour";
    if (why==="stream") session.registry.start(id,"create","Other");
    if (why==="code") editorTarget.code+="\\n";
    const changes=why==="neighbour"? {$neighbour:updated} : {$cards:why==="state-drop" ? undefined : updated};
    expect(session.commitLocalPatch({editorTarget,stateChanges:changes,...(why==="replacement" ? {code:"not allowed"} : {})})).toBe(false);
    expect(session.currentWorkspace(id)).toEqual(entry);
  });
  it("blocks a private review until durable, keeps the original program clean, and recovers both versions",()=>{
    const {session,write,id,editorTarget,code,original,updated,state}=deckEditor();
    const input={editorTarget,stateChanges:{$cards:updated}};
    write.mockImplementationOnce(()=>{throw new DOMException("Full","QuotaExceededError")});
    expect(session.commitLocalPatch(input)).toBe(false);
    expect(session.currentWorkspace(id)).toMatchObject({state});
    expect(session.commitLocalPatch(input)).toBe(true);
    expect(session.currentWorkspace(id)).toMatchObject({code,localOnly:true,state:{...state,$cards:updated}});
    expect(session.commitLocalPatch(input)).toBe(false);
    session.undo();
    expect(session.currentWorkspace(id)?.state.$cards).toBe(original);
    session.redo();
    expect(session.currentWorkspace(id)?.state.$cards).toBe(updated);
  });

  it("only publishes a patch after it is durably mirrored and allows retry", () => {
    const id = "quota-patch";
    const { session, write } = setup(id);
    write.mockImplementationOnce(() => { throw new DOMException("Full", "QuotaExceededError"); });
    const request = { title: "Revised project", stateChanges: { $days: 4 }, label: "Applied" };

    expect(session.commitLocalPatch(request)).toBe(false);
    expect(session.liveState).toEqual({ $days: 2 });
    expect(session.currentWorkspace(id)?.patchCount).toBe(0);
    expect(session.currentWorkspace(id)?.title).toBe("Project");
    expect(readLocalWorkspaceMirror()[0]?.state).toEqual({ $days: 2 });
    expect(localStatus(id)).toBe("failed");
    expect(notices()).not.toContain("Applied");

    expect(session.commitLocalPatch(request)).toBe(true);
    expect(session.liveState).toEqual({ $days: 4 });
    expect(session.currentWorkspace(id)?.patchCount).toBe(1);
    expect(readLocalWorkspaceMirror()[0]?.title).toBe("Revised project");
    expect(readLocalWorkspaceMirror()[0]?.state).toEqual({ $days: 4 });
    expect(notices()).toContain("Applied");
  });

  it("does not claim the workspace is locked if its mirror refuses the write", () => {
    const id = "quota-lock";
    const { session, write } = setup(id);
    write.mockImplementationOnce(() => { throw new DOMException("Full", "QuotaExceededError"); });
    session.toggleWorkspaceStatus(id);
    expect(session.currentWorkspace(id)?.status).toBe("exploring");
    expect(readLocalWorkspaceMirror()[0]?.status).toBe("exploring");
    expect(notices()).not.toContain("Decision locked");
  });
});
