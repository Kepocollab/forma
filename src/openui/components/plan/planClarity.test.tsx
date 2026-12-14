import { readFileSync } from "node:fs";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { schedulePlan } from "@/plan/planSchedule";
import type { PlanLang, PlanTaskSpec, PlanView } from "@/plan/planTypes";
import { BlocksView } from "./BlocksView";
import { CalendarView } from "./CalendarView";
import { DiagramView } from "./DiagramView";
import { KanbanView } from "./KanbanView";
import { MindMapView } from "./MindMapView";
import { PlanCheckButton } from "./PlanCheckButton";
import { PlanFooter } from "./PlanFooter";
import { planLabels } from "./planLabels";
import { PlanStage, type ViewProps } from "./PlanStage";
import type { PlanModel } from "./usePlanModel";

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useCallback: <T,>(fn: T) => fn,
  useMemo: <T,>(fn: () => T) => fn(),
  useRef: <T,>(initial: T) => ({ current: initial }),
  useState: <T,>(initial: T | (() => T)) => [
    typeof initial === "function" ? (initial as () => T)() : initial,
    () => undefined,
  ] as const,
  useEffect: () => undefined,
  useLayoutEffect: () => undefined,
  useContext: <T,>(ctx: { _currentValue: T }) => ctx._currentValue,
}));

vi.mock("./useSceneBox", () => ({
  useSceneBox: () => ({ sceneRef: { current: null }, box: { w: 960, h: 320, ox: 0, oy: 0 } }),
}));

function sampleTasks(fixedSink = true): PlanTaskSpec[] {
  return [
    { id: "brief", name: "Brief", days: 2, after: [], status: "done", icon: "circle-dot", fixed: false },
    { id: "proto", name: "Prototype", days: 5, after: ["brief"], status: "todo", icon: "circle-dot", fixed: false },
    { id: "film", name: "Film", days: 4, after: ["brief"], status: "doing", icon: "circle-dot", fixed: false },
    { id: "launch", name: "Launch", days: fixedSink ? 1 : 2, after: ["proto", "film"], status: "todo", icon: "flag", fixed: fixedSink },
  ];
}

function makeModel(overrides: Partial<PlanModel> = {}, fixedSink = true): PlanModel {
  const result = schedulePlan("2027-05-01", sampleTasks(fixedSink));
  if (!result.ok) throw new Error("Invalid test plan");
  return {
    readOnly: false,
    registry: { register: () => undefined, remove: () => undefined },
    entries: [],
    schedule: result.schedule,
    issues: 0,
    selected: "proto",
    order: ["brief", "proto", "film", "launch"],
    draft: null,
    preview: vi.fn(),
    commit: vi.fn(),
    cancel: vi.fn(),
    setDays: vi.fn(),
    setStatus: vi.fn(),
    select: vi.fn(),
    ...overrides,
  };
}

function viewProps(view: PlanView, lang: PlanLang = "en", model = makeModel(), width = 1024): ViewProps {
  return {
    title: "Launch plan",
    manual: false,
    model,
    view,
    setView: vi.fn(),
    labels: planLabels(lang),
    lang,
    baseline: "2027-05-02",
    scale: 8,
    width,
    mobile: width <= 520,
    ticket: model.selected,
    setTicket: vi.fn(),
  };
}

function findByType<T>(node: ReactNode, match: (el: ReactElement<Record<string, unknown>>) => boolean, out: ReactElement<Record<string, unknown>>[] = []) {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const child of node) findByType<T>(child, match, out);
    return out;
  }
  if (isValidElement<Record<string, unknown>>(node)) {
    if (match(node)) out.push(node);
    if (node.props.children) findByType<T>(node.props.children as ReactNode, match, out);
  }
  return out;
}

describe("ProjectPlan visual hierarchy, header/footer separation, and 1-click checkboxes", () => {
  it("separates Planned finish from delta pill, shows slack/Critical, and removes spare/1-block-1-day noise", () => {
    const finishStage = renderToStaticMarkup(<PlanStage {...viewProps("blocks", "en", makeModel({}, false))} />);
    expect(finishStage).toContain("Planned finish");
    expect(finishStage).toContain("+7 days");

    const enHtml = renderToStaticMarkup(<PlanStage {...viewProps("blocks", "en")} />);
    expect(enHtml).toContain("Planned launch");
    expect(enHtml).toContain("+6 days");
    expect(enHtml).toContain("1 / 4 done");
    expect(enHtml).toContain("Mark done");
    expect(enHtml).toContain("Critical");
    expect(enHtml).toContain("5 days");
    expect(enHtml).not.toContain("spare");
    expect(enHtml).not.toContain("1 block = 1 day");
    expect(enHtml).not.toContain("<select");

    const diagramStage = renderToStaticMarkup(<PlanStage {...viewProps("diagram", "en")} />);
    expect(diagramStage).not.toContain("fp-switch");

    const planningHtml = renderToStaticMarkup(<DiagramView {...viewProps("planning", "en")} />);
    expect(planningHtml).toContain('class="fp-time-outside"');
    expect(planningHtml).toContain(">Milestone</span>");

    const onTrackProps = { ...viewProps("blocks", "en"), baseline: "2027-05-08" };
    expect(renderToStaticMarkup(<PlanStage {...onTrackProps} />)).toContain("On track");
    const targetProps = { ...viewProps("blocks", "en"), baseline: "" };
    expect(renderToStaticMarkup(<PlanStage {...targetProps} />)).toContain("Target date");

    const slackModel = makeModel({ selected: "film" });
    const filmFooter = renderToStaticMarkup(<PlanFooter {...viewProps("blocks", "en", slackModel)} />);
    expect(filmFooter).toContain("1 day slack");

    const frHtml = renderToStaticMarkup(<PlanStage {...viewProps("blocks", "fr")} />);
    expect(frHtml).toContain("+6 jours");
    expect(frHtml).toContain("1 / 4 terminé");
    expect(frHtml).toContain("Terminer");
    expect(frHtml).toContain("Critique");
  });

  it.each(["diagram", "planning", "blocks", "kanban", "calendar", "mindmap"] as const)(
    "renders unmistakable role=checkbox toggles with zero circle-dot bullseyes in %s view",
    (view) => {
      const model = makeModel();
      const props = viewProps(view, "en", model);
      const html = renderToStaticMarkup(
        view === "diagram" || view === "planning"
          ? <DiagramView {...props} />
          : view === "blocks"
            ? <BlocksView {...props} />
            : view === "kanban"
              ? <KanbanView {...props} />
              : view === "calendar"
                ? <CalendarView {...props} />
                : <MindMapView {...props} />,
      );
      expect(html).toContain('role="checkbox"');
      expect(html).toContain('aria-checked="true"');
      expect(html).toContain('aria-checked="false"');
      expect(html).toContain("forma-tick-draw");
      expect(html).toContain('data-done="true"');
      expect(html).not.toContain("lucide-circle-dot");
    },
  );

  it("toggles task completion in 1 click (todo <-> done) across PlanCheckButton and all 6 views + footer", () => {
    const onToggle = vi.fn();
    const stopPropagation = vi.fn();
    const tree = PlanCheckButton({
      task: { id: "proto", name: "Prototype", status: "todo" },
      lang: "en",
      onToggle,
    });
    const btn = findByType(tree, (el) => el.type === "button")[0]!;
    expect(btn.props.role).toBe("checkbox");
    expect(btn.props["aria-checked"]).toBe(false);
    (btn.props.onPointerDown as (e: unknown) => void)({ stopPropagation, clientX: 10, clientY: 10 });
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    (btn.props.onClick as (e: unknown) => void)({ stopPropagation, currentTarget: null, clientX: 10, clientY: 10 });
    expect(stopPropagation).toHaveBeenCalledTimes(2);
    expect(onToggle).toHaveBeenCalledWith("done");

    const doneBtn = findByType(
      PlanCheckButton({ task: { id: "brief", name: "Brief", status: "done" }, lang: "en", onToggle }),
      (el) => el.type === "button",
    )[0]!;
    expect(doneBtn.props["aria-checked"]).toBe(true);
    (doneBtn.props.onClick as (e: unknown) => void)({ stopPropagation, currentTarget: null, clientX: 10, clientY: 10 });
    expect(onToggle).toHaveBeenCalledWith("todo");

    const model = makeModel();
    const trees = [
      BlocksView(viewProps("blocks", "en", model)),
      DiagramView(viewProps("diagram", "en", model)),
      KanbanView(viewProps("kanban", "en", model)),
      CalendarView(viewProps("calendar", "en", model)),
      MindMapView(viewProps("mindmap", "en", model)),
      PlanFooter(viewProps("blocks", "en", model)),
    ];
    for (const viewTree of trees) {
      const checks = findByType(viewTree, (el) => el.type === PlanCheckButton);
      expect(checks.length).toBeGreaterThanOrEqual(1);
      (checks[0]!.props.onToggle as (next: "todo" | "done") => void)("done");
    }
    expect(model.setStatus).toHaveBeenCalledTimes(trees.length);
  });

  it("enforces zero slop purple, overrides --ink-data to --signal, kills dotted underline, and keeps >= 12px", () => {
    const planCss = readFileSync(new URL("../../../styles/plan.css", import.meta.url), "utf8");
    expect(planCss).toContain("--ink-data: var(--signal)");
    expect(planCss).toContain(".fp .fp-bottom .fp-days-entry");
    expect(planCss).toContain("text-decoration: none");
    for (const file of ["plan.css", "plan-views.css", "plan-responsive.css", "releaseSeek.css"]) {
      const css = readFileSync(new URL(`../../../styles/${file}`, import.meta.url), "utf8");
      expect(css.toLowerCase()).not.toContain("#b983ff");
      expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(css).not.toContain("rgba(");
      for (const match of css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
        expect(Number(match[1])).toBeGreaterThanOrEqual(12);
      }
    }
  });
});
