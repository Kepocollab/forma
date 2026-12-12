import { z } from "zod";
import { categories } from "@/ledger/classify";
import { TASK_STATUSES } from "@/plan/planTypes";

export const entryDraft = z.strictObject({
  amount: z.string().max(20), date: z.string().max(10), category: z.enum(categories),
});
export const projectDraft = z.strictObject({
  mode: z.enum(["add", "edit", "project"]), title: z.string(), start: z.string().max(10),
  task: z.strictObject({ id: z.string().optional(), name: z.string(), duration: z.string(),
    status: z.enum(TASK_STATUSES), after: z.array(z.string()), fixed: z.boolean() }),
});

const slot = z.string().regex(/^(?:project|expense:\d{4}-\d{2}:(?:new|\d+))$/);
export const backupForms = z.record(slot, z.union([projectDraft, entryDraft])).refine(forms =>
  Object.entries(forms).every(([name, data]) => name === "project" ? "mode" in data : "amount" in data),
);
