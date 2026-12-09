import { AttackType } from '@zoonexus/shared';
import { AnySpellDefinition } from '../spells/types';

export interface ChampionStats {
  maxHealth: number;
  healthRegenPer5s?: number;
  maxMana: number;
  manaRegenPer5s?: number;
  attackDamage: number;
  abilityPower: number;
  armor: number;
  magicResist: number;
  moveSpeed: number;
  attackRange: number;
  attackType?: AttackType;
  projectileSpeed?: number;
  windupDuration?: number;
  attackSpeed?: number;
  pathingRadius?: number;
}

export interface ChampionStatGrowth {
  maxHealth?: number;
  healthRegenPer5s?: number;
  maxMana?: number;
  manaRegenPer5s?: number;
  attackDamage?: number;
  armor?: number;
  magicResist?: number;
  attackSpeed?: number;
}

export type ChampionRole = 'Mage' | 'Assassin' | 'Tank' | 'Fighter' | 'Marksman' | 'Support';

export interface ChampionDefinition {
  id: string;
  name: string;
  title: string;
  role: ChampionRole;
  baseStats: ChampionStats;
  statGrowth?: ChampionStatGrowth;
  spells: {
    P: AnySpellDefinition;
    Q: AnySpellDefinition;
    W: AnySpellDefinition;
    E: AnySpellDefinition;
    R: AnySpellDefinition;
  };
}
