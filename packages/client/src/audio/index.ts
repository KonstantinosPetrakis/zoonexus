export {
  ALL_AUDIO_CLIP_IDS,
  AUDIO_CATALOG,
  CHAMPION_EMOTE_VO_BY_ID,
  CHAMPION_PICK_VO_BY_ID,
  getAudioClipMetadata,
} from './audio_catalog';
export {
  AudioManager,
  audioManager,
  computeChannelEffectiveGain,
  computeDistanceAttenuation2D,
} from './audio_manager';
export type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioManagerDeps,
  AudioNodeLike,
  AudioParamLike,
  GainNodeLike,
  StereoPannerNodeLike,
} from './audio_mixer_types';
export { MusicController, musicController } from './music_controller';
export type { MusicPhaseState } from './music_controller';
export { AnnouncerQueue } from './announcer_queue';
export { GameAudioBridge } from './game_audio_bridge';
export type { GameAudioBridgeOptions } from './game_audio_bridge';
export { RoomAudioController, roomAudioController } from './room_audio_controller';
export {
  playShopToggleSound,
  playUiChatSend,
  playUiClick,
  playUiErrorBlocked,
  playUiHover,
  playUiPanelToggle,
  playUiSlotSwap,
  playUiSummonerSwap,
} from './ui_audio';
export type {
  AnnouncerClipId,
  AudioClipId,
  AudioClipMetadata,
  ChampionClipId,
  CoreClipId,
  ItemClipId,
  MapClipId,
  MinionClipId,
  MixerChannel,
  MonsterClipId,
  MusicTrackId,
  PlaybackHandle,
  PlayClipOptions,
  SpatialPoint2D,
  StructureClipId,
  SummonerClipId,
  UiClipId,
} from './audio_types';
