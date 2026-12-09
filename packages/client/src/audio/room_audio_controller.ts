import type { ChatMessage, RoomPhase, RoomStatePacket } from '@zoonexus/shared';
import { CHAMPION_PICK_VO_BY_ID } from './audio_catalog';
import { audioManager, AudioManager } from './audio_manager';
import { musicController, MusicController } from './music_controller';

interface TrackedLobbyPlayer {
  readonly ready: boolean;
  readonly hoveredChampionId?: string;
  readonly championId?: string;
}

export class RoomAudioController {
  private prevPhase: RoomPhase | null = null;
  private prevPlayerCount = 0;
  private prevCountdown: number | undefined;
  private readonly prevPlayers = new Map<string, TrackedLobbyPlayer>();

  constructor(
    private readonly audio: AudioManager = audioManager,
    private readonly music: MusicController = musicController
  ) {}

  public reset(): void {
    this.prevPhase = null;
    this.prevPlayerCount = 0;
    this.prevCountdown = undefined;
    this.prevPlayers.clear();
    this.music.stopMusic(0.4);
  }

  public onRoomJoined(): void {
    this.audio.play('sfx_ui_lobby_join');
  }

  public onRoomError(): void {
    this.audio.play('sfx_ui_error_blocked');
  }

  public onChatMessage(
    message: ChatMessage,
    phase: RoomPhase | null,
    localPlayerId: string | null
  ): void {
    if (message.senderId === localPlayerId) return;
    if (message.senderName === 'System') return;
    const isMatch = phase === 'IN_GAME' || phase === 'POST_GAME';
    this.audio.play(isMatch ? 'sfx_ui_chat_ingame' : 'sfx_ui_chat_lobby');
  }

  public onRoomState(state: RoomStatePacket, localPlayerId: string | null): void {
    const { phase, players, countdownSeconds } = state;

    if (phase === 'CHAMPION_SELECT' && this.prevPhase !== 'CHAMPION_SELECT') {
      this.music.enterChampSelect();
      this.audio.play('sfx_ui_champ_select_enter');
      this.audio.preloadClips([
        'mus_champ_select',
        'sfx_ui_champ_swap',
        'sfx_ui_champ_lock',
        'sfx_ui_countdown_tick',
        'sfx_ui_match_start',
        'vo_kikicha_pick',
        'vo_lily_pick',
        'vo_ignatius_pick',
      ]);
    } else if (this.prevPhase === 'CHAMPION_SELECT' && phase === 'IN_GAME') {
      this.audio.play('sfx_ui_match_start', { bypassCooldown: true });
    } else if (phase === 'LOBBY' && this.prevPhase !== 'LOBBY' && this.prevPhase !== null) {
      this.music.stopMusic(0.45);
    }

    if (phase === 'LOBBY') {
      if (this.prevPhase === 'LOBBY' && players.length > this.prevPlayerCount) {
        this.audio.play('sfx_ui_lobby_join');
      }
      for (const p of players) {
        const prev = this.prevPlayers.get(p.id);
        if (prev && !prev.ready && p.ready) {
          this.audio.play('sfx_ui_lobby_ready');
        }
      }
    }

    if (phase === 'CHAMPION_SELECT') {
      for (const p of players) {
        const prev = this.prevPlayers.get(p.id);
        if (prev) {
          if (!prev.championId && p.championId) {
            this.audio.play('sfx_ui_champ_lock');
            if (p.id === localPlayerId) {
              const vo = CHAMPION_PICK_VO_BY_ID[p.championId];
              if (vo) this.audio.play(vo, { bypassCooldown: true });
            }
          } else if (prev.hoveredChampionId !== p.hoveredChampionId && p.hoveredChampionId) {
            this.audio.play('sfx_ui_champ_swap');
          }
        }
      }

      if (
        countdownSeconds !== undefined &&
        countdownSeconds !== this.prevCountdown &&
        countdownSeconds > 0 &&
        countdownSeconds <= 5
      ) {
        this.audio.play('sfx_ui_countdown_tick');
      }

      const allLocked =
        players.length > 0 && players.every((p) => Boolean(p.championId));
      this.music.notifyChampSelectAllLocked(allLocked);
    }

    this.prevPhase = phase;
    this.prevPlayerCount = players.length;
    this.prevCountdown = countdownSeconds;
    this.prevPlayers.clear();
    for (const p of players) {
      this.prevPlayers.set(p.id, {
        ready: p.ready,
        hoveredChampionId: p.hoveredChampionId,
        championId: p.championId,
      });
    }
  }
}

export const roomAudioController = new RoomAudioController();
