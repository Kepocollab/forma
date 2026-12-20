/* Définitions OpenUI paresseuses (React.lazy + Suspense) des 2 objets Système (SystemMonitor & DiskMap). */
import { lazy, Suspense, type ComponentType } from "react";
import { defineComponent, reactive, type ComponentRenderProps } from "@openuidev/react-lang";
import { z } from "zod";

function defineLazySystemTool<T extends z.ZodObject<z.ZodRawShape>>(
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
      <Suspense fallback={<div className="min-h-[260px] w-full max-w-[520px]" aria-busy="true" />}>
        <Lazy {...renderProps} />
      </Suspense>
    ),
  });
}

const langSchema = z.enum(["fr", "en"]).optional();
const stateSchema = reactive(z.string());

export const SystemMonitor = defineLazySystemTool(
  "SystemMonitor",
  'Live macOS & Windows system monitor (/boost): watchmaker RAM/CPU/GPU dials, 120 Hz oscilloscope wave, grouped app processes with real brand logos, and paper-burn process close. Pass metric ("ram"|"cpu"|"gpu"), $state bound to "", and lang ("fr"|"en").',
  z.object({
    metric: z.enum(["ram", "cpu", "gpu"]).default("ram"),
    state: stateSchema,
    lang: langSchema,
  }),
  () => import("./components/outils/system/SystemMonitor").then((m) => m.SystemMonitor.component),
);

export const DiskMap = defineLazySystemTool(
  "DiskMap",
  'Live macOS & Windows storage treemap (/disk): radial capacity ring, squarified GPU FLIP treemap with drill-down, real brand/OS logos, macOS TCC notice, and safe paper-burn dev-cache purge. Pass focus ("root"), $state bound to "", and lang ("fr"|"en").',
  z.object({
    focus: z.string().default("root"),
    state: stateSchema,
    lang: langSchema,
  }),
  () => import("./components/outils/system/DiskMap").then((m) => m.DiskMap.component),
);

export const ALL_SYSTEM_COMPONENTS = [SystemMonitor, DiskMap] as const;
export const ALL_SYSTEM_REFS = [SystemMonitor.ref, DiskMap.ref] as const;

export function preloadSystemChunks(): void {
  void import("./components/outils/system/SystemMonitor");
  void import("./components/outils/system/DiskMap");
}
