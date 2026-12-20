/* Expandable Top 3 + full "+ N signaux" drawer & 1-click chain footer for MonidTrendPulse. */
import { useEffect, useRef, useState } from "react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { usePanelPresence } from "@/components/studio/Popup";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import type { MonidLang, MonidPlatform, TrendTopic } from "./monidShared";
import { buildMonidTrendPlanProgram, dispatchMonidChain } from "./monidChain";

interface Props {
  readonly uid: string;
  readonly topicTitle: string;
  readonly platform: MonidPlatform;
  readonly topics: readonly TrendTopic[];
  readonly allTopics: readonly TrendTopic[];
  readonly expanded: number | null;
  readonly onToggle: (idx: number) => void;
  readonly lang: MonidLang;
}

const formatPct = (raw: string, fr: boolean): string => (fr ? raw.replace(/\s*%/g, "\u202f%") : raw.replace(/\s*%/g, "%"));
const signedPct = (raw: string): string => (raw.startsWith("+") || raw.startsWith("-") ? raw : `+${raw}`);

export function MonidTrendList({ uid, topicTitle, platform, topics, allTopics, expanded, onToggle, lang }: Props) {
  const fr = lang === "fr";
  const [showAll, setShowAll] = useState(false);
  const trendRoving = useRovingHighlight(".mnd-t3-row");
  const extraRoving = useRovingHighlight(".mnd-extra-row");
  const extras = allTopics.slice(3);
  const hasExtras = extras.length > 0;
  const extrasPresent = usePanelPresence(hasExtras, 190);
  const lastExtrasRef = useRef(extras);
  if (hasExtras) lastExtrasRef.current = extras;
  const shownExtras = hasExtras ? extras : lastExtrasRef.current;

  useEffect(() => { setShowAll(false); }, [platform]);

  const chainPlan = () => {
    const code = buildMonidTrendPlanProgram(topicTitle, platform, allTopics, lang);
    dispatchMonidChain({ code, prompt: `${fr ? "Plan créatif" : "Creative plan"} · ${topicTitle}` });
  };

  return (
    <>
      <div className="mnd-top3 forma-roving-host" ref={trendRoving.containerRef}
        onPointerMove={trendRoving.onPointerMove} onPointerLeave={trendRoving.onPointerLeave}
        onFocusCapture={trendRoving.onFocusCapture} onBlurCapture={trendRoving.onBlurCapture}>
        <RovingPill style={trendRoving.pillStyle} />
        {topics.map((topic, i) => {
          const open = expanded === i;
          return (
            <div key={`${topic.label}-${i}`} className="mnd-t3-item">
              <button type="button" className="mnd-t3-row" aria-expanded={open} aria-controls={`mnd-vids-${uid}-${i}`} onClick={() => onToggle(i)}>
                <span className="mnd-t3-idx">{String(i + 1).padStart(2, "0")}</span>
                <span className="mnd-t3-label">{topic.label}</span>
                <span className="mnd-t3-vol"><LiquidValue text={topic.volume} /></span>
                <span className="mnd-t3-growth"><LiquidValue text={formatPct(signedPct(topic.growth), fr)} /></span>
              </button>
              <div id={`mnd-vids-${uid}-${i}`} className="mnd-vids-reveal" data-open={open ? "true" : "false"} aria-hidden={!open}>
                <div className="mnd-vids-clip">
                  <div className="mnd-vids" data-platform={platform}>
                    {topic.videos.slice(0, platform === "YouTube" ? 3 : 2).map((vid, vi) => platform === "X" ? (
                      <a key={`${vid.url}-${vi}`} className="mnd-xpost" href={vid.url} target="_blank" rel="noopener noreferrer" data-no-drag="" tabIndex={open ? 0 : -1}>
                        <span className="mnd-xpost-head">
                          <span className="mnd-xpost-author">{vid.author ?? "@x"}</span>
                          <span className="mnd-xpost-mark" aria-hidden="true">𝕏</span>
                        </span>
                        <span className="mnd-xpost-text">{vid.snippet ?? topic.label}</span>
                      </a>
                    ) : (
                      <a key={`${vid.url}-${vi}`} className="mnd-vid" href={vid.url} target="_blank" rel="noopener noreferrer"
                        data-platform={platform} data-tone={String(vid.tone)} data-no-drag="" tabIndex={open ? 0 : -1}>
                        {vid.thumb ? (
                          <img className="mnd-vid-thumb" src={vid.thumb} alt="" loading="lazy" draggable={false} referrerPolicy="no-referrer"
                            onError={(e) => { e.currentTarget.style.display = "none"; }} />
                        ) : null}
                        <span className="mnd-vid-play" aria-hidden="true">
                          <svg viewBox="0 0 12 12" width="10" height="10" focusable="false"><path d="M3.2 1.6 10.2 6 3.2 10.4Z" /></svg>
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {extrasPresent ? (
        <div className="mnd-drawer-wrap" data-closing={!hasExtras ? "true" : undefined}>
          <div className="mnd-vids-reveal" data-open={hasExtras && showAll ? "true" : "false"} aria-hidden={!(hasExtras && showAll)}>
            <div className="mnd-vids-clip">
              <div className="mnd-extra-list forma-roving-host" ref={extraRoving.containerRef}
                onPointerMove={extraRoving.onPointerMove} onPointerLeave={extraRoving.onPointerLeave}
                onFocusCapture={extraRoving.onFocusCapture} onBlurCapture={extraRoving.onBlurCapture}>
                <RovingPill style={extraRoving.pillStyle} />
                {shownExtras.map((topic, i) => (
                  <a key={`${topic.label}-ex-${i}`} className="mnd-extra-row" href={topic.videos[0]?.url ?? "#"} target="_blank" rel="noopener noreferrer"
                    data-no-drag="" tabIndex={hasExtras && showAll ? 0 : -1}>
                    <span className="mnd-t3-idx">{String(i + 4).padStart(2, "0")}</span>
                    <span className="mnd-t3-label">{topic.label}</span>
                    <span className="mnd-t3-vol"><LiquidValue text={topic.volume} /></span>
                    <span className="mnd-t3-growth"><LiquidValue text={formatPct(signedPct(topic.growth), fr)} /></span>
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <footer className="mnd-chain-foot">
        {hasExtras ? (
          <button type="button" className="mnd-more-btn" data-no-drag="" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
            {showAll ? (fr ? "Réduire" : "Less") : <>+ <LiquidValue text={String(extras.length)} /> {fr ? "signaux" : "signals"}</>}
          </button>
        ) : <span className="mnd-count-note"><LiquidValue text={String(allTopics.length)} /> {fr ? "signaux" : "signals"}</span>}
        <button type="button" className="mnd-chain-btn" data-no-drag="" onClick={chainPlan}>
          {fr ? "Plan créatif →" : "Creative plan →"}
        </button>
      </footer>
    </>
  );
}
