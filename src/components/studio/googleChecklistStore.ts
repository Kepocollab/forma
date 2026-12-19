/**
 * Strict singleton store for the Trait-drawn Google Cloud Console OAuth checklist.
 * Enforces: cannot open twice while already open; re-opens cleanly only after being closed.
 */
import { useSyncExternalStore } from "react";

export interface GoogleChecklistState {
  readonly open: boolean;
  readonly seq: number;
  readonly redirectUri: string;
  readonly focusPulse: number;
}

const DEFAULT_URI = "http://127.0.0.1:4319/api/google/auth/callback";

let state: GoogleChecklistState = {
  open: false,
  seq: 0,
  redirectUri: DEFAULT_URI,
  focusPulse: 0,
};

const listeners = new Set<() => void>();
const emit = () => { for (const fn of listeners) fn(); };

function normalizeRedirectUri(raw?: string): string {
  const clean = (raw ?? "").trim();
  if (!clean || clean.startsWith("tauri://") || clean === "/") return DEFAULT_URI;
  return clean;
}

export function getGoogleChecklistState(): GoogleChecklistState {
  return state;
}

export function isGoogleChecklistOpen(): boolean {
  return state.open;
}

/** Opens the checklist ONLY if closed. Returns true when newly opened, false if already open. */
export function openGoogleChecklist(redirectUri?: string): boolean {
  const uri = normalizeRedirectUri(redirectUri);
  if (state.open) {
    state = { ...state, redirectUri: uri, focusPulse: state.focusPulse + 1 };
    emit();
    return false;
  }
  state = { open: true, seq: state.seq + 1, redirectUri: uri, focusPulse: 0 };
  emit();
  return true;
}

/** Closes the checklist so a future click on Google Cloud Console can open & draw it again. */
export function closeGoogleChecklist(): void {
  if (!state.open) return;
  state = { ...state, open: false };
  emit();
}

export function resetGoogleChecklistStore(): void {
  state = { open: false, seq: 0, redirectUri: DEFAULT_URI, focusPulse: 0 };
  emit();
}

export function subscribeGoogleChecklist(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useGoogleChecklistState(): GoogleChecklistState {
  return useSyncExternalStore(subscribeGoogleChecklist, getGoogleChecklistState, getGoogleChecklistState);
}
