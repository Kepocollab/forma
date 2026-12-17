import { TrialContext } from "./TrialContext";
import { MAX_TASK_DAYS } from "@/plan/planSchedule";
import { blockScale } from "@/plan/planProgram";
import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isReactiveAssign } from "@openuidev/lang-core";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import { isPlanView, type PlanLang, type PlanView } from "@/plan/planTypes";
import { IdeaListContext, IdeaRegistryContext, type IdeaRegistry, type PlanIdeaEntry } from "./ideaContext";
import { ManualProject } from "./ManualProject";
import { PlanContext } from "./planContext";
import { PlanIdea } from "./PlanIdea";
import { planLabels } from "./planLabels";
import { PlanStage } from "./PlanStage";
import { PlanTask } from "./PlanTask";
import { usePlanModel } from "./usePlanModel";

function taskIdsOf(tasks: unknown): string[] {
  if (!Array.isArray(tasks)) return [];
  return tasks.flatMap((node) => {
    if (!node || typeof node !== "object" || !("props" in node)) return [];
    const props = (node as { props?: { id?: unknown } }).props;
    return typeof props?.id === "string" ? [props.id] : [];
  });
}

/**
 * One project, four live renders over the same data: a dependency diagram that morphs into a
 * schedule, sculptable blocks, and a magnetic Kanban (plus calendar and mind-map extensions).
 * Durations and statuses live in each PlanTask's $state; the view and the selection in $view and $selected.
 */
export const ProjectPlan = defineComponent({
  name: "ProjectPlan",
  description:
    'A living project plan. title, start (ISO date of day 1), tasks (PlanTask refs in display order), view bound to $view ("diagram" | "planning" | "blocks" | "kanban" | "calendar" | "mindmap"), selected task id bound to $selected, baseline ISO release date for the delta, lang ("fr" | "en") and scale (max days a block tower shows, default 8) and order bound to $order (comma-separated task ids, the Kanban order; "" keeps task order), and ideas (PlanIdea refs for the mind map). It is the whole surface: never add a SurfaceHeader next to it.',
  props: z.object({
    title: z.string(),
    start: z.string(),
    tasks: z.array(PlanTask.ref),
    view: reactive(z.string().optional()),
    selected: reactive(z.string().optional()),
    baseline: z.string().optional(),
    lang: z.string().optional(),
    scale: z.number().optional(),
    order: reactive(z.string().optional()),
    ideas: z.array(PlanIdea.ref).optional(),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const host = useFormaHost();
    const source = bindSource?.();
    const openTrial = useContext(TrialContext)?.open;
    const manual = source?.["data-openui-source"] === "manualProject";
    const title = manual && host?.manualProject ? host.manualProject.title : props.title;
    const orderIds = taskIdsOf(props.tasks);
    const start = typeof props.start === "string" ? props.start : "";
    const viewField = useStateField("view", props.view);
    const selectedField = useStateField("selected", props.selected);
    const lang: PlanLang = props.lang === "fr" ? "fr" : "en";
    const selectedValue = typeof selectedField.value === "string" ? selectedField.value : "";
    const writeSelectedRef = useRef(selectedField.setValue);
    writeSelectedRef.current = selectedField.setValue;
    const writeSelected = useCallback((id: string) => writeSelectedRef.current(id), []);
    const orderField = useStateField("order", props.order);
    const laneOrder = typeof orderField.value === "string" && orderField.value ? orderField.value.split(",").filter(Boolean) : [];
    const writeOrderRef = useRef(orderField.setValue);
    writeOrderRef.current = orderField.setValue;
    const writeLaneOrder = useCallback((ids: string[]) => writeOrderRef.current(ids.join(",")), []);
    const fallbackScale = typeof props.scale === "number" && props.scale >= 4 ? Math.min(MAX_TASK_DAYS, Math.round(props.scale)) : 8;
    const model = usePlanModel({
      start, orderIds, selectedValue, writeSelected,
      laneOrder, writeLaneOrder, maxDays: fallbackScale, readOnly: !!host?.readOnly,
    });
    const scale = typeof props.scale === "number" && props.scale >= 4
      ? Math.min(MAX_TASK_DAYS, Math.round(props.scale))
      : Math.min(MAX_TASK_DAYS, blockScale(model.entries));
    // A reactive $view is still unhydrated in a static render; let the person's own
    // plan start on the readable planning view when no view binding is supplied.
    const boundView = isReactiveAssign(props.view);
    const view: PlanView = isPlanView(viewField.value) ? viewField.value : boundView ? "diagram" : "planning";
    const writeViewRef = useRef(viewField.setValue);
    writeViewRef.current = viewField.setValue;
    const setView = useCallback((next: PlanView) => writeViewRef.current(next), []);

    const [ideaMap, setIdeaMap] = useState<ReadonlyMap<string, PlanIdeaEntry>>(new Map());
    const ideaRegistry = useMemo<IdeaRegistry>(() => ({
      register: (entry) => setIdeaMap((prev) => {
        const current = prev.get(entry.id);
        if (current && current.label === entry.label && current.parent === entry.parent) return prev;
        return new Map(prev).set(entry.id, entry);
      }),
      remove: (id) => setIdeaMap((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev);
        next.delete(id);
        return next;
      }),
    }), []);
    const ideas = useMemo(() => [...ideaMap.values()], [ideaMap]);
    const rootRef = useRef<HTMLElement | null>(null);
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
      const el = rootRef.current;
      if (!el) return;
      const measure = () => setWidth(el.clientWidth);
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    const stage = model.schedule && width > 0 ? (
      <PlanStage
        title={title}
        manual={manual}
        openTrial={openTrial ?? undefined}
        model={model}
        view={view}
        setView={setView}
        labels={planLabels(lang)}
        lang={lang}
        baseline={typeof props.baseline === "string" ? props.baseline : ""}
        scale={scale}
        width={width}
      />
    ) : <div className="fp-pending" aria-busy="true" />;
    const ready = orderIds.length === model.entries.length && (!orderIds.length || model.schedule);

    return (
      <section
        {...source}
        ref={rootRef}
        className="fp forma-reveal tabular-nums"
        data-view={view}
        aria-label={typeof title === "string" ? title : undefined}
      >
        <PlanContext.Provider value={model.registry}>
          <IdeaRegistryContext.Provider value={ideaRegistry}>
            <div hidden>{renderNode(props.tasks ?? [])}{renderNode(props.ideas ?? [])}</div>
          </IdeaRegistryContext.Provider>
        </PlanContext.Provider>
        <IdeaListContext.Provider value={ideas}>
          {manual && ready && !openTrial ? (
            <ManualProject
              plan={{ title, start, lang, view, tasks: model.entries, selected: model.selected, order: model.order, ideas }}
              commit={host?.readOnly || host?.run?.status === "running" ? undefined : host?.manualProject?.commit}
            >
              {orderIds.length > 0 ? stage : null}
            </ManualProject>
          ) : stage}
        </IdeaListContext.Provider>
      </section>
    );
  },
});
