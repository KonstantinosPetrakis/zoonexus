import { audioManager, AudioManager } from './audio_manager';
import type { MusicTrackId, PlaybackHandle } from './audio_types';

export type MusicPhaseState = 'idle' | 'champ_select' | 'in_game' | 'post_game';

const CHAMP_SELECT_TAIL_SECONDS = 5;
const CHAMP_SELECT_CROSSFADE_SEC = 0.35;

export class MusicController {
  private state: MusicPhaseState = 'idle';
  private activeTrackId: MusicTrackId | null = null;
  private activeHandle: PlaybackHandle | null = null;
  private champSelectResolved = false;
  private champSelectLockToken = 0;

  constructor(private readonly audio: AudioManager = audioManager) {}

  public getState(): MusicPhaseState {
    return this.state;
  }

  public getActiveTrackId(): MusicTrackId | null {
    return this.activeTrackId;
  }

  public isChampSelectResolved(): boolean {
    return this.champSelectResolved;
  }

  public stopMusic(fadeOutSec = 0.45): void {
    this.champSelectLockToken++;
    this.state = 'idle';
    this.activeTrackId = null;
    this.champSelectResolved = false;
    this.activeHandle?.stop(fadeOutSec);
    this.activeHandle = null;
  }

  public enterChampSelect(): void {
    if (this.state === 'champ_select' && this.activeHandle) return;
    this.stopCurrentHandle(0.35);
    this.state = 'champ_select';
    this.activeTrackId = 'mus_champ_select';
    this.champSelectResolved = false;
    this.champSelectLockToken++;
    this.activeHandle = this.audio.play('mus_champ_select', {
      loop: true,
      fadeInSec: 0.45,
      bypassCooldown: true,
    });
  }

  public notifyChampSelectAllLocked(allLocked: boolean): void {
    if (this.state !== 'champ_select' || !allLocked || this.champSelectResolved) {
      return;
    }
    this.champSelectResolved = true;
    const token = ++this.champSelectLockToken;

    void (async () => {
      const durationSec = await this.audio.getClipDurationSec('mus_champ_select');
      if (
        token !== this.champSelectLockToken ||
        this.state !== 'champ_select' ||
        durationSec === null ||
        durationSec <= 0
      ) {
        return;
      }
      const tailOffsetSec = Math.max(0, durationSec - CHAMP_SELECT_TAIL_SECONDS);
      this.activeHandle?.stop(CHAMP_SELECT_CROSSFADE_SEC);
      this.activeHandle = this.audio.play('mus_champ_select', {
        loop: false,
        offsetSec: tailOffsetSec,
        fadeInSec: CHAMP_SELECT_CROSSFADE_SEC,
        bypassCooldown: true,
      });
    })();
  }

  public enterMatch(): void {
    if (this.state === 'in_game' && this.activeHandle) return;
    this.stopCurrentHandle(0.4);
    this.state = 'in_game';
    this.activeTrackId = 'mus_main_game';
    this.champSelectResolved = false;
    this.champSelectLockToken++;
    this.audio.setMusicDucked(false);
    this.activeHandle = this.audio.play('mus_main_game', {
      loop: true,
      fadeInSec: 0.6,
      bypassCooldown: true,
    });
  }

  public playMatchEndStinger(isVictory: boolean): void {
    if (this.state === 'post_game') return;
    this.stopCurrentHandle(0.35);
    this.state = 'post_game';
    const trackId: MusicTrackId = isVictory ? 'mus_stinger_victory' : 'mus_stinger_defeat';
    this.activeTrackId = trackId;
    this.champSelectLockToken++;
    this.audio.setMusicDucked(false);
    this.activeHandle = this.audio.play(trackId, {
      loop: false,
      fadeInSec: 0.1,
      bypassCooldown: true,
    });
  }

  public setDucked(ducked: boolean): void {
    this.audio.setMusicDucked(ducked);
  }

  private stopCurrentHandle(fadeOutSec: number): void {
    this.activeHandle?.stop(fadeOutSec);
    this.activeHandle = null;
  }
}

export const musicController = new MusicController();
