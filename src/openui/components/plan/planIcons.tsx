import {
  Box, CalendarDays, ChartGantt, Circle, CircleCheck, CircleDashed, CircleDot, Clapperboard, Flag, FlaskConical, Layers2,
  Columns3, Megaphone, Network, PenLine, Scan, Users, Workflow, type LucideIcon,
} from "lucide-react";
import type { PlanView, TaskStatus } from "@/plan/planTypes";

const TASK_ICONS: Record<string, LucideIcon> = {
  scan: Scan, box: Box, "flask-conical": FlaskConical, clapperboard: Clapperboard, flag: Flag, megaphone: Megaphone,
  "pen-line": PenLine, users: Users, "circle-dot": CircleDot,
};

export const VIEW_ICONS: Record<PlanView, LucideIcon> = {
  diagram: Workflow, planning: ChartGantt, blocks: Layers2, kanban: Columns3, calendar: CalendarDays, mindmap: Network,
};

export const LANE_ICONS: Record<TaskStatus, LucideIcon> = { todo: Circle, doing: CircleDashed, done: CircleCheck };

export function TaskIcon({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  const Icon = TASK_ICONS[name] ?? CircleDot;
  return <Icon aria-hidden="true" width={size} height={size} strokeWidth={1.75} className={className} />;
}
