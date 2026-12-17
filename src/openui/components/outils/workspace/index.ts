/* Public exports for the 3 Google Workspace OpenUI tools (Gmail, Drive, Calendar). */
export { GmailStack } from "./GmailStack";
export { DriveTray } from "./DriveTray";
export { CalendarPlanner } from "./CalendarPlanner";
export * from "./workspaceLogic";

import { GmailStack } from "./GmailStack";
import { DriveTray } from "./DriveTray";
import { CalendarPlanner } from "./CalendarPlanner";

export const WORKSPACE_COMPONENTS = [GmailStack, DriveTray, CalendarPlanner] as const;
