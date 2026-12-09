import { ChampionRole } from '../champions/types';

export type RecommendedItemGroupId = 'starting' | 'early' | 'core' | 'alternatives';

export interface RecommendedItemGroup {
  id: RecommendedItemGroupId;
  title: string;
  subtitle: string;
  itemIds: readonly string[];
}

export interface ClassJungleConfig {
  starterId: string;
  enchantIds: readonly string[];
}

export interface ClassRecommendedBuild {
  role: ChampionRole;
  summary: string;
  jungleConfig: ClassJungleConfig;
  groups: readonly RecommendedItemGroup[];
}

export const ALL_CHAMPION_ROLES: readonly ChampionRole[] = [
  'Mage',
  'Assassin',
  'Fighter',
  'Marksman',
  'Tank',
  'Support',
];

const SMITE_UPGRADE_BLADE_IDS: readonly string[] = ['3706', '3715'];

function dedupeIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

export const RECOMMENDED_BUILDS_BY_ROLE: Readonly<Record<ChampionRole, ClassRecommendedBuild>> = {
  Mage: {
    role: 'Mage',
    summary: 'Burst & spell-weaving Ability Power, Mana, and Magic Penetration.',
    jungleConfig: { starterId: '1039', enchantIds: ['1402', '1414'] },
    groups: [
      {
        id: 'starting',
        title: 'Starting & Consumables',
        subtitle: 'Lane ring, potions & late-game sorcery tonic',
        itemIds: ['1056', '2003', '2031', '2139'],
      },
      {
        id: 'early',
        title: 'Early Items',
        subtitle: 'Boots, Mana sustain & early AP spikes',
        itemIds: ['1001', '3802', '3191', '3916', '2420'],
      },
      {
        id: 'core',
        title: 'Core Items',
        subtitle: 'Recommended boots & primary AP damage path',
        itemIds: ['3020', '3285', '3090', '3165', '3135', '3151'],
      },
      {
        id: 'alternatives',
        title: 'Defensive & Situational',
        subtitle: 'Spell shields, armor/MR hybrids & scaling tools',
        itemIds: ['3102', '3170', '3116', '3003', '3027'],
      },
    ],
  },

  Assassin: {
    role: 'Assassin',
    summary: 'High Lethality burst, flanking mobility, and backline pick potential.',
    jungleConfig: { starterId: '1041', enchantIds: ['1400', '1412'] },
    groups: [
      {
        id: 'starting',
        title: 'Starting & Consumables',
        subtitle: 'Skirmish sustain & late-game bloodlust tonic',
        itemIds: ['1055', '2003', '2033', '2140'],
      },
      {
        id: 'early',
        title: 'Early Items',
        subtitle: 'Lethality components, CDR & anti-heal',
        itemIds: ['1001', '3134', '3133', '3123', '3155'],
      },
      {
        id: 'core',
        title: 'Core Items',
        subtitle: 'Boots, Lethality core & armor penetration',
        itemIds: ['3158', '3147', '3142', '3814', '3071', '3036'],
      },
      {
        id: 'alternatives',
        title: 'Defensive & Situational',
        subtitle: 'Magic shields, bleed mitigation, QSS & tenacity',
        itemIds: ['3156', '3812', '3139', '3033', '3111'],
      },
    ],
  },

  Fighter: {
    role: 'Fighter',
    summary: 'Sustained dueling power combining Attack Damage, Health, and Cooldown Reduction.',
    jungleConfig: { starterId: '1041', enchantIds: ['1400', '1412'] },
    groups: [
      {
        id: 'starting',
        title: 'Starting & Consumables',
        subtitle: 'Trade-heavy lane starters, potions & wrath tonic',
        itemIds: ['1055', '1054', '2003', '2033', '2140'],
      },
      {
        id: 'early',
        title: 'Early Items',
        subtitle: 'Spellblade, Phage & waveclear components',
        itemIds: ['1001', '3044', '3057', '3077', '3052'],
      },
      {
        id: 'core',
        title: 'Core Items',
        subtitle: 'Plated boots & flagship bruiser items',
        itemIds: ['3047', '3078', '3053', '3748', '3812', '3161'],
      },
      {
        id: 'alternatives',
        title: 'Defensive & Situational',
        subtitle: 'Armor/MR counters, chase speed & tenacity',
        itemIds: ['3065', '3143', '3742', '3156', '3111'],
      },
    ],
  },

  Marksman: {
    role: 'Marksman',
    summary: 'Critical Strike, Attack Speed, and sustained basic-attack DPS.',
    jungleConfig: { starterId: '1041', enchantIds: ['1416', '1419'] },
    groups: [
      {
        id: 'starting',
        title: 'Starting & Consumables',
        subtitle: 'Farm starters, potions & life-steal elixir',
        itemIds: ['1055', '1083', '2003', '2140'],
      },
      {
        id: 'early',
        title: 'Early Items',
        subtitle: 'High-AD spikes, Zeal & lifesteal/anti-heal tools',
        itemIds: ['1001', '1038', '3086', '2015', '3144', '3123'],
      },
      {
        id: 'core',
        title: 'Core Items',
        subtitle: 'Attack speed boots, crit multipliers & tank-shred',
        itemIds: ['3006', '3031', '3094', '3087', '3508', '3036'],
      },
      {
        id: 'alternatives',
        title: 'Defensive & Situational',
        subtitle: 'Lifeline shield, overheal, CC cleanse & on-hit MR',
        itemIds: ['3046', '3072', '3139', '3153', '3091'],
      },
    ],
  },

  Tank: {
    role: 'Tank',
    summary: 'Frontline durability, crowd control, and teamfight disruption.',
    jungleConfig: { starterId: '1039', enchantIds: ['1401', '1413'] },
    groups: [
      {
        id: 'starting',
        title: 'Starting & Consumables',
        subtitle: 'Doran sustain, flasks & Iron size elixir',
        itemIds: ['1054', '2003', '2031', '2138'],
      },
      {
        id: 'early',
        title: 'Early Items',
        subtitle: 'Immolate aura, Bramble anti-heal & resist components',
        itemIds: ['1001', '3751', '3076', '3082', '3211', '3067'],
      },
      {
        id: 'core',
        title: 'Core Items',
        subtitle: 'Defensive boots & primary armor/health/MR wall',
        itemIds: ['3047', '3068', '3075', '3065', '3143', '3083'],
      },
      {
        id: 'alternatives',
        title: 'Offensive & Utility',
        subtitle: 'Spellblade slow, cleave damage, engage speed & aura shred',
        itemIds: ['3025', '3748', '3022', '3800', '3001'],
      },
    ],
  },

  Support: {
    role: 'Support',
    summary: 'Gold income, allied healing/shielding, and vision/pick utility.',
    jungleConfig: { starterId: '1039', enchantIds: ['1402', '1401'] },
    groups: [
      {
        id: 'starting',
        title: 'Starting & Consumables',
        subtitle: 'Gold income starters, potions & level-9 elixir',
        itemIds: ['3310', '3307', '3304', '2003', '2139'],
      },
      {
        id: 'early',
        title: 'Early Items',
        subtitle: 'Quest upgrades, Forbidden Idol & Chalice',
        itemIds: ['1001', '3311', '3308', '3114', '3028'],
      },
      {
        id: 'core',
        title: 'Core Items',
        subtitle: 'Utility boots, team heals, shields & locket aura',
        itemIds: ['3158', '3117', '3107', '3504', '3174', '3190'],
      },
      {
        id: 'alternatives',
        title: 'Offensive & Utility',
        subtitle: 'Pick-making ghosts, slow utility & AP harass options',
        itemIds: ['3312', '3905', '3151', '3165', '3116'],
      },
    ],
  },
};

/**
 * Resolves the 4 build-progression groups for a champion class, automatically injecting
 * jungle Smite items across Starting, Early, and Core groups when Smite is equipped.
 */
export function getRecommendedGroupsForRole(
  role: ChampionRole,
  options?: { hasSmite?: boolean }
): RecommendedItemGroup[] {
  const build = RECOMMENDED_BUILDS_BY_ROLE[role];
  const hasSmite = options?.hasSmite ?? false;

  return build.groups.map((group) => {
    if (!hasSmite) {
      return { ...group, itemIds: [...group.itemIds] };
    }

    if (group.id === 'starting') {
      return {
        ...group,
        subtitle: `Smite jungle starter & ${group.subtitle.charAt(0).toLowerCase()}${group.subtitle.slice(1)}`,
        itemIds: dedupeIds([build.jungleConfig.starterId, ...group.itemIds]),
      };
    }

    if (group.id === 'early') {
      return {
        ...group,
        itemIds: dedupeIds([...SMITE_UPGRADE_BLADE_IDS, ...group.itemIds]),
      };
    }

    if (group.id === 'core') {
      return {
        ...group,
        itemIds: dedupeIds([...build.jungleConfig.enchantIds, ...group.itemIds]),
      };
    }

    return { ...group, itemIds: [...group.itemIds] };
  });
}
