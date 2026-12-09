import { GraphicsSettings } from '../../game/graphics_settings';

export function formatCooldown(seconds: number): string {
  return seconds >= 10 ? `${Math.ceil(seconds)}` : seconds.toFixed(1);
}

export function formatGameTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export function computeEffectiveSummonerCd(baseCooldown: number, summonerCdr: number): number {
  return Math.round(baseCooldown * Math.max(0.5, 1 - summonerCdr) * 10) / 10;
}

export function areGraphicsSettingsEqual(a: GraphicsSettings, b: GraphicsSettings): boolean {
  return (
    a.shadows === b.shadows &&
    a.surface === b.surface &&
    a.effects === b.effects &&
    a.antiAliasing === b.antiAliasing
  );
}
