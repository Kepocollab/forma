import { describe, expect, it } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { approvedContext } from "@/hooks/approvedContext";
import { buildApprovedRemotePayload, buildRemoteConsentRequest } from "../impact/privacyGate";
import { snapshotFacts } from "./factSelection";
import { refreshFact, reviewFacts, type ContextSource } from "./factReview";
import { computeFingerprint, utf8ByteLength } from "./limits";
import { listWorkspaceFacts } from "./visibleFacts";
import { createWorkspaceMentionSource } from "./workspaceMention";

const program = [
  "root = Surface([a, b, option])",
  'a = SliderControl("a", "Volume: cuve", $a, 0, 90, 1, null, "mL")',
  'b = SliderControl("b", "Volume: cuve", $b, 0, 90, 1, null, "mL")',
  'option = ToggleSwitch("option", "Comparaison", $option)',
  '$a = 25', '$b = 25', '$option = false',
].join("\n");
const ws: SavedWorkspace = { id: "private-origin", title: "Atelier initial", scenarioId: "custom", code: program,
  state: { $a: 25, $b: 25, $option: false }, note: "NOTE SANS CHOIX", patchCount: 2, updatedAt: 100 };
const current = { ...ws, title: "Titre en cours sans accord", state: { $a: 38, $b: 38, $option: true },
  patchCount: 6, updatedAt: 200, contextRevision: 7 };
function fixture(): ContextSource {
  const facts = listWorkspaceFacts(ws, "fr").filter(item => item.label === "Volume: cuve" || item.label === "Comparaison");
  expect(facts).toHaveLength(3);
  return snapshotFacts("draft", ws, 2, facts, "fr");
}

describe("repérage local sur le brouillon, par fait exact", () => {
  it("compare les trois valeurs distinctes sans compter une note ou un titre comme changement de faits", () => {
    const draft = fixture();
    const [a, b, option] = draft.excerpts;
    expect(reviewFacts(draft, { ...ws, title: "Autre titre", note: "Autre note", patchCount: 9 })).toEqual([
      { id: a!.id, label: "Volume: cuve", before: "25 mL", after: "25 mL", state: "same" },
      { id: b!.id, label: "Volume: cuve", before: "25 mL", after: "25 mL", state: "same" },
      { id: option!.id, label: "Comparaison", before: "Non", after: "Non", state: "same" },
    ]);
    expect(reviewFacts(draft, current)).toEqual([
      { id: a!.id, label: "Volume: cuve", before: "25 mL", after: "38 mL", state: "changed" },
      { id: b!.id, label: "Volume: cuve", before: "25 mL", after: "38 mL", state: "changed" },
      { id: option!.id, label: "Comparaison", before: "Non", after: "Oui", state: "changed" },
    ]);
    expect(JSON.stringify(reviewFacts(draft, current))).not.toMatch(/private-origin|Titre en cours|NOTE SANS CHOIX/u);
  });

  it("conserve la langue de chaque ancre, avec un libellé propre au fait Titre", () => {
    const title = listWorkspaceFacts(ws, "en").find(item => item.label === "Title")!;
    const snap = snapshotFacts("draft", ws, 2, [title], "en");
    const decision = reviewFacts(snap, current)[0]!;
    expect(decision).toMatchObject({ label: "Title", before: ws.title, after: current.title, state: "changed" });
    const copy = refreshFact(snap, current, decision)!;
    expect(copy.excerpts[0]?.text).toBe("Title: " + current.title);
    expect(copy.source.title).toBe("@" + ws.title);
    expect(copy.excerpts[0]?.anchor).toMatchObject({ lang: "en", revision: 7 });
  });

  it("ne propose qu’indisponible si l’origine a disparu, a le même titre ailleurs, est masquée ou n’est pas prête", () => {
    const draft = fixture();
    const stale = reviewFacts(draft, current)[0]!;
    const hidden = current.code.replace("Surface([a, b, option])", 'Surface([panel, b, option])\npanel = Disclosure("Masqué", [a])');
    const renamed = current.code.replace('a = SliderControl("a", "Volume: cuve"', 'a = SliderControl("a", "Nouveau libellé"');
    for (const candidate of [undefined, { ...current, id: "other", title: ws.title }, { ...current, code: hidden },
      { ...current, code: renamed }, { ...current, localOnly: true },
      { ...current, run: { prompt: "QUESTION NON JOINTE", kind: "refine" as const, startedAt: 10 } }]) {
      expect(reviewFacts(draft, candidate)[0]).toEqual({ id: draft.excerpts[0]!.id, label: "Volume: cuve", before: "25 mL", state: "unavailable" });
      expect(refreshFact(draft, candidate, stale)).toBeUndefined();
    }
  });

  it("ignore une ancienne entrée locale dont l’ancre est entièrement absente", () => {
    const draft = fixture();
    const [a, ...rest] = draft.excerpts;
    const broken = { ...draft, excerpts: [{ ...a!, anchor: undefined as unknown as NonNullable<typeof a>["anchor"] }, ...rest] };
    expect(reviewFacts(broken, current)).toEqual([]);
    expect(refreshFact(broken, current, reviewFacts(draft, current)[0]!)).toBeUndefined();
  });

  it("refuse les ancres ambiguës ou de l’ancien format, et ne relit pas un espace déjà créé", () => {
    const draft = fixture(), [a, b, c] = draft.excerpts;
    const legacy = createWorkspaceMentionSource({ ownerWorkspaceId: "draft", targetWorkspace: ws, targetRevision: 2,
      selectedFields: { "Volume: cuve": "25 mL" } });
    const before = reviewFacts(draft, current)[0]!;
    expect(reviewFacts(legacy, current)[0]).toMatchObject({ before: "25 mL", state: "unavailable" });
    expect(refreshFact(legacy, current, before)).toBeUndefined();
    for (const malformed of [
      { ...draft, excerpts: [a!, { ...b!, id: a!.id }, c!] },
      { ...draft, excerpts: [a!, { ...b!, sourceId: "other" }, c!] },
      { ...draft, excerpts: [a!, { ...b!, anchor: a!.anchor }, c!] },
      { ...draft, source: { ...draft.source, ownerWorkspaceId: "created" } },
      { ...draft, source: { ...draft.source, availability: "detached" as const } },
      { ...draft, source: { ...draft.source, rawText: "NE PAS LIRE CE CONTENU" } },
    ]) {
      expect(reviewFacts(malformed, current).some(item => item.state === "changed")).toBe(false);
      expect(refreshFact(malformed, current, before)).toBeUndefined();
    }
  });
});

describe("remplacer une seule valeur après accord", () => {
  it("ne touche ni aux autres extraits, ni à leur sélection, ni à l’instantané d’origine", () => {
    const original = fixture();
    original.excerpts[1] = { ...original.excerpts[1]!, selected: false };
    const [a, b, c] = original.excerpts;
    const decisions = reviewFacts(original, current);
    const accepted = refreshFact(original, current, decisions[0]!)!;
    const raw = "Volume: cuve: 38 mL\nVolume: cuve: 25 mL\nComparaison: Non";
    expect(accepted.source).toMatchObject({ ...original.source, version: 2, referencedRevision: 2,
      rawText: raw, sizeBytes: utf8ByteLength(raw), fingerprint: computeFingerprint(ws.id + "@r2:" + raw) });
    expect(accepted.excerpts[0]).toMatchObject({ id: a!.id, sourceId: a!.sourceId, version: 2, selected: true,
      text: "Volume: cuve: 38 mL", anchor: { revision: 7 } });
    expect(accepted.excerpts[1]).toBe(b);
    expect(accepted.excerpts[2]).toBe(c);
    expect(original.excerpts[0]).toBe(a);
    expect(original.source.version).toBe(1);
    expect(reviewFacts(accepted, current).map(item => item.state)).toEqual(["same", "changed", "changed"]);
    // An unrelated refresh must not invalidate an exact reviewed neighbor.
    const again = refreshFact(accepted, current, decisions[2]!)!;
    expect(again.excerpts.map(item => item.text)).toEqual(["Volume: cuve: 38 mL", "Volume: cuve: 25 mL", "Comparaison: Oui"]);
    expect(again.excerpts[1]).toBe(b);
    const last = refreshFact(again, current, decisions[1]!)!;
    expect(last.source).toMatchObject({ version: 4, referencedRevision: 7 });
    expect(last.excerpts[1]?.selected).toBe(false);
  });

  it("refuse une proposition réécrite, rejouée, portée vers un autre brouillon ou réancrée à valeur identique", () => {
    const draft = fixture();
    const changed = reviewFacts(draft, current)[0]!;
    expect(refreshFact(draft, current, { ...changed })).toBeUndefined();
    expect(refreshFact(draft, { ...current, state: { ...current.state, $a: 40 } }, changed)).toBeUndefined();
    const newDraft = fixture();
    expect(refreshFact(newDraft, current, changed)).toBeUndefined();
    const [a, b, c] = draft.excerpts;
    const swapped = { ...draft, excerpts: [{ ...a!, anchor: b!.anchor }, { ...b!, anchor: a!.anchor }, c!] };
    expect(reviewFacts(swapped, current)[0]).toEqual(changed);
    expect(refreshFact(swapped, current, changed)).toBeUndefined();
    const next = refreshFact(draft, current, changed)!;
    expect(refreshFact(next, current, changed)).toBeUndefined();
    expect(refreshFact(draft, ws, reviewFacts(draft, ws)[0]!)).toBeUndefined();
  });

  it("ne joint au modèle, puis à l’espace créé, que la valeur effectivement approuvée", () => {
    const draft = fixture();
    const updated = refreshFact(draft, current, reviewFacts(draft, current)[0]!)!;
    const consent = buildRemoteConsentRequest({ workspaceId: "draft", destination: "Simulé", actionLabel: "Créer",
      prompt: "Tester", sources: [updated.source], excerpts: updated.excerpts });
    consent.items.slice(2).forEach(item => { item.included = false; });
    expect(buildApprovedRemotePayload(consent)).toBe("Tester\n\nVolume: cuve: 38 mL");
    const captured = approvedContext("new-workspace", consent, [updated.source], updated.excerpts, "fr");
    expect(captured?.excerpts.map(item => item.text)).toEqual(["Volume: cuve: 38 mL"]);
    expect(JSON.stringify(captured)).not.toMatch(/private-origin|factKey|Atelier initial|Titre en cours|25 mL|Comparaison|NOTE SANS CHOIX/u);
  });
});
