import type { AudioSettings } from '../settings/client_settings';
import type {
  AudioClipId,
  AudioClipMetadata,
  MixerChannel,
  SpatialPoint2D,
} from './audio_types';

export interface ActivePlaybackEntry {
  readonly handleId: number;
  readonly clipId: AudioClipId;
  readonly meta: AudioClipMetadata;
  readonly baseVolume: number;
  readonly gainNode: GainNodeLike;
  readonly panNode: StereoPannerNodeLike | null;
  sourceNode: AudioBufferSourceNodeLike | null;
  worldPos: SpatialPoint2D | null;
  stopped: boolean;
  stopTimer: ReturnType<typeof setTimeout> | null;
}

export function createPlaybackNodes(
  ctx: AudioContextLike,
  destNode: AudioNodeLike,
  spatialPan: number,
  initialGain: number
): { gainNode: GainNodeLike; panNode: StereoPannerNodeLike | null } {
  const gainNode = ctx.createGain();
  const panNode = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  if (panNode) {
    panNode.pan.setValueAtTime(spatialPan, ctx.currentTime);
    gainNode.connect(panNode);
    panNode.connect(destNode);
  } else {
    gainNode.connect(destNode);
  }
  gainNode.gain.setValueAtTime(initialGain, ctx.currentTime);
  return { gainNode, panNode };
}

export const FULL_VOLUME_RADIUS_METERS = 10;
export const MAX_HEARABLE_RADIUS_METERS = 42;
export const STEREO_PAN_SCALE_METERS = 24;

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): void;
  setTargetAtTime(target: number, startTime: number, timeConstant: number): void;
  linearRampToValueAtTime?(value: number, endTime: number): void;
  cancelScheduledValues?(cancelTime: number): void;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): void;
  disconnect(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

export interface StereoPannerNodeLike extends AudioNodeLike {
  readonly pan: AudioParamLike;
}

export interface AudioBufferLike {
  readonly duration: number;
}

export interface AudioBufferSourceNodeLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  readonly playbackRate: AudioParamLike;
  onended: ((ev: Event) => unknown) | null;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

export interface AudioContextLike {
  readonly state: 'suspended' | 'running' | 'closed' | string;
  readonly currentTime: number;
  readonly destination: AudioNodeLike;
  resume(): Promise<void>;
  close?(): Promise<void>;
  createGain(): GainNodeLike;
  createBufferSource(): AudioBufferSourceNodeLike;
  createStereoPanner?: () => StereoPannerNodeLike;
  decodeAudioData(audioData: ArrayBuffer): Promise<AudioBufferLike>;
}

export interface AudioManagerDeps {
  createContext?: () => AudioContextLike | null;
  fetchArrayBuffer?: (url: string) => Promise<ArrayBuffer | null>;
  nowMs?: () => number;
  random?: () => number;
  subscribeSettings?: (listener: (settings: { audio: AudioSettings }) => void) => () => void;
  getInitialAudioSettings?: () => AudioSettings;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isAudioContextCtor(value: unknown): value is typeof AudioContext {
  return typeof value === 'function';
}

export function defaultCreateContext(): AudioContextLike | null {
  if (typeof window === 'undefined') return null;
  if (typeof window.AudioContext === 'function') {
    try {
      return new window.AudioContext();
    } catch {
      return null;
    }
  }
  const webkitCtor: unknown = Reflect.get(window, 'webkitAudioContext');
  if (!isAudioContextCtor(webkitCtor)) return null;
  try {
    return new webkitCtor();
  } catch {
    return null;
  }
}

export async function defaultFetchArrayBuffer(url: string): Promise<ArrayBuffer | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

export function computeDistanceAttenuation2D(
  worldPos: SpatialPoint2D,
  listener: SpatialPoint2D
): { gain: number; pan: number } {
  const dx = worldPos.x - listener.x;
  const dz = worldPos.z - listener.z;
  const dist = Math.hypot(dx, dz);
  if (dist >= MAX_HEARABLE_RADIUS_METERS) {
    return { gain: 0, pan: 0 };
  }
  const pan = clamp(dx / STEREO_PAN_SCALE_METERS, -0.65, 0.65);
  if (dist <= FULL_VOLUME_RADIUS_METERS) {
    return { gain: 1, pan };
  }
  const t =
    (dist - FULL_VOLUME_RADIUS_METERS) /
    (MAX_HEARABLE_RADIUS_METERS - FULL_VOLUME_RADIUS_METERS);
  const gain = Math.pow(clamp(1 - t, 0, 1), 1.6);
  return { gain, pan };
}

export function computeChannelEffectiveGain(
  settings: AudioSettings,
  channel: MixerChannel
): number {
  if (settings.muted.master || settings.muted[channel]) return 0;
  const master = clamp(settings.volumes.master / 100, 0, 1);
  const chan = clamp(settings.volumes[channel] / 100, 0, 1);
  return Math.pow(master, 1.35) * Math.pow(chan, 1.35);
}
