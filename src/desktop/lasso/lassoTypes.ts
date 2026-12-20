/**
 * Canonical types and numeric invariants for Forma "Tracé" (Ink Lasso).
 * Pure types/constants module shared across DOM capture, native bridge, prompt, and UI layers.
 */

export const LASSO_MIN_SPAN_PX = 24;
export const LASSO_MAX_IMAGE_SIDE = 1280;
export const LASSO_MAX_IMAGE_BYTES = 358_400;
export const LASSO_MIN_INTERSECTION = 0.2;
export const LASSO_MAX_BLOCKS = 60;
export const LASSO_MAX_TEXT_CHARS = 6_000;
export const LASSO_MAX_REGIONS = 2;

export interface LassoPoint {
  readonly x: number;
  readonly y: number;
  readonly t: number;
  readonly w: number;
}

export interface LassoRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type LassoPhase =
  | "idle"
  | "armed"
  | "drawing"
  | "absorbing"
  | "streaming"
  | "ready"
  | "error";

export type LassoTriggerSource =
  | "prompt-plus"
  | "native-dock"
  | "trait-menu"
  | "shortcut"
  | "double-cross";

export type LassoSourceKind =
  | "dom"
  | "real-window"
  | "openui-surface"
  | "native-ax"
  | "native-win32"
  | "canvas-only";

export interface LassoExtractedBlock {
  readonly id: string;
  readonly text: string;
  readonly rect: LassoRect;
  readonly role?: string;
  readonly private?: boolean;
}

export type LassoCropMime = "image/webp" | "image/jpeg" | "image/png";

export interface LassoCropImage {
  readonly dataUrl: string;
  readonly mimeType: LassoCropMime;
  readonly width: number;
  readonly height: number;
  readonly byteLength: number;
  readonly redacted?: boolean;
}

export interface LassoWindowMeta {
  readonly app?: string;
  readonly title?: string;
  readonly place?: string;
  readonly pid?: number;
  readonly windowId?: number;
}

export interface LassoRegionCapture {
  readonly id: string;
  readonly rect: LassoRect;
  readonly points: readonly LassoPoint[];
  readonly textBlocks: readonly LassoExtractedBlock[];
  /** Redacted structured text wrapped inside `<external_data source="lasso-rN" passive="true">`. */
  readonly textSummary: string;
  readonly maskedCount: number;
  readonly privateHit: boolean;
  readonly privateRects?: readonly LassoRect[];
  /** RAM-only cropped image (`<= 1280px`, `<= 350 KiB`), redacted or omitted on private hits. */
  readonly image?: LassoCropImage;
  /** Convenience data URL mirror of `image.dataUrl` (RAM-only, never persisted). */
  readonly imageDataUrl?: string;
  readonly sourceKind: LassoSourceKind;
  readonly windowMeta?: LassoWindowMeta;
}

export type LassoRegionTuple =
  | readonly [LassoRegionCapture]
  | readonly [LassoRegionCapture, LassoRegionCapture];

export interface LassoCapturePayload {
  readonly regions: LassoRegionTuple;
  readonly createdAt?: number;
  readonly trigger?: LassoTriggerSource;
}

export interface LassoCaptureEntry {
  readonly id: string;
  readonly createdAt: number;
  readonly label: string;
  readonly regions: LassoRegionTuple;
  readonly code: string;
  readonly state: Record<string, unknown>;
  /** Single-step Undo snapshot (RAM-only, never stores image data URLs). */
  readonly prevCode?: string;
  readonly prevState?: Record<string, unknown>;
  readonly prevRegions?: LassoRegionTuple;
}

export type LassoPlacementSide = "right" | "left" | "bottom" | "top" | "sheet";

export interface LassoViewport {
  readonly vw: number;
  readonly vh: number;
}

export interface LassoSafeInsets {
  readonly top?: number;
  readonly right?: number;
  readonly bottom?: number;
  readonly left?: number;
  readonly obstacles?: readonly LassoRect[];
}

export interface LassoPlacement {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly side: LassoPlacementSide;
  readonly occluded: boolean;
}
