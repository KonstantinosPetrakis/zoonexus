export type AspectPreset = '16:9' | '9:16' | '21:9';

export type SceneNumber = 1 | 2 | 3 | 4 | 5 | 6;

export interface Resolution {
  width: number;
  height: number;
}

export const ASPECT_RESOLUTIONS: Readonly<Record<AspectPreset, Resolution>> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '21:9': { width: 2560, height: 1080 },
};

export interface SceneMetadata {
  id: SceneNumber;
  slug: string;
  title: string;
  durationSec: number;
  hasHud: boolean;
}

export const PROMO_SCENES: readonly SceneMetadata[] = [
  {
    id: 1,
    slug: 'scene1_top_lane_drone',
    title: 'Blue Base to Bramblehorn Pit (Top Lane Drone)',
    durationSec: 5.0,
    hasHud: false,
  },
  {
    id: 2,
    slug: 'scene2_river_altars',
    title: 'Blue Altar to Red Altar (Top-Down River Drone)',
    durationSec: 7.5,
    hasHud: false,
  },
  {
    id: 3,
    slug: 'scene3_hero_duel',
    title: '1v1 Champion Duel (Player POV HUD)',
    durationSec: 5.5,
    hasHud: true,
  },
  {
    id: 4,
    slug: 'scene4_boss_fight',
    title: '3v1 Team Fight vs Bramblehorn',
    durationSec: 5.5,
    hasHud: false,
  },
  {
    id: 5,
    slug: 'scene5_nexus_victory',
    title: 'Red Nexus Destruction & Clean Victory',
    durationSec: 4.5,
    hasHud: false,
  },
  {
    id: 6,
    slug: 'scene6_glass_shatter_logo',
    title: 'Glass Shatter & Zoonexus Cosmic Meteor Reveal',
    durationSec: 3.5,
    hasHud: false,
  },
];

export interface PromoAudioCue {
  /** Audio path relative to `packages/client/public/` (e.g. `audio/announcer/ann_victory.mp3`) or `'__synth_glass_shatter__'` */
  asset: string;
  /** Offset in seconds from the start of the scene */
  atSec: number;
  /** Linear volume multiplier (default 1.0) */
  volume?: number;
}

export type VideoFormatPreset = 'mp4' | 'webm' | 'both';

export interface PromoRunConfig {
  aspect: AspectPreset;
  width: number;
  height: number;
  renderFps: number;
  fps: number;
  scenes: SceneNumber[];
  outPath: string;
  format: VideoFormatPreset;
  maxSizeMb: number | null;
  logoPath: string;
  musicPath: string | null;
  headless: boolean;
  gpuIndex: number;
  includeAudio: boolean;
  keepTemp: boolean;
}

export interface PromoBrowserBootConfig {
  width: number;
  height: number;
  aspect: AspectPreset;
  renderFps: number;
  logoUrl: string;
  shatterBgUrl: string;
}

export interface PromoSceneController {
  readonly id: SceneNumber;
  readonly durationSec: number;
  readonly hasHud: boolean;
  setup: () => Promise<void>;
  step: (elapsedSec: number, dtSec: number) => void;
  getAudioCues: () => readonly PromoAudioCue[];
  dispose: () => void;
}

export interface PromoDirectorApi {
  boot: (config: PromoBrowserBootConfig) => Promise<void>;
  prepareScene: (
    sceneId: SceneNumber
  ) => Promise<{ durationSec: number; audioCues: PromoAudioCue[] }>;
  stepFrame: (elapsedSec: number, dtSec: number) => Promise<void>;
}
