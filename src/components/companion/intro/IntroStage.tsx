import { useEffect, useId, useRef, type JSX } from "react";
import "@/styles/intro.css";
import { isDarkTheme } from "@/components/studio/rgbBackdropPalette";
import { TraitFigure } from "../trait/TraitFigure";
import { glovePose, snapPoint, type GlovePose } from "./gloveHand";
import { IntroField } from "./introField";
import { IntroPlayer } from "./introPlayer";
import { calmAfter, galleryReady } from "../galleryMount";

const POSES: readonly GlovePose[] = ["pinch", "snap", "wave"];
const GLOVES = POSES.map((pose) => ({ pose, ops: glovePose(pose) }));
const [SX, SY] = snapPoint();
const SPARKS = [`M${SX + 1} ${SY - 6}l1 -6`, `M${SX + 6} ${SY - 4}l5 -4`, `M${SX - 4} ${SY - 4}l-5 -4`];

function Glove(): JSX.Element {
  return (
    <>
      {GLOVES.map(({ pose, ops }) => (
        <g key={pose} data-glove={pose}>
          {ops.map((op, i) => op.el === "rect"
            ? <rect key={i} x={op.x} y={op.y} width={op.w} height={op.h} rx={op.rx} className={`g-${op.paint}`}
                strokeWidth={op.outline ? op.outline * 2 : undefined} />
            : <path key={i} d={op.d} className={`g-line g-${op.paint}${op.faint ? " g-faint" : ""}`} strokeWidth={op.width} />)}
        </g>
      ))}
    </>
  );
}

/**
 * Plays the home entrance over the real companion, then hands back to it.
 * Light mode organizes scattered cards on snap; Dark mode launches a giant T-RGB shockwave.
 */
export function IntroStage({ onDone }: { onDone: () => void }): JSX.Element {
  const uid = useId().replace(/:/g, "");
  const fBack = `intro-pencil-b-${uid}`;
  const fHand = `intro-pencil-h-${uid}`;
  const host = useRef<HTMLSpanElement | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const el = host.current;
    const traitStage = el?.querySelector<HTMLElement>(".trait-stage");
    const rootLayer = el?.querySelector<HTMLElement>(".trait-root-layer");
    const faceLayer = el?.querySelector<HTMLElement>(".trait-face-layer");
    const eyesLayer = el?.querySelector<HTMLElement>(".trait-eyes-layer");
    const backLayer = el?.querySelector<HTMLElement>(".intro-back-layer");
    const extras = el?.querySelector<SVGSVGElement>(".intro-extras");
    const hand = extras?.querySelector<SVGGElement>(".intro-glove") ?? null;
    if (!el || !traitStage || !rootLayer || !faceLayer || !eyesLayer || !backLayer || !extras || !hand) {
      done.current();
      return;
    }
    const stage = el.closest<HTMLElement>(".fm-companion-stage");
    const player = new IntroPlayer(
      { host: el, traitStage, rootLayer, backLayer, faceLayer, eyesLayer, extras, hand },
      new IntroField(stage?.querySelector<HTMLElement>(".fm-bg-field") ?? null),
      stage,
    );
    let live = true;
    void galleryReady().then(() => {
      if (!live) return undefined;
      player.prepare();
      return calmAfter(isDarkTheme() ? 40 : 180);
    }).then(() => {
      if (!live) return;
      void player.play().then((finished) => { if (finished && live) done.current(); });
      el.dataset.playing = "";
    });
    return () => { live = false; player.stop(); };
  }, []);

  return (
    <span ref={host} className="intro-stage fm-companion-trait" aria-hidden="true">
      <span className="trait-body">
        <TraitFigure />
        <span className="trait-layer intro-back-layer">
          <svg className="trait-svg intro-back-svg" viewBox="-70 -70 240 240" focusable="false">
            <defs><filter id={fBack} x="-25%" y="-25%" width="150%" height="150%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves={2} seed={1} result="n" /><feDisplacementMap in="SourceGraphic" in2="n" scale={1.9} /></filter></defs>
            <g className="intro-back" filter={`url(#${fBack})`}>
              <path className="intro-q trait-amber" pathLength={1} d="M78 -14 q1 -9 9 -9 q8 0 8 7 q0 5 -6 7.5 q-3 1.2 -3 5" />
              <circle className="intro-q-dot trait-amber-fill" cx="86" cy="6.5" r="2.2" />
            </g>
          </svg>
        </span>
        <svg className="trait-svg intro-extras" viewBox="-70 -70 240 240" focusable="false">
          <defs><filter id={fHand} x="-25%" y="-25%" width="150%" height="150%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves={2} seed={1} result="n" /><feDisplacementMap in="SourceGraphic" in2="n" scale={1.9} /></filter></defs>
          <g className="intro-glove" data-pose="pinch" filter={`url(#${fHand})`}>
            <Glove />
            <g className="intro-sparks trait-amber">
              {SPARKS.map((d) => <path key={d} pathLength={1} d={d} />)}
            </g>
          </g>
        </svg>
      </span>
    </span>
  );
}
