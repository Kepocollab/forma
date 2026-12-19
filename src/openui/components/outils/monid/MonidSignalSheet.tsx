/* Forma × Monid · MonidSignalSheet — La Fiche Éditoriale : un chiffre ambre, un filet d’encre, trois faits. */
import { useMemo } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-monid.css";
import { OutilFrame } from "../cadre/OutilFrame";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { MonidSiteLogo } from "./MonidBrandIcons";
import { buildSignalFindings, buildSignalMetrics, safeHttpUrl, type MonidLang } from "./monidShared";

const schema = z.object({
  title: z.string().default("Veille marché"),
  domain: z.string().default("web"),
  metrics: z.array(z.string()).default([]),
  findings: z.array(z.string()).default([]),
  sourceNote: z.string().default(""),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

export const MonidSignalSheet = defineComponent({
  name: "MonidSignalSheet",
  description:
    'Airy editorial Monid press index card: one amber hero stat, a traced ink hairline and three single-line findings with inline source links. Pass title, domain, metrics ("Label|Value"), findings ("Headline|Detail|Source|https://…"), $state bound to "", and lang ("fr" | "en").',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const lang: MonidLang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    void field;
    const title = props.title.trim() || (fr ? "Veille marché" : "Market watch");
    const metrics = useMemo(() => buildSignalMetrics(props.metrics, lang), [props.metrics, lang]);
    const findings = useMemo(() => buildSignalFindings(props.findings, lang), [props.findings, lang]);
    const heroValue = metrics[0]?.value ?? "—";
    const selectedText = findings.slice(0, 3).map((f) => `${f.title} (${f.source})`).join(" · ");
    const roving = useRovingHighlight("a.mnd-fact");

    return (
      <OutilFrame toolId="monid-signal" title={fr ? "Monid · Veille" : "Monid · Signal"} ink="amber" collapsedLabel={title} selectedText={selectedText}>
        <div {...(bindSource ? bindSource() : {})} className="obj mnd-sheet" data-testid="outil-monid-signal">
          <div className="mnd-sheet-head">
            <h3 className="mnd-sheet-title">{title}</h3>
            <span className="mnd-hero-stat">{heroValue}</span>
          </div>

          <div className="mnd-rule" aria-hidden="true" />

          <div className="mnd-facts forma-roving-host" ref={roving.containerRef}
            onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
            onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
            <RovingPill style={roving.pillStyle} />
            {findings.slice(0, 3).map((finding) => {
              const href = safeHttpUrl(finding.url);
              const content = (
                <>
                  <MonidSiteLogo url={href ?? ""} source={finding.source} />
                  <span className="mnd-fact-text">{finding.title}</span>
                  <span className="mnd-fact-src">{finding.source}{href ? " ↗" : ""}</span>
                </>
              );
              return href ? (
                <a key={finding.id} className="mnd-fact" href={href} target="_blank" rel="noopener noreferrer" data-no-drag="">
                  {content}
                </a>
              ) : (
                <div key={finding.id} className="mnd-fact" data-no-drag=""
                  onPointerEnter={(e) => roving.onPointerLeave(e)}>{content}</div>
              );
            })}
          </div>
        </div>
      </OutilFrame>
    );
  },
});
