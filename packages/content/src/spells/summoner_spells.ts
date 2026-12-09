import { SummonerSpellId } from '@zoonexus/shared';

export interface SummonerSpellDefinition {
  id: SummonerSpellId;
  name: string;
  description: string;
  cooldownSeconds: number;
  castType: 'self' | 'target_unit' | 'ground_target';
  rangeMobaUnits?: number;
  targetFilter?: 'enemy_champion' | 'neutral_monster_or_minion' | 'allied_or_self';
  icon: string;
  interruptsMovement?: boolean;
}

export const SUMMONER_SPELL_REGISTRY: Record<SummonerSpellId, SummonerSpellDefinition> = {
  flash: {
    id: 'flash',
    name: 'Flash',
    description: 'Teleports your champion up to 400 units toward your cursor.',
    cooldownSeconds: 300,
    castType: 'ground_target',
    rangeMobaUnits: 400,
    icon: '/hud/summoner_spells/flash.png',
  },
  ignite: {
    id: 'ignite',
    name: 'Ignite',
    description:
      'Ignites target enemy champion, dealing true damage over 5 seconds, revealing them and applying Grievous Wounds.',
    cooldownSeconds: 210,
    castType: 'target_unit',
    rangeMobaUnits: 600,
    targetFilter: 'enemy_champion',
    icon: '/hud/summoner_spells/ignite.png',
  },
  smite: {
    id: 'smite',
    name: 'Smite',
    description:
      'Deals instant true damage to target enemy minion, neutral jungle monster, or pet. Not castable on champions.',
    cooldownSeconds: 40,
    castType: 'target_unit',
    rangeMobaUnits: 750,
    targetFilter: 'neutral_monster_or_minion',
    icon: '/hud/summoner_spells/smite.png',
  },
  heal: {
    id: 'heal',
    name: 'Heal',
    description:
      'Restores flat health to you and nearest allied champion within 850 range, granting +30% movement speed for 1 second.',
    cooldownSeconds: 240,
    castType: 'self',
    rangeMobaUnits: 850,
    icon: '/hud/summoner_spells/heal.png',
  },
  barrier: {
    id: 'barrier',
    name: 'Barrier',
    description: 'Shields your champion for 2 seconds against all incoming damage.',
    cooldownSeconds: 210,
    castType: 'self',
    icon: '/hud/summoner_spells/barrier.png',
  },
  exhaust: {
    id: 'exhaust',
    name: 'Exhaust',
    description:
      'Exhausts target enemy champion, slowing by 30%, reducing attack speed by 30%, and reducing damage dealt by 50% for 2.5 seconds.',
    cooldownSeconds: 210,
    castType: 'target_unit',
    rangeMobaUnits: 650,
    targetFilter: 'enemy_champion',
    icon: '/hud/summoner_spells/exhaust.png',
  },
  ghost: {
    id: 'ghost',
    name: 'Ghost',
    description:
      'Grants +27% movement speed and unit ghosting (can move freely through units) for 10 seconds.',
    cooldownSeconds: 210,
    castType: 'self',
    icon: '/hud/summoner_spells/ghost.png',
  },
  cleanse: {
    id: 'cleanse',
    name: 'Cleanse',
    description:
      'Removes all crowd control disables and summoner debuffs, granting +65% Tenacity for 3 seconds.',
    cooldownSeconds: 210,
    castType: 'self',
    icon: '/hud/summoner_spells/cleanse.png',
  },
};
