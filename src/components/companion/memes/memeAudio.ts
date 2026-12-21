// Short non-commercial easter-egg clips (2.9 s xQc voice homage, 4.9 s "Bye bye" meme phonk homage); all rights belong to their respective owners (see CREDITS.md).
import mogAudioUrl from "@/assets/audio/trait-mog-bye-bye.mp3?url";
import swarmAudioUrl from "@/assets/audio/trait-swarm-xqc.mp3?url";
import type { TraitMemeKind } from "./memeTrigger";

export type MemeAudioKind = "mog" | "swarm";

export interface MemeAudioCueSpec {
  readonly url: string;
  readonly startSec: number;
  readonly reducedOffsetSec: number;
  readonly gain: number;
}

export interface MemeAudioController {
  readonly sync: (animSec: number) => void;
  readonly playReduced: () => void;
  readonly stop: (fadeMs?: number) => void;
}

interface ActivePlayback {
  readonly stop: (fadeMs: number) => void;
}

/**
 * Frame-locked audio cues calibrated to MogStage (4.90s) and SwarmStage (5.80s):
 * - mog: 4.90s clip from t=0.00s -> synth buildup on "shhh..." + chisel hits, "Bye Bye" on 1.88s Chad snap,
 *   bass drop on 2.24s MOGGED stamp, smooth fade-out into 4.90s Trait return.
 * - swarm: 2.90s xQc clip from t=2.00s -> 2.00s "SWARM IT!" (crack 2.09s -> x16),
 *   2.82s "SWARM IT!!" (crack 2.91s -> x32), 3.68s "MEGA SWARM!" (cracks 3.79s/4.10s -> x64/x128).
 */
export const MEME_AUDIO_CUES: Readonly<Record<MemeAudioKind, MemeAudioCueSpec>> = {
  mog: { url: mogAudioUrl, startSec: 0, reducedOffsetSec: 1.72, gain: 0.82 },
  swarm: { url: swarmAudioUrl, startSec: 2.0, reducedOffsetSec: 1.68, gain: 0.86 },
};

type AudioCtxCtor = new () => AudioContext;

let sharedCtx: AudioContext | null = null;
let activePlayback: ActivePlayback | null = null;
const decodedCache = new Map<MemeAudioKind, AudioBuffer>();
const loadingCache = new Map<MemeAudioKind, Promise<AudioBuffer | null>>();

export function isMemeAudioKind(kind: TraitMemeKind): kind is MemeAudioKind {
  return kind === "mog" || kind === "swarm";
}

function readAudioContextCtor(): AudioCtxCtor | null {
  const host = globalThis as typeof globalThis & { AudioContext?: AudioCtxCtor; webkitAudioContext?: AudioCtxCtor };
  if (typeof host.AudioContext === "function") return host.AudioContext;
  if (typeof host.webkitAudioContext === "function") return host.webkitAudioContext;
  return null;
}

function ensureAudioContext(): AudioContext | null {
  if (sharedCtx && sharedCtx.state !== "closed") return sharedCtx;
  const Ctor = readAudioContextCtor();
  if (!Ctor) return null;
  try {
    sharedCtx = new Ctor();
    return sharedCtx;
  } catch {
    return null;
  }
}

function preloadMemeAudio(kind: MemeAudioKind): Promise<AudioBuffer | null> {
  const cached = decodedCache.get(kind);
  if (cached) return Promise.resolve(cached);
  const inflight = loadingCache.get(kind);
  if (inflight) return inflight;
  const ctx = ensureAudioContext();
  if (!ctx || typeof fetch !== "function") return Promise.resolve(null);
  const task = fetch(MEME_AUDIO_CUES[kind].url)
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((buf) => (buf ? ctx.decodeAudioData(buf.slice(0)) : null))
    .then((decoded) => {
      if (decoded) decodedCache.set(kind, decoded);
      else loadingCache.delete(kind);
      return decoded;
    })
    .catch(() => {
      loadingCache.delete(kind);
      return null;
    });
  loadingCache.set(kind, task);
  return task;
}

export function stopActiveMemeAudio(fadeMs = 80): void {
  const current = activePlayback;
  if (!current) return;
  activePlayback = null;
  current.stop(fadeMs);
}

/**
 * Unlocks Web Audio synchronously inside the user submit gesture (Enter/Click) so delayed cues
 * (e.g. SwarmStage t=2.00s) play reliably across Chrome, Safari, and Tauri WKWebView.
 */
export function unlockMemeAudio(kind?: TraitMemeKind): void {
  stopActiveMemeAudio(50);
  if (!kind || !isMemeAudioKind(kind)) return;
  const ctx = ensureAudioContext();
  if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => {});
  void preloadMemeAudio(kind);
}

function startWebAudio(ctx: AudioContext, buffer: AudioBuffer, offsetSec: number, gainValue: number): ActivePlayback {
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  const safeOffset = Math.max(0, Math.min(offsetSec, Math.max(0, buffer.duration - 0.05)));
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  src.buffer = buffer;
  gain.gain.setValueAtTime(gainValue, ctx.currentTime);
  src.connect(gain);
  gain.connect(ctx.destination);

  let stopped = false;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;
  const cleanup = (): void => {
    if (stopTimer !== null) { globalThis.clearTimeout(stopTimer); stopTimer = null; }
    try { src.disconnect(); } catch { /* noop */ }
    try { gain.disconnect(); } catch { /* noop */ }
    if (activePlayback === handle) activePlayback = null;
  };
  src.onended = cleanup;

  const handle: ActivePlayback = {
    stop(fadeMs: number): void {
      if (stopped) return;
      stopped = true;
      src.onended = null;
      if (fadeMs > 0 && ctx.state === "running") {
        const now = ctx.currentTime;
        const fadeSec = fadeMs / 1000;
        try {
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);
          src.stop(now + fadeSec + 0.02);
          stopTimer = globalThis.setTimeout(cleanup, Math.ceil(fadeMs + 40));
          return;
        } catch { /* fall through to immediate stop */ }
      }
      try { src.stop(); } catch { /* noop */ }
      cleanup();
    },
  };

  stopActiveMemeAudio(50);
  activePlayback = handle;
  try { src.start(0, safeOffset); } catch { cleanup(); }
  return handle;
}

function startHtmlAudio(url: string, offsetSec: number, gainValue: number): ActivePlayback | null {
  if (typeof Audio !== "function") return null;
  try {
    const audio = new Audio(url);
    audio.preload = "auto";
    audio.volume = Math.max(0, Math.min(1, gainValue));
    let stopped = false;
    const seekSafe = (): void => {
      if (stopped || offsetSec <= 0) return;
      try { audio.currentTime = offsetSec; } catch { /* seek after metadata */ }
    };
    if (offsetSec > 0) audio.addEventListener("loadedmetadata", seekSafe, { once: true });
    seekSafe();
    const handle: ActivePlayback = {
      stop(): void {
        if (stopped) return;
        stopped = true;
        audio.removeEventListener("loadedmetadata", seekSafe);
        try { audio.pause(); audio.currentTime = 0; } catch { /* noop */ }
        if (activePlayback === handle) activePlayback = null;
      },
    };
    stopActiveMemeAudio(50);
    activePlayback = handle;
    void audio.play()?.catch(() => { if (activePlayback === handle) activePlayback = null; });
    return handle;
  } catch {
    return null;
  }
}

export function createMemeAudioCue(kind: MemeAudioKind): MemeAudioController {
  const spec = MEME_AUDIO_CUES[kind];
  let started = false;
  let disposed = false;
  let latestAnimSec = 0;
  let ownPlayback: ActivePlayback | null = null;

  void preloadMemeAudio(kind);

  const launch = (computeOffset: () => number): void => {
    if (started || disposed) return;
    started = true;
    const ctx = ensureAudioContext();
    const cached = decodedCache.get(kind);
    if (ctx && cached) {
      const offset = computeOffset();
      if (offset < cached.duration - 0.1) ownPlayback = startWebAudio(ctx, cached, offset, spec.gain);
      return;
    }
    if (ctx) {
      void preloadMemeAudio(kind).then((decoded) => {
        if (disposed) return;
        const offset = computeOffset();
        if (decoded) {
          if (offset < decoded.duration - 0.1) ownPlayback = startWebAudio(ctx, decoded, offset, spec.gain);
        } else {
          ownPlayback = startHtmlAudio(spec.url, offset, spec.gain);
        }
      });
      return;
    }
    ownPlayback = startHtmlAudio(spec.url, computeOffset(), spec.gain);
  };

  return {
    sync(animSec: number): void {
      latestAnimSec = animSec;
      if (started || disposed || animSec < spec.startSec) return;
      launch(() => Math.max(0, latestAnimSec - spec.startSec));
    },
    playReduced(): void {
      launch(() => spec.reducedOffsetSec);
    },
    stop(fadeMs = 80): void {
      if (disposed) return;
      disposed = true;
      const pb = ownPlayback;
      ownPlayback = null;
      if (pb) pb.stop(fadeMs);
    },
  };
}

export function resetMemeAudioForTests(): void {
  stopActiveMemeAudio(0);
  decodedCache.clear();
  loadingCache.clear();
  sharedCtx = null;
}
