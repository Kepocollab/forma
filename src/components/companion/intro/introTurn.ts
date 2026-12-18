/**
 * Turn presentation for the home intro. The body is a flat hand-drawn circle,
 * so the face never squashes or slides across it: it fades out cleanly while
 * still facing us at the start of the hop (0 → 180°), stays hidden while the
 * back is toward us and through the mid-whirl pass at 360° (180 → 720°), then
 * fades back in centered as the whirl settles facing front again.
 */
/** Degrees into the hop turn over which the face fades out. */
export const HOP_FADE_OUT_DEG = 55;
/** Degrees into the whirl at which the face starts coming back. */
export const WHIRL_FADE_IN_DEG = 650;
/** Degrees into the whirl at which the face is fully back. */
export const WHIRL_FADE_FULL_DEG = 700;

/** Face layer opacity (0…1) for the current turn angle, in degrees. */
export function turnFaceOpacity(angDeg: number): number {
  const a = Math.abs(angDeg);
  if (a <= HOP_FADE_OUT_DEG) return 1 - a / HOP_FADE_OUT_DEG;
  if (a < WHIRL_FADE_IN_DEG) return 0;
  return Math.min(1, (a - WHIRL_FADE_IN_DEG) / (WHIRL_FADE_FULL_DEG - WHIRL_FADE_IN_DEG));
}
