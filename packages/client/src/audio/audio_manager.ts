import { AUDIO_CATALOG } from './audio_catalog';
import {
  ActivePlaybackEntry,
  AudioBufferLike,
  AudioContextLike,
  AudioManagerDeps,
  clamp,
  computeChannelEffectiveGain,
  computeDistanceAttenuation2D,
  createPlaybackNodes,
  defaultCreateContext,
  defaultFetchArrayBuffer,
  GainNodeLike,
} from './audio_mixer_types';
import type {
  AudioClipId,
  MixerChannel,
  PlaybackHandle,
  PlayClipOptions,
  SpatialPoint2D,
} from './audio_types';
import { AudioSettings, getClientSettings, subscribeClientSettings } from '../settings/client_settings';

export { computeChannelEffectiveGain, computeDistanceAttenuation2D };
export type { AudioContextLike, AudioManagerDeps, GainNodeLike };

const MAX_CONCURRENT_SOURCES = 32;
const GAIN_SMOOTH_TIME_SEC = 0.02;
const DEFAULT_DUCK_FACTOR = 0.4;

async function ignorePromiseError(promise: Promise<unknown> | undefined): Promise<void> {
  if (!promise) return;
  try {
    await promise;
  } catch {
    // Ignore context resume/close rejections
  }
}

export class AudioManager {
  private readonly createContext: () => AudioContextLike | null;
  private readonly fetchArrayBuffer: (url: string) => Promise<ArrayBuffer | null>;
  private readonly nowMs: () => number;
  private readonly random: () => number;

  private ctx: AudioContextLike | null = null;
  private contextAttempted = false;
  private masterGain: GainNodeLike | null = null;
  private channelGains: Record<MixerChannel, GainNodeLike> | null = null;
  private musicDuckGain: GainNodeLike | null = null;

  private audioSettings: AudioSettings;
  private settingsUnsub: (() => void) | null = null;
  private musicDucked = false;
  private listenerPos: SpatialPoint2D | null = null;
  private unlockListenersAttached = false;
  private onUnlockCallbacks = new Set<() => void>();

  private readonly bufferCache = new Map<AudioClipId, AudioBufferLike>();
  private readonly pendingLoads = new Map<AudioClipId, Promise<AudioBufferLike | null>>();
  private readonly lastPlayedAtMs = new Map<AudioClipId, number>();
  private readonly activeEntries = new Map<number, ActivePlaybackEntry>();
  private readonly activeCountsByClip = new Map<AudioClipId, number>();
  private nextHandleId = 1;

  constructor(deps: AudioManagerDeps = {}) {
    this.createContext = deps.createContext ?? defaultCreateContext;
    this.fetchArrayBuffer = deps.fetchArrayBuffer ?? defaultFetchArrayBuffer;
    this.nowMs = deps.nowMs ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    this.random = deps.random ?? Math.random;

    this.audioSettings = deps.getInitialAudioSettings
      ? deps.getInitialAudioSettings()
      : getClientSettings().audio;

    const sub = deps.subscribeSettings ?? ((cb) => subscribeClientSettings(cb));
    this.settingsUnsub = sub((next) => {
      this.audioSettings = next.audio;
      this.applySettingsToGraph();
    });
  }

  private async resumeContextAndNotify(handleUnlock: () => void): Promise<void> {
    await ignorePromiseError(this.ctx?.resume());
    if (this.ctx?.state !== 'running') return;
    this.removeUnlockListeners(handleUnlock);
    for (const cb of this.onUnlockCallbacks) cb();
    this.onUnlockCallbacks.clear();
  }

  public installUnlockListeners(): void {
    if (this.unlockListenersAttached || typeof window === 'undefined') return;
    this.unlockListenersAttached = true;

    const handleUnlock = () => {
      this.ensureContext();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.resumeContextAndNotify(handleUnlock);
      } else if (this.ctx?.state === 'running') {
        this.removeUnlockListeners(handleUnlock);
        for (const cb of this.onUnlockCallbacks) cb();
        this.onUnlockCallbacks.clear();
      }
    };

    window.addEventListener('pointerdown', handleUnlock, true);
    window.addEventListener('keydown', handleUnlock, true);
    window.addEventListener('touchstart', handleUnlock, true);
  }

  private removeUnlockListeners(handler: () => void): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', handler, true);
    window.removeEventListener('keydown', handler, true);
    window.removeEventListener('touchstart', handler, true);
    this.unlockListenersAttached = false;
  }

  public onUnlocked(cb: () => void): () => void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'running') {
      cb();
      return () => {};
    }
    this.installUnlockListeners();
    this.onUnlockCallbacks.add(cb);
    return () => this.onUnlockCallbacks.delete(cb);
  }

  private ensureContext(): AudioContextLike | null {
    if (this.ctx) return this.ctx;
    if (this.contextAttempted) return null;
    this.contextAttempted = true;

    const ctx = this.createContext();
    if (!ctx) return null;

    this.ctx = ctx;
    const masterGain = ctx.createGain();
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    const musicGain = ctx.createGain();
    const sfxGain = ctx.createGain();
    const announcerGain = ctx.createGain();
    const uiGain = ctx.createGain();
    const musicDuckGain = ctx.createGain();

    musicDuckGain.connect(musicGain);
    musicGain.connect(masterGain);
    sfxGain.connect(masterGain);
    announcerGain.connect(masterGain);
    uiGain.connect(masterGain);

    this.channelGains = {
      music: musicGain,
      sfx: sfxGain,
      announcer: announcerGain,
      ui: uiGain,
    };
    this.musicDuckGain = musicDuckGain;

    this.applySettingsToGraph();
    this.applyMusicDucking();
    return ctx;
  }

  private applySettingsToGraph(): void {
    if (!this.ctx || !this.channelGains || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(1, now, GAIN_SMOOTH_TIME_SEC);
    const channels: MixerChannel[] = ['music', 'sfx', 'announcer', 'ui'];
    for (const channel of channels) {
      const gainVal = computeChannelEffectiveGain(this.audioSettings, channel);
      this.channelGains[channel].gain.setTargetAtTime(gainVal, now, GAIN_SMOOTH_TIME_SEC);
    }
  }

  public setMusicDucked(ducked: boolean): void {
    if (this.musicDucked === ducked) return;
    this.musicDucked = ducked;
    this.applyMusicDucking();
  }

  private applyMusicDucking(): void {
    if (!this.ctx || !this.musicDuckGain) return;
    const target = this.musicDucked ? DEFAULT_DUCK_FACTOR : 1;
    this.musicDuckGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
  }

  public setListenerPosition(pos: SpatialPoint2D | null): void {
    if (!pos) {
      this.listenerPos = null;
      return;
    }
    if (!this.listenerPos) {
      this.listenerPos = { x: pos.x, z: pos.z };
    } else {
      this.listenerPos.x = pos.x;
      this.listenerPos.z = pos.z;
    }

    for (const entry of this.activeEntries.values()) {
      if (entry.worldPos && !entry.stopped) {
        this.updateEntrySpatial(entry);
      }
    }
  }

  private updateEntrySpatial(entry: ActivePlaybackEntry): void {
    if (!this.ctx || !entry.worldPos || !this.listenerPos) return;
    const { gain, pan } = computeDistanceAttenuation2D(entry.worldPos, this.listenerPos);
    const targetGain = entry.baseVolume * gain;
    entry.gainNode.gain.setTargetAtTime(targetGain, this.ctx.currentTime, GAIN_SMOOTH_TIME_SEC);
    if (entry.panNode) {
      entry.panNode.pan.setTargetAtTime(pan, this.ctx.currentTime, GAIN_SMOOTH_TIME_SEC);
    }
  }

  public async loadBuffer(clipId: AudioClipId): Promise<AudioBufferLike | null> {
    const cached = this.bufferCache.get(clipId);
    if (cached) return cached;

    const existing = this.pendingLoads.get(clipId);
    if (existing) return existing;

    const ctx = this.ensureContext();
    if (!ctx) return null;

    const meta = AUDIO_CATALOG[clipId];
    const task = (async (): Promise<AudioBufferLike | null> => {
      try {
        const raw = await this.fetchArrayBuffer(meta.path);
        if (!raw) return null;
        const decoded = await ctx.decodeAudioData(raw);
        this.bufferCache.set(clipId, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.pendingLoads.delete(clipId);
      }
    })();

    this.pendingLoads.set(clipId, task);
    return task;
  }

  public preloadClips(clipIds: readonly AudioClipId[]): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    for (const id of clipIds) {
      if (!this.bufferCache.has(id) && !this.pendingLoads.has(id)) {
        void this.loadBuffer(id);
      }
    }
  }

  public async getClipDurationSec(clipId: AudioClipId): Promise<number | null> {
    const buf = await this.loadBuffer(clipId);
    return buf ? buf.duration : null;
  }

  public play(clipId: AudioClipId, options: PlayClipOptions = {}): PlaybackHandle | null {
    const meta = AUDIO_CATALOG[clipId];
    const ctx = this.ensureContext();
    if (!ctx || !this.channelGains) return null;

    this.installUnlockListeners();
    if (ctx.state === 'suspended') {
      void ignorePromiseError(ctx.resume());
    }

    const loop = options.loop ?? meta.loop;
    if (!loop && computeChannelEffectiveGain(this.audioSettings, meta.channel) <= 0) {
      return null;
    }

    let spatialGain = 1;
    let spatialPan = 0;
    if (options.worldPos && this.listenerPos) {
      const att = computeDistanceAttenuation2D(options.worldPos, this.listenerPos);
      if (att.gain <= 0 && !loop) {
        return null;
      }
      spatialGain = att.gain;
      spatialPan = att.pan;
    }

    const nowMs = this.nowMs();
    if (!options.bypassCooldown && meta.cooldownMs > 0) {
      const last = this.lastPlayedAtMs.get(clipId) ?? -Infinity;
      if (nowMs - last < meta.cooldownMs) {
        return null;
      }
    }

    const activeClipCount = this.activeCountsByClip.get(clipId) ?? 0;
    if (activeClipCount >= meta.maxConcurrent) {
      return null;
    }

    if (
      meta.channel !== 'music' &&
      meta.channel !== 'announcer' &&
      this.activeEntries.size >= MAX_CONCURRENT_SOURCES
    ) {
      return null;
    }

    this.lastPlayedAtMs.set(clipId, nowMs);

    const handleId = this.nextHandleId++;
    const destNode =
      meta.channel === 'music' && this.musicDuckGain
        ? this.musicDuckGain
        : this.channelGains[meta.channel];
    const baseVolume = clamp((options.volume ?? 1) * meta.volumeTrim, 0, 2);
    const initialGain = options.fadeInSec && options.fadeInSec > 0 ? 0.0001 : baseVolume * spatialGain;
    const { gainNode, panNode } = createPlaybackNodes(ctx, destNode, spatialPan, initialGain);

    const entry: ActivePlaybackEntry = {
      handleId,
      clipId,
      meta,
      baseVolume,
      gainNode,
      panNode,
      sourceNode: null,
      worldPos: options.worldPos ? { x: options.worldPos.x, z: options.worldPos.z } : null,
      stopped: false,
      stopTimer: null,
    };

    this.activeEntries.set(handleId, entry);
    this.activeCountsByClip.set(clipId, activeClipCount + 1);

    let knownDurationSec = 0;

    const cleanupEntry = () => this.cleanupEntryById(entry);

    const startSourceWithBuffer = (buffer: AudioBufferLike) => {
      if (entry.stopped) {
        cleanupEntry();
        return;
      }
      knownDurationSec = buffer.duration;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = loop;

      const jitter = options.pitchJitter ?? meta.pitchJitter;
      const jitterFactor = jitter > 0 ? 1 + (this.random() * 2 - 1) * jitter : 1;
      source.playbackRate.setValueAtTime(clamp((options.playbackRate ?? 1) * jitterFactor, 0.5, 2.0), ctx.currentTime);
      source.connect(gainNode);
      entry.sourceNode = source;

      if (options.fadeInSec && options.fadeInSec > 0) {
        const target = entry.baseVolume * (entry.worldPos && this.listenerPos
          ? computeDistanceAttenuation2D(entry.worldPos, this.listenerPos).gain
          : 1);
        gainNode.gain.setTargetAtTime(target, ctx.currentTime, Math.max(0.02, options.fadeInSec / 3));
      }

      source.onended = () => {
        const wasStopped = entry.stopped;
        entry.stopped = true;
        cleanupEntry();
        if (!wasStopped) options.onEnded?.();
      };

      const offset = clamp(options.offsetSec ?? 0, 0, Math.max(0, buffer.duration - 0.01));
      source.start(ctx.currentTime, offset);
    };

    const cachedBuffer = this.bufferCache.get(clipId);
    if (cachedBuffer) {
      knownDurationSec = cachedBuffer.duration;
      startSourceWithBuffer(cachedBuffer);
    } else {
      void (async () => {
        const loaded = await this.loadBuffer(clipId);
        if (!loaded || entry.stopped) {
          cleanupEntry();
          if (!loaded && !entry.stopped) options.onEnded?.();
          return;
        }
        startSourceWithBuffer(loaded);
      })();
    }

    return {
      id: handleId,
      clipId,
      get durationSec() {
        return knownDurationSec;
      },
      stop: (fadeOutSec = 0) => {
        if (entry.stopped) return;
        const hadSource = Boolean(entry.sourceNode);
        this.stopEntryNode(entry, fadeOutSec);
        if (!hadSource) cleanupEntry();
      },
      setWorldPos: (pos: SpatialPoint2D) => {
        if (entry.stopped) return;
        if (!entry.worldPos) entry.worldPos = { x: pos.x, z: pos.z };
        else {
          entry.worldPos.x = pos.x;
          entry.worldPos.z = pos.z;
        }
        this.updateEntrySpatial(entry);
      },
      setVolume: (vol: number) => {
        if (entry.stopped || !this.ctx) return;
        const nextGain = clamp(vol * meta.volumeTrim, 0, 2);
        const spatial = entry.worldPos && this.listenerPos
          ? computeDistanceAttenuation2D(entry.worldPos, this.listenerPos).gain
          : 1;
        entry.gainNode.gain.setTargetAtTime(nextGain * spatial, this.ctx.currentTime, GAIN_SMOOTH_TIME_SEC);
      },
    };
  }

  private stopEntryNode(entry: ActivePlaybackEntry, fadeOutSec: number): void {
    entry.stopped = true;
    if (!entry.sourceNode) return;
    if (fadeOutSec > 0 && this.ctx) {
      entry.gainNode.gain.setTargetAtTime(0.0001, this.ctx.currentTime, Math.max(0.015, fadeOutSec / 3));
      entry.stopTimer = setTimeout(() => {
        try {
          entry.sourceNode?.stop();
        } catch {
          // Ignore already stopped source
        }
        this.cleanupEntryById(entry);
      }, Math.ceil(fadeOutSec * 1000) + 30);
      return;
    }
    try {
      entry.sourceNode.stop();
    } catch {
      // Ignore already stopped source
    }
    this.cleanupEntryById(entry);
  }

  private cleanupEntryById(entry: ActivePlaybackEntry): void {
    if (entry.stopTimer) {
      clearTimeout(entry.stopTimer);
      entry.stopTimer = null;
    }
    if (!this.activeEntries.delete(entry.handleId)) return;
    const curCount = this.activeCountsByClip.get(entry.clipId) ?? 1;
    if (curCount <= 1) this.activeCountsByClip.delete(entry.clipId);
    else this.activeCountsByClip.set(entry.clipId, curCount - 1);
    try {
      entry.sourceNode?.disconnect();
      entry.gainNode.disconnect();
      entry.panNode?.disconnect();
    } catch {
      // Ignore already disconnected nodes
    }
  }

  public stopAllSfx(fadeOutSec = 0.15): void {
    const toStop: ActivePlaybackEntry[] = [];
    for (const entry of this.activeEntries.values()) {
      if (entry.meta.channel === 'sfx' || entry.meta.channel === 'announcer') {
        toStop.push(entry);
      }
    }
    for (const entry of toStop) {
      entry.stopped = true;
      try {
        if (fadeOutSec > 0 && this.ctx) {
          entry.gainNode.gain.setTargetAtTime(0.0001, this.ctx.currentTime, Math.max(0.015, fadeOutSec / 3));
        }
        entry.sourceNode?.stop(this.ctx ? this.ctx.currentTime + fadeOutSec : undefined);
      } catch {
        // Ignore already stopped
      }
    }
  }

  public getActiveCount(): number {
    return this.activeEntries.size;
  }

  public dispose(): void {
    this.settingsUnsub?.();
    this.settingsUnsub = null;
    for (const entry of Array.from(this.activeEntries.values())) {
      entry.stopped = true;
      if (entry.stopTimer) clearTimeout(entry.stopTimer);
      try {
        entry.sourceNode?.stop();
      } catch {
        // Ignore
      }
    }
    this.activeEntries.clear();
    this.activeCountsByClip.clear();
    this.onUnlockCallbacks.clear();
    void ignorePromiseError(this.ctx?.close?.());
    this.ctx = null;
  }
}

export const audioManager = new AudioManager();
