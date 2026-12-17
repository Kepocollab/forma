/** Wallpaper looks. Each has a dark and a light grade plus the UI tint and accent it lends the shell. */
export type Rgb = readonly [number, number, number];

export interface WallGrade {
  bg: Rgb;
  c0: Rgb;
  c1: Rgb;
  c2: Rgb;
  c3: Rgb;
  ambient: number;
  gloss: number;
  lift: number;
}

export interface WallLook {
  id: string;
  name: { fr: string; en: string };
  dark: WallGrade;
  light: WallGrade;
  tint: { dark: string; light: string };
  accent: { dark: string; light: string };
}

const hex = (value: string): Rgb => {
  const n = Number.parseInt(value.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const grade = (bg: string, stops: [string, string, string, string], ambient: number, gloss: number, lift = 0): WallGrade => ({
  bg: hex(bg),
  c0: hex(stops[0]),
  c1: hex(stops[1]),
  c2: hex(stops[2]),
  c3: hex(stops[3]),
  ambient,
  gloss,
  lift,
});

export const WALL_LOOKS: readonly WallLook[] = [
  {
    id: "ember",
    name: { fr: "Braise", en: "Ember" },
    dark: grade("#07050a", ["#1d0830", "#b3124f", "#ff5a1f", "#ffc46b"], 0.16, 0.85),
    light: grade("#f4ece6", ["#7a2bb0", "#ec3b78", "#ff8a3d", "#ffe0b0"], 0.42, 0.75, 1),
    tint: { dark: "#3a1222", light: "#ffd9c4" },
    accent: { dark: "#ff8a4c", light: "#c2410c" },
  },
  {
    id: "abyss",
    name: { fr: "Abysse", en: "Abyss" },
    dark: grade("#03060d", ["#071436", "#1a4dff", "#1fc2ff", "#c4f4ff"], 0.15, 0.9),
    light: grade("#e9eff8", ["#2a3f9e", "#3d74ff", "#45d0ff", "#e2f8ff"], 0.42, 0.8, 1),
    tint: { dark: "#0e1d3a", light: "#cfe0ff" },
    accent: { dark: "#5cc8ff", light: "#0057c2" },
  },
  {
    id: "aurora",
    name: { fr: "Aurore", en: "Aurora" },
    dark: grade("#02070a", ["#06262b", "#0c9c86", "#7b4dff", "#ff7ac2"], 0.15, 0.85),
    light: grade("#e8f2ef", ["#16626a", "#1cc3a6", "#9a6dff", "#ffc2e2"], 0.42, 0.75, 1),
    tint: { dark: "#0c2a2c", light: "#cdeee6" },
    accent: { dark: "#4fe0c2", light: "#0f766e" },
  },
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpRgb = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export function mixGrade(a: WallGrade, b: WallGrade, t: number): WallGrade {
  return {
    bg: lerpRgb(a.bg, b.bg, t),
    c0: lerpRgb(a.c0, b.c0, t),
    c1: lerpRgb(a.c1, b.c1, t),
    c2: lerpRgb(a.c2, b.c2, t),
    c3: lerpRgb(a.c3, b.c3, t),
    ambient: lerp(a.ambient, b.ambient, t),
    gloss: lerp(a.gloss, b.gloss, t),
    lift: lerp(a.lift, b.lift, t),
  };
}

export function lookAt(index: number): WallLook {
  const count = WALL_LOOKS.length;
  const look = WALL_LOOKS[((index % count) + count) % count];
  if (!look) throw new Error("wallpaper looks are empty");
  return look;
}
