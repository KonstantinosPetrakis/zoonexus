/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEBUGGING_CREATE_POLYLINES?: string;
  readonly VITE_NORMAL_CAST?: string;
  readonly VITE_NORMAL_CAST_SLOTS?: string;
  readonly VITE_QUICK_CAST_SLOTS?: string;
  readonly VITE_CAMERA_PAN_SPEED?: string;
  readonly VITE_AUDIO_MASTER?: string;
  readonly VITE_AUDIO_MUSIC?: string;
  readonly VITE_AUDIO_SFX?: string;
  readonly VITE_AUDIO_ANNOUNCER?: string;
  readonly VITE_AUDIO_UI?: string;
  readonly VITE_GRAPHICS_AA?: string;
  readonly VITE_GRAPHICS_SHADOWS?: string;
  readonly VITE_GRAPHICS_SURFACE?: string;
  readonly VITE_GRAPHICS_EFFECTS?: string;
  readonly VITE_SHOW_TEAM_AND_POSITION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
