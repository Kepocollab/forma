import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionHarness } from "./sessionTestHarness";

const prompt = "Mes essais de teinture au brou de noix";
const heading = 'root = Surface([head])\nhead = SurfaceHeader("Teinture")';
const child = 'tool = DataTable("Bains", ["Nom", "Temps"], [first])\nfirst = TableRow("a", ["Lin", "8 min"])';
const full = heading.replace("[head]", "[head, tool]") + "\n" + child;
const missing = heading.replace("[head]", "[head, tool]");

const delta = (delta: string) => "event: delta\ndata: " + JSON.stringify({ delta }) + "\n\n";
const done = 'event: done\ndata: {"ok":true}\n\n';
const error = 'event: error\ndata: {"error":{"type":"stream_error","message":"test"}}\n\n';

async function run(raw: string) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(raw, { headers: { "Content-Type":"text/event-stream" } })));
  const h = createSessionHarness();
  h.ctx.mode.current="live";
  const seen: string[] = [];
  h.ctx.setCode = code => { seen.push(code); h.screen.code = code; };
  const stage=h.ctx.stage;
  h.ctx.stage = workspace => { seen.push(workspace.code); stage(workspace); };
  await h.actions.startSurface({prompt});
  return { h, seen, id: h.activeId.current };
}

afterEach(() => vi.unstubAllGlobals());
describe("a heading is not a tool", () => {
  it.each([
    delta(heading) + done,
    delta('root = Surface([empty])\nempty = ControlPanel("DataTable()", [])') + done,
    delta(missing) + error,
    delta(heading + "\n" + child) + done,
    delta(heading.replace("[head]", "[head, other]") + '\nother = SurfaceHeader("Encore")') + error,
  ])("keeps the request editable, never publishing or saving a shell (%#)", async raw => {
    const { h, seen, id } = await run(raw);
    expect(seen.filter(Boolean)).toEqual([]);
    expect(h.registry.get(id)).toMatchObject({phase:"error",lastRenderable:""});
    expect(h.find(id)).toMatchObject({code:"",run:{prompt}});
  });
  it("publishes the first complete object and keeps it on a later error", async () => {
    const {h, seen, id} = await run(delta(missing+"\n") + delta(child) + error);
    expect(seen.filter(Boolean).every(code => code.includes('TableRow('))).toBe(true);
    expect(h.registry.get(id)).toMatchObject({phase:"error",lastRenderable:full});
    expect(h.find(id)?.code).toBe(full);
  });
  it("keeps a single self-contained object without requiring a heading", async () => {
    const single='root = Surface([tool])\n'+child;
    const {h,id} = await run(delta(single)+done);
    expect(h.registry.get(id)).toMatchObject({phase:"done",lastRenderable:single});
  });
});
