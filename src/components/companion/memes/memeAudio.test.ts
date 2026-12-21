import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createMemeAudioCue,
  MEME_AUDIO_CUES,
  resetMemeAudioForTests,
  stopActiveMemeAudio,
  unlockMemeAudio,
} from "./memeAudio";

interface FakeSource {
  buffer: AudioBuffer | null;
  onended: (() => void) | null;
  readonly started: Array<{ when: number; offset: number }>;
  readonly stopped: Array<number | undefined>;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: (when?: number, offset?: number) => void;
  stop: (when?: number) => void;
}

interface FakeGain {
  readonly gain: {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
    cancelScheduledValues: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function installWebAudioMock(durationByUrl: Record<string, number>, delayDecode = false) {
  const sources: FakeSource[] = [];
  const gains: FakeGain[] = [];
  const pendingDecodes: Array<() => void> = [];
  const resume = vi.fn(() => Promise.resolve());
  const ctxState: { state: AudioContextState; currentTime: number } = { state: "suspended", currentTime: 10 };

  class FakeAudioContext {
    get state(): AudioContextState { return ctxState.state; }
    get currentTime(): number { return ctxState.currentTime; }
    destination = {} as AudioDestinationNode;
    resume = () => { ctxState.state = "running"; return resume(); };
    createBufferSource(): AudioBufferSourceNode {
      const src: FakeSource = {
        buffer: null,
        onended: null,
        started: [],
        stopped: [],
        connect: vi.fn(),
        disconnect: vi.fn(),
        start(when = 0, offset = 0) { src.started.push({ when, offset }); },
        stop(when?: number) { src.stopped.push(when); },
      };
      sources.push(src);
      return src as unknown as AudioBufferSourceNode;
    }
    createGain(): GainNode {
      const gainNode: FakeGain = {
        gain: {
          value: 1,
          setValueAtTime: vi.fn((v: number) => { gainNode.gain.value = v; }),
          cancelScheduledValues: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(gainNode);
      return gainNode as unknown as GainNode;
    }
    decodeAudioData(buf: ArrayBuffer): Promise<AudioBuffer> {
      const duration = new Float64Array(buf)[0] ?? 4.9;
      const result = { duration } as AudioBuffer;
      if (!delayDecode) return Promise.resolve(result);
      return new Promise<AudioBuffer>((resolve) => { pendingDecodes.push(() => resolve(result)); });
    }
  }

  const fetchMock = vi.fn((url: string) => {
    const dur = durationByUrl[url] ?? 4.9;
    const arr = new Float64Array([dur]).buffer;
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(arr) } as unknown as Response);
  });

  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("fetch", fetchMock);
  return { sources, gains, resume, ctxState, fetchMock, pendingDecodes };
}

const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

afterEach(() => {
  resetMemeAudioForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("memeAudio — frame-locked Trait audio cues", () => {
  it("calibrates exact start offsets for Mog (0.00s) and Swarm (2.00s)", () => {
    expect(MEME_AUDIO_CUES.mog.startSec).toBe(0);
    expect(MEME_AUDIO_CUES.mog.reducedOffsetSec).toBeCloseTo(1.72, 2);
    expect(MEME_AUDIO_CUES.mog.url).toContain("trait-mog-bye-bye");

    expect(MEME_AUDIO_CUES.swarm.startSec).toBeCloseTo(2.0, 3);
    expect(MEME_AUDIO_CUES.swarm.reducedOffsetSec).toBeCloseTo(1.68, 2);
    expect(MEME_AUDIO_CUES.swarm.url).toContain("trait-swarm-xqc");
  });

  it("unlocks Web Audio on user gesture and delays Swarm vocal until exact t=2.00s", async () => {
    const mock = installWebAudioMock({ [MEME_AUDIO_CUES.swarm.url]: 2.9 });
    unlockMemeAudio("swarm");
    expect(mock.resume).toHaveBeenCalledTimes(1);
    await flush();

    const cue = createMemeAudioCue("swarm");
    cue.sync(0);
    cue.sync(1.25);
    cue.sync(1.999);
    expect(mock.sources).toHaveLength(0);

    cue.sync(2.0);
    expect(mock.sources).toHaveLength(1);
    expect(mock.sources[0]?.started).toEqual([{ when: 0, offset: 0 }]);

    cue.sync(2.5);
    cue.sync(3.7);
    expect(mock.sources).toHaveLength(1);
    cue.stop(80);
    expect(mock.sources[0]?.stopped).toHaveLength(1);
  });

  it("compensates cold-decode latency on Mog so Bye Bye stays locked to 1.88s", async () => {
    const mock = installWebAudioMock({ [MEME_AUDIO_CUES.mog.url]: 4.9 }, true);
    unlockMemeAudio("mog");
    const cue = createMemeAudioCue("mog");
    cue.sync(0);
    cue.sync(0.032);
    cue.sync(0.048);
    expect(mock.sources).toHaveLength(0);

    await flush();
    mock.pendingDecodes.splice(0).forEach((fn) => fn());
    await flush();

    expect(mock.sources).toHaveLength(1);
    expect(mock.sources[0]?.started[0]?.offset).toBeCloseTo(0.048, 3);
  });

  it("never plays Swarm audio if cancelled before t=2.00s or while decoding", async () => {
    const mock = installWebAudioMock({ [MEME_AUDIO_CUES.swarm.url]: 2.9 }, true);
    const cue = createMemeAudioCue("swarm");
    cue.sync(0.5);
    cue.sync(1.4);
    cue.stop(80);
    cue.sync(2.2);

    await flush();
    mock.pendingDecodes.splice(0).forEach((fn) => fn());
    await flush();

    expect(mock.sources).toHaveLength(0);
  });

  it("fades out active audio on cancel or when switching to another meme", async () => {
    const mock = installWebAudioMock({
      [MEME_AUDIO_CUES.mog.url]: 4.9,
      [MEME_AUDIO_CUES.swarm.url]: 2.9,
    });
    unlockMemeAudio("mog");
    await flush();
    const mog = createMemeAudioCue("mog");
    mog.sync(0);
    expect(mock.sources).toHaveLength(1);

    stopActiveMemeAudio(140);
    expect(mock.gains[0]?.gain.exponentialRampToValueAtTime).toHaveBeenCalled();
    expect(mock.sources[0]?.stopped).toHaveLength(1);

    mog.stop(0);
    unlockMemeAudio("tung");
    expect(mock.sources).toHaveLength(1);
  });

  it("plays reduced-motion peak offsets and falls back safely to HTMLAudioElement", () => {
    const play = vi.fn(() => Promise.reject(new Error("autoplay blocked")));
    const pause = vi.fn();
    const instances: Array<{ src: string; currentTime: number; volume: number }> = [];
    class FakeAudio {
      src: string;
      preload = "";
      volume = 1;
      currentTime = 0;
      play = play;
      pause = pause;
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
      constructor(url: string) {
        this.src = url;
        instances.push(this);
      }
    }
    vi.stubGlobal("AudioContext", undefined);
    vi.stubGlobal("Audio", FakeAudio);

    const mog = createMemeAudioCue("mog");
    mog.playReduced();
    expect(instances).toHaveLength(1);
    expect(instances[0]?.currentTime).toBeCloseTo(1.72, 2);
    expect(play).toHaveBeenCalledTimes(1);

    mog.stop(80);
    expect(pause).toHaveBeenCalledTimes(1);
  });
});
