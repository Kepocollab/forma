export type TaskStatus = "todo" | "doing" | "done";
export type PlanLang = "fr" | "en";
export type PlanView = "diagram" | "planning" | "blocks" | "kanban" | "calendar" | "mindmap";

export const PLAN_VIEWS: readonly PlanView[] = ["diagram", "planning", "blocks", "kanban", "calendar", "mindmap"];
export const TASK_STATUSES: readonly TaskStatus[] = ["todo", "doing", "done"];

export interface PlanTaskSpec {
  id: string;
  name: string;
  days: number;
  after: string[];
  status: TaskStatus;
  icon: string;
  fixed: boolean;
  /** Optional bounded edge overlaps: parent task id -> integer overlap days (>= 0). */
  overlaps?: Record<string, number>;
}

export interface ScheduledTask extends PlanTaskSpec {
  startDay: number;
  endDay: number;
  start: string;
  end: string;
  rank: number;
}

export type PlanIssue =
  | { kind: "cycle"; ids: string[] }
  | { kind: "unknown-dependency"; id: string; missing: string }
  | { kind: "duplicate-id"; id: string }
  | { kind: "invalid-date"; value: string }
  | { kind: "invalid-duration"; id: string }
  | { kind: "invalid-overlap"; id: string; parent: string }
  | { kind: "empty" };

/** Parses compact "parent:days,other:days" string or record into a clean overlap map. */
export function parseOverlaps(raw: unknown): Record<string, number> {
  if (!raw) return {};
  if (typeof raw === "string") {
    const out: Record<string, number> = {};
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const colon = trimmed.indexOf(":");
      if (colon <= 0) continue;
      const parent = trimmed.slice(0, colon).trim();
      const num = Number(trimmed.slice(colon + 1).trim());
      if (parent && Number.isFinite(num)) out[parent] = num;
    }
    return out;
  }
  if (typeof raw === "object" && !Array.isArray(raw)) {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (k && typeof v === "number" && Number.isFinite(v)) out[k] = v;
    }
    return out;
  }
  return {};
}

/** Formats an overlap map deterministically as "parent:days,..." (empty when all zero). */
export function formatOverlaps(overlaps?: Record<string, number>): string {
  if (!overlaps) return "";
  return Object.entries(overlaps)
    .filter(([k, v]) => k.length > 0 && Number.isInteger(v) && v > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v}`)
    .join(",");
}

export interface PlanSchedule {
  start: string;
  tasks: ScheduledTask[];
  byId: Map<string, ScheduledTask>;
  topo: string[];
  sinkId: string;
  releaseDay: number;
  release: string;
}

export type ScheduleResult = { ok: true; schedule: PlanSchedule } | { ok: false; issues: PlanIssue[] };

export function isTaskStatus(value: unknown): value is TaskStatus {
  return value === "todo" || value === "doing" || value === "done";
}

export function isPlanView(value: unknown): value is PlanView {
  return typeof value === "string" && (PLAN_VIEWS as readonly string[]).includes(value);
}
