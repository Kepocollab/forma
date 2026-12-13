import { PLOT_B, PLOT_L, PLOT_R, PLOT_T, VIEW_H, VIEW_W } from "./projectionDomain";
import { preciseAmount } from "./projectionFormat";

export function spreadLabel(delta: number, symbol: string): string {
  const magnitude = preciseAmount(Math.abs(delta), Boolean(symbol));
  const sign = magnitude === "0" ? "" : delta > 0 ? "+" : "-";
  return sign + symbol + magnitude;
}

/**
 * Keep graph coordinates and spline math unchanged. Reserve a real label gutter,
 * keep touch height even on phones and undo the aspect change on text and marks.
 */
export function chartLayout(width: number, ticks: number, labelChars = 6) {
  const w = width > 0 ? width : VIEW_W;
  const natural = w / VIEW_W;
  const left = Math.max(PLOT_L * natural, Math.min(Math.max(56, labelChars * 7.7 + 10), w * .34));
  const right = Math.max((VIEW_W - PLOT_R) * natural, Math.min(12, w * .1));
  const scale = (w - left - right) / (PLOT_R - PLOT_L);
  const height = Math.max(126, Math.min(VIEW_H * natural, 300), (ticks - 1) * 18 * VIEW_H / (PLOT_B - PLOT_T));
  const scaleY = height / VIEW_H;
  const pad = left / scale - PLOT_L;
  return {
    height, scale, pad, size: 12.1 / scale, ratio: scale / scaleY,
    viewBox: `${-pad} 0 ${w / scale} ${VIEW_H}`,
    start: left / w, end: 1 - right / w, compact: w < 425,
    radii: (px: number) => ({ rx: px / scale, ry: px / scaleY }),
  };
}
