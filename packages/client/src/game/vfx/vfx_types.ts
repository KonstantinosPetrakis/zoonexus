import { Color3, Mesh, ShaderMaterial, StandardMaterial, Vector3 } from '@babylonjs/core';
import { SpellVfxPalette, VfxTextureId } from './vfx_presets';
import { VfxRibbonTrail } from './vfx_ribbon_trail';

export interface ActiveDelayedAoEVfx {
  id: number;
  diameter: number;
  outerRing: Mesh;
  outerMat: StandardMaterial;
  progressDisc: Mesh;
  progressMat: StandardMaterial;
  runeDisc: Mesh | null;
  runeMat: StandardMaterial | null;
  swirlDisc: Mesh | null;
  swirlMat: ShaderMaterial | null;
  elapsed: number;
  wispCooldownSec: number;
  totalDuration: number;
  targetRadius: number;
  wispEmitIntervalSec: number;
  palette: SpellVfxPalette;
  position: Vector3;
  release: () => void;
}

export interface ActiveDetonationVfx {
  diameter: number;
  columnBaseScaleXZ: number;
  columnBaseScaleY: number;
  shockwave: Mesh;
  shockwaveMat: StandardMaterial;
  column: Mesh | null;
  columnMat: ShaderMaterial | null;
  elapsed: number;
  duration: number;
  maxDiameter: number;
  release: () => void;
}

export interface ActiveDashImpactVfx {
  diameter: number;
  pillarBaseScaleXZ: number;
  pillarBaseScaleY: number;
  shockwave: Mesh;
  shockwaveMat: StandardMaterial;
  decal: Mesh | null;
  decalMat: StandardMaterial | null;
  dome: Mesh | null;
  domeMat: ShaderMaterial | null;
  pillar: Mesh | null;
  pillarMat: ShaderMaterial | null;
  elapsed: number;
  shockwaveDuration: number;
  domeDuration: number;
  decalDuration: number;
  maxDiameter: number;
  release: () => void;
}

export interface ActiveCurseclawAuraVfx {
  entityId: number;
  mesh: Mesh;
  material: StandardMaterial;
  elapsed: number;
  moteCooldownSec: number;
  spinSpeed: number;
  moteIntervalSec: number;
  release: () => void;
}

export interface ActiveCharmHeartVfx {
  mesh: Mesh;
  material: StandardMaterial;
  elapsed: number;
  release: () => void;
}

export interface ActiveSimpleBurstVfx {
  mesh: Mesh;
  material: StandardMaterial | ShaderMaterial;
  elapsed: number;
  duration: number;
  onUpdate: (progress: number, mesh: Mesh, mat: StandardMaterial | ShaderMaterial) => void;
  release: () => void;
}

export interface ActiveIgniteVfx {
  mesh: Mesh;
  material: StandardMaterial;
  elapsed: number;
  moteCooldownSec: number;
  release: () => void;
}

export interface ActiveBarrierVfx {
  mesh: Mesh;
  shaderMat: ShaderMaterial | null;
  fallbackMat: StandardMaterial | null;
  elapsed: number;
  moteCooldownSec: number;
}

export interface ActiveExhaustVfx {
  ringMesh: Mesh;
  ringMat: StandardMaterial;
  shackleMesh: Mesh | null;
  shackleMat: StandardMaterial | null;
  elapsed: number;
  moteCooldownSec: number;
  release: () => void;
}

export interface ActiveGhostVfx {
  mistMesh: Mesh;
  mistMat: StandardMaterial;
  trail: VfxRibbonTrail | null;
  lastFootprintPos: Vector3;
  elapsed: number;
  moteCooldownSec: number;
  release: () => void;
}

export interface ActiveFootprintVfx {
  mesh: Mesh;
  material: StandardMaterial;
  elapsed: number;
  duration: number;
  release: () => void;
}

export interface ActiveItemAuraVfx {
  entityId: number;
  slotKey: string;
  presetKey: string;
  textureId: VfxTextureId;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  colorR: number;
  colorG: number;
  colorB: number;
  baseDiameter: number;
  elapsed: number;
  anchor: 'ground' | 'center';
  yOffset: number;
  spinSpeed: number;
  pulseAmp: number;
  baseAlpha: number;
  moteCooldownSec: number;
  moteIntervalSec: number;
  moteTexture: VfxTextureId;
  moteCoreColor: Color3;
  moteEdgeColor: Color3;
  moteMinSize: number;
  moteMaxSize: number;
  moteEmitRadius: number;
  moteSpeed: number;
  moteGravityY: number;
  moteUpBias: number;
}

export interface ActiveFresnelShellVfx {
  mesh: Mesh;
  shaderMat: ShaderMaterial | null;
  fallbackMat: StandardMaterial | null;
  ringMesh: Mesh | null;
  ringMat: StandardMaterial | null;
  elapsed: number;
  moteCooldownSec: number;
  release: () => void;
}
