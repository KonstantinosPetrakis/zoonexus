import { EntitySnapshot, HARVEST_VALLEY_OBJECTIVES } from '@zoonexus/shared';

export const MONSTER_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  big_golem: 'Scarecrow Bandit Captain',
  small_golem: 'Scarecrow Bandit',
  giant_wolf: 'Burrow Boar',
  lesser_wolf: 'Burrow Badger',
  big_wraith: 'Elder Briar-Crow',
  lesser_wraith: 'Orchard Briar-Crow',
  vilemaw: 'Bramblehorn',
};

export function formatUnitTitle(unit: EntitySnapshot): string {
  if (unit.entityType === 'objective' && unit.objectiveId) {
    return HARVEST_VALLEY_OBJECTIVES[unit.objectiveId]?.name ?? unit.objectiveId;
  }
  if (unit.entityType === 'monster' && unit.monsterType) {
    return (
      MONSTER_DISPLAY_NAMES[unit.monsterType] ??
      unit.monsterType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
    );
  }
  if (unit.entityType === 'minion' && unit.minionType) {
    const prefix = unit.isEmpowered ? 'Primal ' : '';
    return `${prefix}${unit.minionType.charAt(0).toUpperCase()}${unit.minionType.slice(1)} Minion`;
  }
  if (unit.championId) {
    return `${unit.championId.charAt(0).toUpperCase()}${unit.championId.slice(1)}`;
  }
  return `Entity #${unit.id}`;
}
