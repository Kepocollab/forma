import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { readQuotes } from "../impact/quoteModel";
import { decideQuote } from "../impact/quoteReply";
import { analyzeSourcesForWorkspace } from "../impact/sourceDispatcher";
import { importLocalFile } from "./index";

it("replays the README quote comparison using the downloadable CSV, without a prompt", async () => {
  const csv = readFileSync(resolve(__dirname, "../../../examples/print-quotes.csv"), "utf8");
  const file = new File([csv], "print-quotes.csv", { type: "text/csv" });
  const { source, excerpts } = await importLocalFile(file, "demo");
  const result = analyzeSourcesForWorkspace({
    workspaceId: "demo", requestId: "compare", sources: [source], excerpts, prompt: "",
  });
  if (result.mode !== "create" || result.domain !== "quotes") throw new Error("CSV did not open a quote comparison");

  const { code, initialState } = result.surface;
  const decision = (state: Record<string, unknown> = {}) => {
    const model = readQuotes(code, { ...initialState, ...state });
    if (!model) throw new Error("Cannot reconstruct the comparison from OpenUI state");
    return decideQuote(model);
  };
  expect(decision().winner).toMatchObject({ name: "Nova", totalCents: 23000, deliveryDays: 6 });
  const fourDays = decision({ $filterDelay: true, $maxDays: 4 });
  expect(fourDays.winner).toMatchObject({ name: "Orbe", totalCents: 23100, deliveryDays: 4 });
  expect(fourDays).toMatchObject({ earlierDays: 1, extra: 1400, faster: { name: "Atlas", totalCents: 24500 } });
  expect(decision({ $filterDelay: true, $maxDays: 3 }).winner).toMatchObject({ name: "Atlas", deliveryDays: 3 });
  expect(decision({ $filterDelay: true, $maxDays: 2 }).winner).toBeNull();
});
