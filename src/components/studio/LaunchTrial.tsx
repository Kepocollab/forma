import { useRef, useState } from "react";
import { Renderer } from "@openuidev/react-lang";
import { formaLibrary } from "@/openui/library";
import { TrialContext } from "@/openui/components/plan/TrialContext";
import { launchTrial } from "@/plan/launchTrial";
import type { ManualProject } from "@/plan/manualProject";
import type { PlanLang } from "@/plan/planTypes";
import { SurfaceErrorBoundary } from "../SurfaceErrorBoundary";
import "@/styles/launchTrial.css";
import "@/styles/releaseSeek.css";

interface Props {
  lang: PlanLang;
  visible: boolean;
  onOpen: (project: ManualProject) => void;
}

/** Keep the OpenUI store mounted while the user types. No draft or workspace
 * is created until they explicitly take the current schedule into the editor. */
export function LaunchTrial({ lang, visible, onOpen }: Props) {
  const [project] = useState(() => launchTrial(lang));
  const latest = useRef(project.initialState);
  const open = () => onOpen({ ...project, initialState: { ...project.initialState, ...latest.current } });
  return (
    <div hidden={!visible} className="fs-try" data-ink="iris" data-testid="launch-trial">
      <SurfaceErrorBoundary>
        <TrialContext.Provider value={{ open, baseline: project.baseline }}>
          <Renderer
            response={project.code}
            library={formaLibrary}
            initialState={project.initialState}
            isStreaming={false}
            publishObservability={false}
            onAction={() => undefined}
            onStateUpdate={(state) => { latest.current = state; }}
          />
        </TrialContext.Provider>
      </SurfaceErrorBoundary>
    </div>
  );
}
