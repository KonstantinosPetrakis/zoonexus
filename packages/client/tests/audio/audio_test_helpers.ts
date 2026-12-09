import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  GainNodeLike,
  StereoPannerNodeLike,
} from '../../src/audio/audio_mixer_types';
import { AudioManager } from '../../src/audio/audio_manager';
import type { AudioSettings } from '../../src/settings/client_settings';

export function createDefaultTestAudioSettings(
  overrides: Partial<{
    volumes: Partial<AudioSettings['volumes']>;
    muted: Partial<AudioSettings['muted']>;
  }> = {}
): AudioSettings {
  return {
    volumes: {
      master: 100,
      music: 100,
      sfx: 100,
      announcer: 100,
      ui: 100,
      ...overrides.volumes,
    },
    muted: {
      master: false,
      music: false,
      sfx: false,
      announcer: false,
      ui: false,
      ...overrides.muted,
    },
  };
}

export interface FakeParamRecord extends AudioParamLike {
  lastTarget: number | null;
  lastValue: number | null;
}

export interface FakeGainNode extends GainNodeLike {
  readonly gain: FakeParamRecord;
}

export interface FakePannerNode extends StereoPannerNodeLike {
  readonly pan: FakeParamRecord;
}

export interface FakeSourceNode extends AudioBufferSourceNodeLike {
  startedAt: { when?: number; offset?: number } | null;
  stopped: boolean;
}

function createFakeParam(initial = 1): FakeParamRecord {
  const param: FakeParamRecord = {
    value: initial,
    lastTarget: null,
    lastValue: initial,
    setValueAtTime(v: number) {
      param.value = v;
      param.lastValue = v;
    },
    setTargetAtTime(t: number) {
      param.value = t;
      param.lastTarget = t;
    },
  };
  return param;
}

export interface FakeAudioEnv {
  ctx: AudioContextLike;
  gains: FakeGainNode[];
  panners: FakePannerNode[];
  sources: FakeSourceNode[];
  emitSettings: (audio: AudioSettings) => void;
  setAudioSettings: (audio: AudioSettings) => void;
  createManager: () => AudioManager;
  advanceTimeSec: (sec: number) => void;
}

export function createFakeAudioEnv(
  initialAudio: AudioSettings = createDefaultTestAudioSettings(),
  durationSec = 10
): FakeAudioEnv {
  let currentTime = 0;
  let settingsState = initialAudio;
  const listeners = new Set<(s: { audio: AudioSettings }) => void>();
  const gains: FakeGainNode[] = [];
  const panners: FakePannerNode[] = [];
  const sources: FakeSourceNode[] = [];
  const destination: AudioNodeLike = {
    connect() {},
    disconnect() {},
  };

  const ctx: AudioContextLike = {
    state: 'running',
    get currentTime() {
      return currentTime;
    },
    destination,
    async resume() {},
    async close() {},
    createGain() {
      const node: FakeGainNode = {
        gain: createFakeParam(1),
        connect() {},
        disconnect() {},
      };
      gains.push(node);
      return node;
    },
    createStereoPanner() {
      const node: FakePannerNode = {
        pan: createFakeParam(0),
        connect() {},
        disconnect() {},
      };
      panners.push(node);
      return node;
    },
    createBufferSource() {
      const node: FakeSourceNode = {
        buffer: null,
        loop: false,
        playbackRate: createFakeParam(1),
        onended: null,
        startedAt: null,
        stopped: false,
        connect() {},
        disconnect() {},
        start(when?: number, offset?: number) {
          node.startedAt = { when, offset };
        },
        stop() {
          node.stopped = true;
        },
      };
      sources.push(node);
      return node;
    },
    async decodeAudioData(): Promise<AudioBufferLike> {
      return { duration: durationSec };
    },
  };

  let fakeNowMs = 1000;

  return {
    ctx,
    gains,
    panners,
    sources,
    emitSettings(audio) {
      settingsState = audio;
      for (const l of listeners) l({ audio });
    },
    setAudioSettings(audio) {
      settingsState = audio;
      for (const l of listeners) l({ audio });
    },
    createManager() {
      return new AudioManager({
        createContext: () => ctx,
        fetchArrayBuffer: async () => new ArrayBuffer(8),
        getInitialAudioSettings: () => settingsState,
        subscribeSettings: (cb) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
        nowMs: () => fakeNowMs,
        random: () => 0.5,
      });
    },
    advanceTimeSec(sec: number) {
      currentTime += sec;
      fakeNowMs += sec * 1000;
    },
  };
}
