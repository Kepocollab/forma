import { defineAction } from "@openuidev/react-lang";
import { z } from "zod";

/**
 * Custom `@Actions` for Forma surfaces. The host receives them through
 * `<Renderer onAction />` as `{ type, params }` and executes the host action.
 */

export const CopySummary = defineAction({
  name: "CopySummary",
  description:
    "Copy a titled summary to the clipboard. The host formats params.title as a heading and params.body below it.",
  params: z.object({ title: z.string(), body: z.string() }),
});

export const PatchSurface = defineAction({
  name: "PatchSurface",
  description:
    "Apply an in-place host patch to the current surface. patchId names the patch, label is the short text shown in the UI.",
  params: z.object({ patchId: z.string(), label: z.string() }),
});
