/**
 * Shared GLSL ES 1.0 vertex shader and uniform preamble for desktop wallpapers
 * and the fire burn overlay (burnFire.ts imports VERTEX_SRC directly).
 */
import { NOISE_GLSL } from "./burnField";
import type { WallLookId, WallTheme } from "./palettes";
import { LIGHT_SHADERS } from "./wallpaperShadersLight";
import { DARK_SHADERS } from "./wallpaperShadersDark";

export const VERTEX_SRC = `attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

export const WALLPAPER_COMMON_GLSL = `precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uFocus;
uniform vec3 uInk;
uniform float uWThink;
uniform float uWWork;
uniform float uWLinked;
uniform float uDone;
uniform float uDoneProg;
${NOISE_GLSL}
`;

export function wallpaperFragment(lookId: WallLookId, theme: WallTheme): string {
  const body = theme === "dark" ? DARK_SHADERS[lookId] : LIGHT_SHADERS[lookId];
  return `${WALLPAPER_COMMON_GLSL}\n${body}`;
}
