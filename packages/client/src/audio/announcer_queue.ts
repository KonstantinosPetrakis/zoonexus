import { audioManager, AudioManager } from './audio_manager';
import type { AnnouncerClipId, PlaybackHandle } from './audio_types';

interface QueuedAnnouncement {
  readonly clipId: AnnouncerClipId;
  readonly enqueuedAtMs: number;
  readonly priority: 'high' | 'normal';
}

const INTER_CLIP_GAP_MS = 180;
const STALE_NORMAL_AGE_MS = 7000;
const MAX_NORMAL_QUEUE_SIZE = 5;
const FALLBACK_ANNOUNCEMENT_DURATION_MS = 2600;

const HIGH_PRIORITY_CLIPS: ReadonlySet<AnnouncerClipId> = new Set([
  'ann_victory',
  'ann_defeat',
  'ann_first_blood',
  'ann_ace',
  'ann_boss_ally_slain',
  'ann_boss_enemy_slain',
]);

export class AnnouncerQueue {
  private readonly queue: QueuedAnnouncement[] = [];
  private currentHandle: PlaybackHandle | null = null;
  private gapTimer: ReturnType<typeof setTimeout> | null = null;
  private safetyTimer: ReturnType<typeof setTimeout> | null = null;
  private isPlaying = false;

  constructor(
    private readonly audio: AudioManager = audioManager,
    private readonly nowMs: () => number = () => Date.now()
  ) {}

  public enqueue(clipId: AnnouncerClipId): void {
    if (clipId === 'ann_victory' || clipId === 'ann_defeat') {
      // Match-end announcement should supersede minor queued callouts
      for (let i = this.queue.length - 1; i >= 0; i--) {
        if (this.queue[i]!.priority === 'normal') {
          this.queue.splice(i, 1);
        }
      }
    }

    const priority: 'high' | 'normal' = HIGH_PRIORITY_CLIPS.has(clipId) ? 'high' : 'normal';
    const isAlreadyTail = this.queue[this.queue.length - 1]?.clipId === clipId;
    if (isAlreadyTail) return;

    this.queue.push({
      clipId,
      enqueuedAtMs: this.nowMs(),
      priority,
    });

    while (this.queue.length > MAX_NORMAL_QUEUE_SIZE) {
      const oldestNormalIdx = this.queue.findIndex((item) => item.priority === 'normal');
      if (oldestNormalIdx === -1) break;
      this.queue.splice(oldestNormalIdx, 1);
    }

    if (!this.isPlaying && !this.gapTimer) {
      this.playNext();
    }
  }

  public clear(): void {
    this.queue.length = 0;
    if (this.gapTimer) {
      clearTimeout(this.gapTimer);
      this.gapTimer = null;
    }
    if (this.safetyTimer) {
      clearTimeout(this.safetyTimer);
      this.safetyTimer = null;
    }
    this.currentHandle?.stop(0.08);
    this.currentHandle = null;
    this.isPlaying = false;
    this.audio.setMusicDucked(false);
  }

  public getPendingCount(): number {
    return this.queue.length;
  }

  private playNext(): void {
    const now = this.nowMs();
    let next: QueuedAnnouncement | undefined;
    while (this.queue.length > 0) {
      const candidate = this.queue.shift()!;
      if (candidate.priority === 'normal' && now - candidate.enqueuedAtMs > STALE_NORMAL_AGE_MS) {
        continue;
      }
      next = candidate;
      break;
    }

    if (!next) {
      this.isPlaying = false;
      this.currentHandle = null;
      this.audio.setMusicDucked(false);
      return;
    }

    this.isPlaying = true;
    this.audio.setMusicDucked(true);

    let advanced = false;
    const scheduleAdvance = () => {
      if (advanced) return;
      advanced = true;
      if (this.safetyTimer) {
        clearTimeout(this.safetyTimer);
        this.safetyTimer = null;
      }
      this.currentHandle = null;
      this.gapTimer = setTimeout(() => {
        this.gapTimer = null;
        this.playNext();
      }, INTER_CLIP_GAP_MS);
    };

    const handle = this.audio.play(next.clipId, {
      bypassCooldown: true,
      onEnded: scheduleAdvance,
    });

    if (!handle) {
      this.isPlaying = false;
      this.audio.setMusicDucked(false);
      // AudioContext unavailable or announcer channel muted — drain synchronously/quickly
      if (this.queue.length > 0) {
        this.gapTimer = setTimeout(() => {
          this.gapTimer = null;
          this.playNext();
        }, 10);
      }
      return;
    }

    this.currentHandle = handle;
    const maxWaitMs =
      (handle.durationSec > 0 ? handle.durationSec * 1000 : FALLBACK_ANNOUNCEMENT_DURATION_MS) + 450;
    this.safetyTimer = setTimeout(scheduleAdvance, maxWaitMs);
  }
}
