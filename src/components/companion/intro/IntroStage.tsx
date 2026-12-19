import { useLayoutEffect, useRef, type JSX } from "react";
import "@/styles/intro.css";
import { TraitFigure } from "../trait/TraitFigure";
import { glovePose, snapPoint, type GlovePose } from "./gloveHand";
import { IntroField } from "./introField";
import { IntroPlayer } from "./introPlayer";
import { IntroClock } from "./introClock";
import { IntroWall } from "./introWall";
import { calmAfter, galleryReady, setGalleryPaused } from "../galleryMount";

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
 * A wall of chat fills the stage; the snap stops time, then its shockwave
 * sweeps the text away and the home appears, in order, in its wake.
 */
export function IntroStage({ onDone }: { onDone: () => void }): JSX.Element {
  const host = useRef<HTMLSpanElement | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  // Layout effect: the tiles are hidden under the (coming) wall before the first paint.
  useLayoutEffect(() => {
    const el = host.current;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      done.current();
      return;
    }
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
    const field = new IntroField(stage?.querySelector<HTMLElement>(".fm-bg-field") ?? null);
    field.hide();
    const clock = new IntroClock();
    const wall = stage ? new IntroWall(stage, clock) : null;
    const player = new IntroPlayer(
      { host: el, traitStage, rootLayer, backLayer, faceLayer, eyesLayer, extras, hand },
      field, stage, clock, wall,
    );
    let live = true;
    // Typeset and compile just after the first paint; the wall shows once its shader is ready.
    const mountWall = window.setTimeout(() => {
      if (live && wall && !wall.mount(document.documentElement.lang === "fr" ? "fr" : "en")) wall.dispose(true);
    }, 0);
    let paused = false;
    const releaseGallery = () => {
      if (!paused) return;
      paused = false;
      setGalleryPaused(false);
    };
    // The gallery fills in under the wall (unseen), then holds still while the Trait plays,
    // so the snap uncovers finished pages.
    void galleryReady(1800).then(() => calmAfter(140)).then(() => {
      if (!live) return;
      setGalleryPaused(true);
      paused = true;
      player.prepare();
      el.dataset.playing = "";
      void player.play().then((finished) => {
        if (finished && live) done.current();
      }).finally(releaseGallery);
    });
    return () => {
      live = false;
      window.clearTimeout(mountWall);
      releaseGallery();
      player.stop();
      wall?.dispose(true);
    };
  }, []);

  return (
    <span ref={host} className="intro-stage fm-companion-trait" aria-hidden="true">
      <span className="trait-body">
        <TraitFigure />
        <span className="trait-layer intro-back-layer">
          <svg className="trait-svg intro-back-svg" viewBox="-70 -70 240 240" focusable="false">
            <g className="intro-back">
              <path className="intro-q trait-amber" pathLength={1} d="M78 -14 q1 -9 9 -9 q8 0 8 7 q0 5 -6 7.5 q-3 1.2 -3 5" />
              <circle className="intro-q-dot trait-amber-fill" cx="86" cy="6.5" r="2.2" />
            </g>
          </svg>
        </span>
        <svg className="trait-svg intro-extras" viewBox="-70 -70 240 240" focusable="false">
          <g className="intro-glove" data-pose="pinch">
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
