import { GameEntity, SpellSlot } from '@zoonexus/shared';
import { BaseSpellDefinition } from './types';
import { SUMMONER_SPELL_REGISTRY, SummonerSpellDefinition } from './summoner_spells';
import { resolveChampion } from '../champions/registry';

export type AnySpellOrSummonerDefinition = BaseSpellDefinition | SummonerSpellDefinition;

/**
 * Returns true if a spell can be cast instantly without interrupting player movement/pathing.
 * Prioritizes the explicit `interruptsMovement` flag if defined on the spell.
 * Defaults to true for `self` and `passive` castTypes, and false for `target_unit`, `ground_target`, and `direction`.
 */
export function isInstantSelfCastSpell(spellDef: AnySpellOrSummonerDefinition): boolean {
  if (spellDef.interruptsMovement !== undefined) {
    return !spellDef.interruptsMovement;
  }
  return spellDef.castType === 'self' || spellDef.castType === 'passive';
}

/**
 * Returns true if a spell interrupts champion pathing and movement to execute.
 */
export function doesSpellInterruptMovement(spellDef: AnySpellOrSummonerDefinition): boolean {
  return !isInstantSelfCastSpell(spellDef);
}

/**
 * Resolves the active spell or summoner spell definition for an entity and slot.
 */
export function getSpellDefinitionForSlot(
  entity: GameEntity,
  slot: SpellSlot
): AnySpellOrSummonerDefinition | undefined {
  if (slot === 'D' || slot === 'F') {
    const summonerId = entity.championSpells?.summonerSpells?.[slot];
    return summonerId ? SUMMONER_SPELL_REGISTRY[summonerId] : undefined;
  }
  const champDef = resolveChampion(entity.champion?.championId);
  return champDef.spells[slot as 'P' | 'Q' | 'W' | 'E' | 'R'];
}

/**
 * Checks whether casting the spell in `slot` for `entity` should preserve or interrupt movement.
 */
export function isSlotInstantSelfCast(entity: GameEntity, slot: SpellSlot): boolean {
  const def = getSpellDefinitionForSlot(entity, slot);
  if (!def) return false;
  return isInstantSelfCastSpell(def);
}
