/* Définitions OpenUI paresseuses (React.lazy + Suspense) des 3 objets Monid. */
import { lazy, Suspense, type ComponentType } from "react";
import { defineComponent, reactive, type ComponentRenderProps } from "@openuidev/react-lang";
import { z } from "zod";

function defineLazyWebTool<T extends z.ZodObject<z.ZodRawShape>>(
  name: string,
  description: string,
  props: T,
  loader: () => Promise<ComponentType<ComponentRenderProps<z.infer<T>>>>,
) {
  const Lazy = lazy(async () => ({ default: await loader() }));
  return defineComponent({
    name,
    description,
    props,
    component: (renderProps) => (
      <Suspense fallback={<div className="min-h-[240px] w-full max-w-[440px]" aria-busy="true" />}>
        <Lazy {...renderProps} />
      </Suspense>
    ),
  });
}

const langSchema = z.enum(["fr", "en"]).default("fr");
const stateSchema = reactive(z.string());

export const MonidTrendPulse = defineLazyWebTool(
  "MonidTrendPulse",
  'Monid pulse curve: TikTok / YouTube / X Top 3 rising-topic luminous wave with 120 Hz morph, live scrub, platform switcher and collapsible 3–4 mini video previews. Pass topic, platform, entries ("Platform|Title|Volume|Growth|p1,p2,…|url1~thumb1;url2~thumb2"), $state bound to "", and lang ("fr" | "en").',
  z.object({
    topic: z.string().default("IA & Design"),
    platform: z.enum(["TikTok", "YouTube", "X"]).default("TikTok"),
    entries: z.array(z.string()).default([]),
    sourceNote: z.string().default(""),
    state: stateSchema,
    lang: langSchema,
  }),
  () => import("./components/outils/monid/MonidTrendPulse").then((m) => m.MonidTrendPulse.component),
);
export const MonidReviewGauge = defineLazyWebTool(
  "MonidReviewGauge",
  'Editorial product review card: studio product photo on the left, score and key pro/con stats on the right, and the 3 cheapest direct store links underneath. Pass subject, score (0-100), reviewCount, pros/cons ("Text|Source|https://…"), sourceNote, $state bound to "", lang ("fr" | "en"), optional imageUrl and offers ("Store|Price|https://…").',
  z.object({
    subject: z.string().default("Sony WH-1000XM5"),
    score: z.number().default(84),
    reviewCount: z.number().default(142),
    pros: z.array(z.string()).default([]),
    cons: z.array(z.string()).default([]),
    sourceNote: z.string().default(""),
    state: stateSchema,
    lang: langSchema,
    imageUrl: z.string().default(""),
    offers: z.array(z.string()).default([]),
  }),
  () => import("./components/outils/monid/MonidReviewGauge").then((m) => m.MonidReviewGauge.component),
);
export const MonidSignalSheet = defineLazyWebTool(
  "MonidSignalSheet",
  'Airy editorial Monid press index card: one amber hero stat, a traced ink hairline and three single-line findings with inline source links. Pass title, domain, metrics ("Label|Value"), findings ("Headline|Detail|Source|https://…"), $state bound to "", and lang ("fr" | "en").',
  z.object({
    title: z.string().default("Veille marché"),
    domain: z.string().default("web"),
    metrics: z.array(z.string()).default([]),
    findings: z.array(z.string()).default([]),
    sourceNote: z.string().default(""),
    state: stateSchema,
    lang: langSchema,
  }),
  () => import("./components/outils/monid/MonidSignalSheet").then((m) => m.MonidSignalSheet.component),
);

export const ALL_MONID_COMPONENTS = [MonidTrendPulse, MonidReviewGauge, MonidSignalSheet] as const;
export const ALL_MONID_REFS = [MonidTrendPulse.ref, MonidReviewGauge.ref, MonidSignalSheet.ref] as const;
export function preloadMonidChunks(): void {
  void import("./components/outils/monid/MonidTrendPulse");
  void import("./components/outils/monid/MonidReviewGauge");
  void import("./components/outils/monid/MonidSignalSheet");
}
