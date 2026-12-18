/** Shared shapes of the avatar ↔ window link. */
export interface Point { readonly x: number; readonly y: number }
/** A window's box in the window layer's coordinates (the viewport on the desktop). */
export interface WinBox { x: number; y: number; w: number; h: number }
export type LinkPhase = "idle" | "hover" | "linked";
/** What the chat needs to know about the window it is tied to. */
export interface LinkedWindowInfo { readonly id: string; readonly title: string; readonly box: WinBox; readonly z: number; readonly kind?: "dom" | "real"; readonly app?: string }
