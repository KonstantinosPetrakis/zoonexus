import { Color3 } from '@babylonjs/core';

export const RED_TEAM_TRIM_HEX = '#5c2c52'; // Dusk Orchard plum
export const RED_TEAM_ACCENT_HEX = '#f472b6'; // Dusk Orchard pink

export function isTeamMaterialName(name: string): name is 'team_trim' | 'team_accent' {
  return name === 'team_trim' || name === 'team_accent';
}

export function getRedTeamHexForMaterial(name: 'team_trim' | 'team_accent'): string {
  return name === 'team_trim' ? RED_TEAM_TRIM_HEX : RED_TEAM_ACCENT_HEX;
}

export function remapEmissiveHue(source: Color3, targetLinear: Color3): Color3 | null {
  const peak = Math.max(source.r, source.g, source.b);
  if (peak <= 0.001) return null;
  const targetPeak = Math.max(targetLinear.r, targetLinear.g, targetLinear.b, 0.001);
  const scale = peak / targetPeak;
  return new Color3(targetLinear.r * scale, targetLinear.g * scale, targetLinear.b * scale);
}

export function splitAssetPath(glbPath: string): { rootUrl: string; fileName: string } {
  const lastSlash = glbPath.lastIndexOf('/');
  if (lastSlash < 0) {
    return { rootUrl: '/', fileName: glbPath };
  }
  return {
    rootUrl: glbPath.slice(0, lastSlash + 1),
    fileName: glbPath.slice(lastSlash + 1),
  };
}
