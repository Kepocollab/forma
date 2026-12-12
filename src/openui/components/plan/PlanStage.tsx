import { useEffect, useRef, useState } from "react";
import { dayDiff, formatDay, formatDelta } from "@/plan/planDates";
import type { PlanLang, PlanView } from "@/plan/planTypes";
import { BlocksView } from "./BlocksView";
import { CalendarView } from "./CalendarView";
import { DiagramView } from "./DiagramView";
import { KanbanView } from "./KanbanView";
import { MindMapView } from "./MindMapView";
import { PlanFamilyOptions } from "./PlanFamilyOptions";
import { PlanFooter } from "./PlanFooter";
import type { PlanLabels } from "./planLabels";
import { ViewMenu } from "./ViewMenu";
import type { PlanModel } from "./usePlanModel";

export interface StageProps {
  title: string;
  manual?: boolean;
  model: PlanModel;
  view: PlanView;
  setView: (view: PlanView) => void;
  labels: PlanLabels;
  lang: PlanLang;
  baseline: string;
  scale: number;
  width: number;
}

export interface ViewProps extends StageProps {
  mobile: boolean;
  ticket: string;
  setTicket: (id: string) => void;
}

function useChangedFlag(value: string, quiet: boolean): number {
  const [stamp, setStamp] = useState(0);
  const prev = useRef(value);
  useEffect(() => {
    if (prev.current === value) return;
    prev.current = value;
    if (!quiet) setStamp((n) => n + 1);
  }, [value, quiet]);
  return stamp;
}

export function PlanStage(props: StageProps) {
  const { model, view, labels, lang, baseline, width } = props;
  const schedule = model.schedule;
  const mobile = width <= 520;
  const [ticket, setTicket] = useState("");
  useEffect(() => setTicket(""), [model.selected]);
  const release = schedule ? formatDay(schedule.release, lang) : "";
  const gesture = model.draft !== null && !model.draft.committed;
  const dateStamp = useChangedFlag(release, gesture);
  if (!schedule) {
    if (model.issues === 0) return null;
    return (
      <div className="fp-main">
        <p role="status" data-testid="plan-invalid-notice" className="fp-invalid">{labels.invalidPlan}</p>
      </div>
    );
  }
  const sink = schedule.byId.get(schedule.sinkId);
  const delta = baseline ? dayDiff(baseline, schedule.release) : 0;
  const viewProps: ViewProps = { ...props, mobile, ticket: ticket || model.selected, setTicket };
  const family = view === "planning" || view === "diagram" ? "diagram" : view;

  return (
    <div className="fp-main">
      <header className="fp-head">
        <div className="fp-hero">
          <span className="fp-label">{sink?.fixed ? labels.release : labels.finish}</span>
          <div className="fp-stat">
            <strong key={dateStamp} className={dateStamp > 0 ? "fp-date fp-date-in" : "fp-date"}>{release}</strong>
            {delta !== 0 ? <span className="fp-delta">{formatDelta(delta, lang)}</span> : null}
          </div>
        </div>
        <div className="fp-options">
          <ViewMenu view={view} setView={props.setView} labels={labels} currentLabel={props.manual} />
          {(!props.manual || family !== "diagram") && <PlanFamilyOptions family={family} {...viewProps} />}
        </div>
      </header>
      {model.issues > 0 ? <p role="status" data-testid="plan-invalid-notice" className="fp-invalid">{labels.invalidPlan}</p> : null}
      {view === "diagram" || view === "planning" ? <DiagramView {...viewProps} /> : null}
      {view === "blocks" ? <BlocksView {...viewProps} /> : null}
      {view === "kanban" ? <KanbanView {...viewProps} /> : null}
      {view === "calendar" ? <CalendarView {...viewProps} /> : null}
      {view === "mindmap" ? <MindMapView {...viewProps} /> : null}
      <PlanFooter {...viewProps} />
    </div>
  );
}
