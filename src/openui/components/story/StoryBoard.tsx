import { defineComponent, useIsStreaming } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import { StoryShot } from "./StoryShot";

const COPY = {
  fr: { ready: "Storyboard prêt", making: (n: number) => `Création du plan ${n}`, paused: "En pause", stop: "Arrêter", again: "Régénérer", resume: "Relancer", },
  en: { ready: "Storyboard ready", making: (n: number) => `Creating shot ${n}`, paused: "Paused", stop: "Stop", again: "Regenerate", resume: "Run again", },
};

/** A storyboard: label, title, total length in seconds and its shots, revealed one by one as they stream in. */
export const StoryBoard = defineComponent({
  name: "StoryBoard",
  description: 'A short-film storyboard as the whole surface: label (e.g. "Film de lancement"), title (e.g. "Forma en 15 s"), total seconds, shots (StoryShot refs in order, contiguous time ranges from 0 to total) and lang ("fr" | "en"). Never add a SurfaceHeader next to it.',
  props: z.object({
    label: z.string(),
    title: z.string(),
    total: z.number(),
    shots: z.array(StoryShot.ref),
    lang: z.string().optional(),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const streaming = useIsStreaming();
    const host = useFormaHost();
    const copy = props.lang === "en" ? COPY.en : COPY.fr;
    const shots = Array.isArray(props.shots) ? props.shots : [];
    const run = host?.run ?? null;
    const running = run?.status === "running" || (run === null && streaming);
    const total = Math.max(run?.total ?? host?.progress?.total ?? shots.length, shots.length);
    const done = Math.min(shots.length, total);
    const stopped = !running && (run?.status === "stopped" || run?.status === "error" || done < total);
    const status = running ? copy.making(Math.min(total, done + 1)) : stopped ? copy.paused : copy.ready;
    const action = running ? copy.stop : stopped ? copy.resume : copy.again;
    const missing = Math.max(0, total - shots.length);
    const onAction = () => {
      if (!host || host.readOnly) return;
      if (running) host.stop();
      else host.regenerate();
    };

    return (
      <section {...(bindSource ? bindSource() : {})} className="fs forma-reveal tabular-nums" aria-label={props.title}>
        <div className="fs-main">
          <header className="fs-head">
            <div>
              <span className="fs-label">{props.label}</span>
              <strong className="fs-title">{props.title}</strong>
            </div>
            {done > 0 ? <span className="fs-part" aria-live="polite">{`${done} / ${total}`}</span> : null}
          </header>
          <div className="fs-shots">
            {renderNode(shots)}
            {Array.from({ length: missing }, (_, index) => (
              <div key={`pending-${index}`} className={`fs-shot fs-pending${running && index === 0 ? " fs-next" : ""}`} aria-hidden="true">
                <div className="fs-art" /><b /><span />
              </div>
            ))}
          </div>
          <footer className="fs-bottom">
            <span className="fs-status">{status}</span>
            {host ? (
              <button type="button" className="fs-action" onClick={onAction} disabled={host.readOnly}>{action}</button>
            ) : null}
          </footer>
        </div>
      </section>
    );
  },
});
