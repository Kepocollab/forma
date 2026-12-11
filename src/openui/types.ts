import type { action } from "@openuidev/react-lang";
import type { z } from "zod";

/**
 * One action value written in OpenUI Lang, e.g. `@CopySummary(title, body)` or
 * `@ToAssistant("Refine this plan", { surface: "runway" })`.
 */
export type ActionValue = z.infer<ReturnType<typeof action>>;
