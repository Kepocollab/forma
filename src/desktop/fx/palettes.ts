/**
 * Forma simulated desktop wallpaper looks: 4 light atelier compositions and
 * 4 completely distinct dark watchmaker/architect compositions (zero color
 * inversion, zero purple, zero neon).
 */
export type Rgb = readonly [number, number, number];
export type WallLookId = "velin" | "cadran" | "braise" | "table";
export type DarkLookId = "lampe" | "echappement" | "cendre" | "planbleu";
export type WallTheme = "light" | "dark";
export type WallpaperState = "idle" | "think" | "work" | "linked" | "done";
export type SceneKey = `${WallTheme}:${WallLookId}`;

export interface WallLook {
  id: WallLookId;
  darkId: DarkLookId;
  name: { fr: string; en: string };
  darkName: { fr: string; en: string };
  tint: { light: string; dark: string };
  accent: { light: string; dark: string };
  ink: { light: string; dark: string };
}

export const WALL_LOOKS: readonly WallLook[] = [
  {
    id: "velin",
    darkId: "lampe",
    name: { fr: "Vélin & Plis", en: "Vellum Folds" },
    darkName: { fr: "Lampe d’Établi", en: "Bench Lamp" },
    tint: { light: "#EAE1D3", dark: "#221D16" },
    accent: { light: "#3D3832", dark: "#E9A84C" },
    ink: { light: "#1E5A78", dark: "#E9A84C" },
  },
  {
    id: "cadran",
    darkId: "echappement",
    name: { fr: "Cadran d’Atelier", en: "Atelier Dial" },
    darkName: { fr: "Échappement & Balancier", en: "Escapement" },
    tint: { light: "#E4E8EC", dark: "#1C1A18" },
    accent: { light: "#3D3832", dark: "#E2825E" },
    ink: { light: "#B45309", dark: "#E2825E" },
  },
  {
    id: "braise",
    darkId: "cendre",
    name: { fr: "Braise Lente", en: "Slow Ember" },
    darkName: { fr: "Cendre & Foyer", en: "Ash & Hearth" },
    tint: { light: "#F1E4D8", dark: "#271B15" },
    accent: { light: "#B84A27", dark: "#E2825E" },
    ink: { light: "#B84A27", dark: "#E2825E" },
  },
  {
    id: "table",
    darkId: "planbleu",
    name: { fr: "Table à Dessin", en: "Drafting Table" },
    darkName: { fr: "Plan Bleu Nocturne", en: "Night Blueprint" },
    tint: { light: "#E7ECE9", dark: "#151D24" },
    accent: { light: "#1D6B52", dark: "#CFC6B8" },
    ink: { light: "#1D6B52", dark: "#6CB4D9" },
  },
];

export function hexToRgb(value: string): Rgb {
  const n = Number.parseInt(value.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function lookAt(index: number): WallLook {
  const count = WALL_LOOKS.length;
  const look = WALL_LOOKS[((index % count) + count) % count];
  if (!look) throw new Error("wallpaper looks are empty");
  return look;
}

export function themeLookId(index: number, theme: WallTheme): WallLookId | DarkLookId {
  const look = lookAt(index);
  return theme === "dark" ? look.darkId : look.id;
}

export function lookInkRgb(look: WallLook, theme: WallTheme): Rgb {
  return hexToRgb(look.ink[theme]);
}
