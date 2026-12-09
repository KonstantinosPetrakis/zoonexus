import {
  EntityInventorySlotSnapshot,
  mobaToMeters,
  resolveEffectiveMechanics,
  SummonerSpellId,
} from '@zoonexus/shared';
import {
  ITEM_MECHANICS_BY_ID,
  resolveChampion,
  SUMMONER_SPELL_REGISTRY,
} from '@zoonexus/content';

export type CastableSpellSlot = 'Q' | 'W' | 'E' | 'R' | 'D' | 'F';

export type PendingCastTarget =
  | { kind: 'spell'; slot: CastableSpellSlot }
  | { kind: 'item'; slotIndex: number };

export type CastTargetMode =
  | 'ground'
  | 'enemy_unit'
  | 'enemy_champion'
  | 'ally_champion'
  | 'ally_or_self'
  | 'smite_target';

export interface PendingCastSpec {
  targetMode: CastTargetMode;
  rangeMeters: number;
  aoeRadiusMeters?: number;
  canHitStructures?: boolean;
  shape?: 'circle' | 'line' | 'cone' | 'self_ring';
  widthMeters?: number;
  angleDeg?: number;
}

export interface TargetCandidateInfo {
  entityType?:
    | 'champion'
    | 'minion'
    | 'monster'
    | 'objective'
    | 'projectile'
    | 'altar'
    | 'relic'
    | 'trap'
    | 'pickup';
  team?: 'blue' | 'red' | 'neutral';
  isDead?: boolean;
  untargetable?: boolean;
  isActive?: boolean;
}

/**
 * Resolves range, AoE radius, and targeting constraints for a non-self-cast spell or summoner spell.
 * Returns `null` for instant self-cast abilities that execute without target confirmation.
 */
export function resolveSpellCastSpec(
  slot: CastableSpellSlot,
  championId?: string,
  summonerId?: SummonerSpellId
): PendingCastSpec | null {
  if (slot === 'D' || slot === 'F') {
    const def = summonerId ? SUMMONER_SPELL_REGISTRY[summonerId] : undefined;
    if (!def || def.castType === 'self') return null;

    const rangeMeters = def.rangeMobaUnits ? mobaToMeters(def.rangeMobaUnits) : 0;
    if (def.castType === 'ground_target') {
      return { targetMode: 'ground', rangeMeters };
    }
    if (def.id === 'smite') {
      return { targetMode: 'smite_target', rangeMeters };
    }
    if (def.targetFilter === 'enemy_champion') {
      return { targetMode: 'enemy_champion', rangeMeters };
    }
    return { targetMode: 'enemy_unit', rangeMeters };
  }

  const champDef = resolveChampion(championId);
  const spellDef = champDef.spells[slot];
  if (!spellDef || spellDef.castType === 'self' || spellDef.castType === 'passive') return null;

  const rangeMeters =
    'range' in spellDef && typeof spellDef.range === 'number' ? mobaToMeters(spellDef.range) : 0;
  let aoeRadiusMeters: number | undefined;
  if ('radius' in spellDef && typeof spellDef.radius === 'number') {
    aoeRadiusMeters = mobaToMeters(spellDef.radius);
  } else if ('impactRadius' in spellDef && typeof spellDef.impactRadius === 'number') {
    aoeRadiusMeters = mobaToMeters(spellDef.impactRadius);
  } else if ('triggerRadius' in spellDef && typeof spellDef.triggerRadius === 'number') {
    aoeRadiusMeters = mobaToMeters(spellDef.triggerRadius);
  }

  if (spellDef.castType === 'direction') {
    return {
      targetMode: 'ground',
      rangeMeters,
      shape: spellDef.indicatorShape ?? 'line',
      widthMeters: spellDef.indicatorWidth ? mobaToMeters(spellDef.indicatorWidth) : undefined,
      angleDeg: spellDef.indicatorAngleDeg,
    };
  }
  if (spellDef.castType === 'ground_target') {
    return { targetMode: 'ground', rangeMeters, aoeRadiusMeters, shape: 'circle' };
  }
  if (spellDef.castType === 'target_unit') {
    return {
      targetMode: 'enemy_unit',
      rangeMeters,
      aoeRadiusMeters,
      canHitStructures: spellDef.canHitStructures,
      shape: 'circle',
    };
  }
  return null;
}

/**
 * Resolves range, AoE radius, and targeting mode for a targeted item active.
 * Returns `null` for passive or self-cast items.
 */
export function resolveItemCastSpec(itemId: string): PendingCastSpec | null {
  const spec = resolveEffectiveMechanics(itemId, ITEM_MECHANICS_BY_ID);
  const active = spec?.active;
  if (!active || active.targetMode === 'self') return null;

  const targetMode: CastTargetMode =
    active.targetMode === 'ground_point' ? 'ground' : active.targetMode;

  return {
    targetMode,
    rangeMeters: active.rangeMobaUnits ? mobaToMeters(active.rangeMobaUnits) : 0,
    aoeRadiusMeters: active.radiusMobaUnits ? mobaToMeters(active.radiusMobaUnits) : undefined,
  };
}

/**
 * Returns true if the local champion owns a Chilling or Challenging Smite jungle item.
 */
export function hasSmiteChampionUpgrade(inventory: readonly EntityInventorySlotSnapshot[]): boolean {
  return inventory.some((slot) => {
    const spec = resolveEffectiveMechanics(slot.itemId, ITEM_MECHANICS_BY_ID);
    const passives = spec?.passiveBehaviors;
    return Boolean(passives?.includes('chilling_smite') || passives?.includes('challenging_smite'));
  });
}

/**
 * Checks whether a hovered/clicked entity is a valid target for the active cast target mode.
 */
export function isValidUnitTargetForMode(
  candidate: TargetCandidateInfo,
  targetMode: CastTargetMode,
  localTeam: 'blue' | 'red',
  options?: { canHitStructures?: boolean; canSmiteChampions?: boolean }
): boolean {
  if (candidate.isDead || candidate.untargetable || candidate.isActive === false) return false;
  if (
    candidate.entityType === 'altar' ||
    candidate.entityType === 'relic' ||
    candidate.entityType === 'projectile' ||
    candidate.entityType === 'trap' ||
    candidate.entityType === 'pickup'
  ) {
    return false;
  }

  switch (targetMode) {
    case 'ground':
      return false;
    case 'enemy_unit':
      return (
        candidate.team !== localTeam &&
        (candidate.entityType !== 'objective' || Boolean(options?.canHitStructures))
      );
    case 'enemy_champion':
      return candidate.entityType === 'champion' && candidate.team !== localTeam;
    case 'ally_champion':
    case 'ally_or_self':
      return candidate.entityType === 'champion' && candidate.team === localTeam;
    case 'smite_target':
      if (candidate.entityType === 'objective') return false;
      if (candidate.entityType === 'monster') return true;
      if (candidate.entityType === 'minion') return candidate.team !== localTeam;
      if (candidate.entityType === 'champion') {
        return Boolean(options?.canSmiteChampions) && candidate.team !== localTeam;
      }
      return false;
  }
}
