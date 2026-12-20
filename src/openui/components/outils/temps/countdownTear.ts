/* Short tear gesture physics & math helpers for CountdownBlock. */
import { clamp } from "../cadre/outilKit";

export const TEAR_DISTANCE = 18;

export interface TearGesture {
  x: number;
  y: number;
  dx: number;
  dy: number;
  t: number;
  id: number;
}

export const tearPull = (dx: number, dy: number): number => Math.hypot(dx * 0.75, Math.max(0, dy));

export const tearReady = (dx: number, dy: number, elapsed: number): boolean => {
  const pull = tearPull(dx, dy);
  return pull >= TEAR_DISTANCE || Math.abs(dx) >= 24 || (pull >= 10 && pull / Math.max(1, elapsed) >= 0.32);
};

export const tearTransform = (dx: number, dy: number): string =>
  `translate3d(${(dx * 0.45).toFixed(1)}px, ${(Math.max(0, dy) * 0.68).toFixed(1)}px, 0) rotate(${clamp(dx * 0.09 + Math.max(0, dy) * 0.06, -10, 10).toFixed(2)}deg)`;

export const tearMove = (tear: TearGesture, x: number, y: number, buttons: number, now: number) => {
  if (buttons !== 1) return null;
  const dx = x - tear.x;
  const dy = y - tear.y;
  return { tear: { ...tear, dx, dy }, transform: tearTransform(dx, dy), ready: tearReady(dx, dy, now - tear.t) };
};

export const tearRelease = (tear: TearGesture, x: number, y: number, now: number, count: number, cur: number) => {
  const dx = x - tear.x;
  const dy = y - tear.y;
  const torn = count > 1 && tearReady(dx, dy, now - tear.t);
  return { dx, dy, torn, nextIdx: torn ? (cur + 1) % count : cur };
};

export const tearThrowTransform = (dx: number, dy: number): string => {
  const dir = dx < 0 ? -1 : 1;
  const mag = Math.abs(dx);
  return `translate3d(${(dir * (14 + Math.min(26, mag * 0.45))).toFixed(1)}px,${(150 + Math.min(36, Math.max(0, dy) * 0.3)).toFixed(1)}px,0) rotate(${(dir * (12 + Math.min(10, mag * 0.2))).toFixed(1)}deg)`;
};
