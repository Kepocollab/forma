import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HomeCanvas } from "@/components/HomeCanvas";
import * as edit from "@/hooks/sessionHomeDay";
import { editReviewPair, readReviewDeck } from "@/openui/components/instruments/reviewDeckModel";
import { previewOf } from "./homePreview";
import type { SavedWorkspace } from "./workspaceStore";

const pairs = [{ question:"Corail", answer:"Coral" }, { question:"Mer", answer:"Sea" }, { question:"Lune", answer:"Moon" }];
const code = 'root = Surface([deck])\n$deck = "{}"\ndeck = ReviewDeck("En mer", '+JSON.stringify(pairs)+', $deck, "fr")';
const valid = { i:1, known:[0], missed:[1,2], review:true };
function ws(data:unknown = valid): SavedWorkspace {
  return { id:"x", code, title:"En mer", scenarioId:"custom", patchCount:0, updatedAt:1, state:{ $deck:JSON.stringify(data), $note:"Conserver" } };
}

describe("the same instrument on returning home", () => {
  it("features the latest usable tool even when no instrument was explicitly pinned", () => {
    const html = renderToStaticMarkup(<HomeCanvas lang="fr" onSubmitPrompt={()=>{}} recentWorkspaces={[
      { id:"later", title:"Attendre", run:{phase:"streaming", lang:"fr"} },
      previewOf(ws(),"fr"), {id:"old", title:"Ancien", primary:"17",chart:{type:"column",ratio:.7}},
    ]}/>);
    expect(html).toMatch(/class="fs-card forma-press" data-featured="true"[^>]+data-testid="forma-home-recent-x"/);
    expect(html).not.toContain("Sea");
    expect(html).not.toContain("Moon");
    expect(html).toContain("Mer");
  });

  it("shows a real local correction rather than the original source or a stale card", () => {
    const before = readReviewDeck(pairs, JSON.stringify({ ...valid, review:false }));
    const raw = editReviewPair(before,before.current!,{question:"Écume",answer:"Foam"});
    const item = ws();
    item.state.$deck = raw;
    const card = previewOf(item,"fr");
    expect(card.review).toEqual({front:"Écume", back:"Foam"});
    expect(card.reviewTarget).toMatchObject({field:"$deck", id:"deck", question:"Écume", answer:"Foam"});
  });

  it("records the displayed missed question exactly once and never updates a stale deck", () => {
    const initial = ws(), target = previewOf(initial,"fr").reviewTarget;
    expect(target).toBeDefined();
    const next = edit.homeReviewEdit(initial,target!,true)!;
    const fresh = previewOf(next,"fr");
    expect(fresh.review?.front).toBe("Lune");
    expect(fresh.primary).toBe("1 à revoir");
    expect(next.state.$note).toBe("Conserver");
    expect(edit.homeReviewEdit(next,target!,true)).toBeNull();
    expect(edit.homeReviewEdit({...initial, status:"locked"},target!,true)).toBeNull();
    expect(edit.homeReviewEdit({...initial,code:code.replace("[deck]","[]")},target!,true)).toBeNull();
    const done = edit.homeReviewEdit(next,fresh.reviewTarget!,true)!;
    expect(previewOf(done,"fr").primary).toBe("Révision terminée");
    expect(previewOf(done,"fr").review).toBeUndefined();
  });

  it("does not offer an unearned result or a write for a locked tool", () => {
    const ordinary = ws({known:[1],missed:[],i:0});
    expect(previewOf(ordinary,"fr").reviewTarget).toBeUndefined();
    expect(previewOf({...ws(),status:"locked"},"fr").reviewTarget).toBeUndefined();
    expect(previewOf(ws({ ...valid, missed:[], i:-1 }),"en").primary).toBe("Review complete");
  });

  it("prevents a home correction from replacing a newer version and records only confirmed edits", () => {
    const initial=ws(), save=vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const before=vi.fn();
    const mark=edit.commitHomeEdit({showHome:true,current:()=>initial,busy:()=>false,save,before});
    const action = { kind:"review" as const, target:previewOf(initial,"fr").reviewTarget!, known:true };
    expect(mark({...initial},action)).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(mark(initial,action)).toBe(false);
    expect(before).not.toHaveBeenCalled();
    expect(mark(initial,action)).toBe(true);
    expect(before).toHaveBeenCalledTimes(1);
    expect(before).toHaveBeenCalledWith(initial.id,expect.objectContaining({state:initial.state}));
  });
});
