import { describe, expect, it } from "vitest";
import { exportWorkspaceBundle } from "@/hooks/sessionExports";
import { buildMarkdownExport } from "./exportSurface";
import { readBackup, writeBackup } from "./localBackup";
import { parseImportedOpenUiSnapshot } from "./openuiImport";
import { parseFormaProgram } from "./openuiParser";
import { decodeShareHash } from "./shareLink";
import type { SavedWorkspace } from "./workspaceStore";

const measure = [
  '$days = 7',
  '$ticks = "{}"',
  'lead = DayMeasure("Délai", $days, 30, "fr", [{id:"r", label:"Réception", daysBefore:4}], $ticks)',
];
const project = [
  'plan = ProjectPlan("Atelier", "2027-03-03", [brief], $view, $selected, "2027-03-04", "fr", 8, $order)',
  '$view = "diagram"', '$selected = "brief"', '$order = ""', '$status = "done"',
  'brief = PlanTask("brief", "Maquette", 2, [], $status, "scan")',
];
const mixed = ["root = Surface([plan, lead])", ...project, ...measure].join("\n");
const single = ["root = Surface([lead])", ...measure].join("\n");
const unused = '\nold = MetricStrip([oldTotal])\noldTotal = MetricTile("Ancien total", @FormatCurrency(1200))';
const note = "Confidentiel : brouillon du tarif.";
const state = { $days: 3, $ticks: JSON.stringify({ r: true }) };
function space(code: string): SavedWorkspace {
  return { id: "test", title: "Atelier", scenarioId: "custom", state, note, code, patchCount: 2, updatedAt: 1 };
}

// Stop at Forma's real disclosure check: no clipboard, download or network.
async function offered(code: string, kind: "copy-share-link" | "download-openui" | "download-markdown", extra?: Partial<SavedWorkspace>) {
  let payload: string | undefined;
  await exportWorkspaceBundle({ ...space(code), ...extra }, kind, (_id, _kind, content) => {
    payload = content;
    return { allowed: false };
  }, () => undefined);
  return payload;
}

describe("The summary keeps the promise made in the export menu", () => {
  it("keeps both displayed tools but not the private note when a project includes a day measure", async () => {
    expect(parseImportedOpenUiSnapshot(mixed).ok).toBe(true);
    const brief = await offered(mixed, "download-markdown");
    expect(brief).toContain("Maquette");
    expect(brief).toContain("3 j");
    expect(brief).toContain("Réception");
    expect(brief).not.toContain(note);
  });

  it("keeps the note when the stand-alone instrument promises it", () => {
    expect(buildMarkdownExport(space(single))).toContain(note);
  });
});

describe("Reopening an export from a generated surface with unused blocks", () => {
  const code = single + unused;
  it("does not relax import checks on somebody else's unfiltered file", () => {
    expect(parseFormaProgram(code).meta.orphaned).toContain("old");
    expect(parseImportedOpenUiSnapshot(code).ok).toBe(false);
  });

  it("reopens the link with the edited measure, checked milestone and declared note", async () => {
    const link = await offered(code, "copy-share-link");
    const result = await decodeShareHash(link ?? "");
    expect(result).toMatchObject({ ok: true, note });
    if (!result.ok) return;
    expect(parseFormaProgram(result.code).stateDeclarations).toMatchObject(state);
    expect(result.code).toContain("Réception");
    expect(result.code).not.toContain("Ancien total");
  });

  it("reopens the .openui with current values, no stale block and no note", async () => {
    const file = await offered(code, "download-openui");
    const result = parseImportedOpenUiSnapshot(file ?? "");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(parseFormaProgram(result.code).stateDeclarations).toMatchObject(state);
    expect(result.code).toContain("Réception");
    expect(file).not.toContain("Ancien total");
    expect(file).not.toContain(note);
  });

  it("restores a private .forma without touching the original or dropping live data and drafts", () => {
    const original = space(mixed + unused);
    const forms = { project: { mode: "add", title: "Atelier", start: "2027-03-03",
      task: { name: "Essai", duration: "2", status: "todo", after: [], fixed: false } } };
    const restored = readBackup(writeBackup(original, forms));
    expect(restored).toMatchObject({ localOnly: true, note, state, forms, patchCount: 2 });
    expect(restored?.code).toContain("Maquette");
    expect(restored?.code).toContain("Réception");
    expect(restored?.code).not.toContain("Ancien total");
    expect(original.code).toBe(mixed + unused);
  });

  it.each(["copy-share-link", "download-openui"] as const)("never releases a malformed or private tool via %s", async kind => {
    expect(await offered("root = Surface([missing])" + unused, kind)).toBeUndefined();
    expect(await offered(mixed + unused, kind, { localOnly: true })).toBeUndefined();
  });
});
