import {
  EntityStatusEffects,
  MinionType,
  PRIMAL_HARVEST_MINION_BONUSES,
} from '@zoonexus/shared';
import { ItemCatalogEntry } from '../items/types';

export type StatusBadgeCategory = 'buff' | 'debuff' | 'objective' | 'state';

export interface StatusBadgeDefinition {
  id: string;
  label: string;
  icon: string;
  description: string;
  cssClass: string;
  category: StatusBadgeCategory;
  auraKey?: string;
  stackPrefix?: string;
  priority: number;
}

export interface ResolvedStatusBadge {
  key: string;
  id: string;
  icon: string;
  label: string;
  title: string;
  className: string;
  auraKey?: string;
}

function makeMinionPrimalHarvestBadge(minionType: MinionType): StatusBadgeDefinition {
  const bonus = PRIMAL_HARVEST_MINION_BONUSES[minionType];
  return {
    id: `primal_harvest_minion_${minionType}`,
    label: 'PRIMAL HARVEST',
    icon: '🌿',
    description:
      `Primal Harvest (Bramblehorn Buff): Granted +${bonus.attackDamage} Attack Damage, ` +
      `+${bonus.armor} Armor, +${bonus.magicResist} Magic Resist, and +${bonus.attackRange} Attack Range.`,
    cssClass: 'status-primal-harvest',
    category: 'objective',
    priority: 15,
  };
}

/**
 * Single source of truth for HUD & Unit Inspector status/passive badges.
 * Adding a new passive/buff badge here automatically renders it in GameView,
 * UnitInspectPanel, and (when `auraKey` is set) SpellVfxRenderer.
 */
export const PASSIVE_STATUS_REGISTRY: Readonly<Record<string, StatusBadgeDefinition>> = {
  west_altar: {
    id: 'west_altar',
    label: 'WEST ALTAR',
    icon: '🏛️',
    description:
      'West Altar Passive: Grants +3 bonus gold on every minion, monster, and champion kill (while holding an altar). Hold both West & East Altars for +10% Attack Damage and +10% Ability Power.',
    cssClass: 'status-altar',
    category: 'objective',
    priority: 10,
  },
  east_altar: {
    id: 'east_altar',
    label: 'EAST ALTAR',
    icon: '🏛️',
    description:
      'East Altar Passive: Grants +3 bonus gold on every minion, monster, and champion kill (while holding an altar). Hold both West & East Altars for +10% Attack Damage and +10% Ability Power.',
    cssClass: 'status-altar',
    category: 'objective',
    priority: 11,
  },
  altar_ascendancy: {
    id: 'altar_ascendancy',
    label: 'DUAL ALTAR (+10% AD/AP)',
    icon: '⚔️',
    description:
      'Dual Altar Passive (West + East Altars): Grants +10% Attack Damage and +10% Ability Power to your entire team.',
    cssClass: 'status-altar',
    category: 'objective',
    priority: 12,
  },
  primal_harvest: {
    id: 'primal_harvest',
    label: 'PRIMAL HARVEST',
    icon: '🌿',
    description:
      'Bramblehorn Passive (Crest of Crushing Wrath): Grants +30% Attack Speed, +10% Cooldown Reduction, +50% Base Health & Mana Regen, and empowers allied lane minions.',
    cssClass: 'status-primal-harvest',
    category: 'objective',
    auraKey: 'primal_harvest',
    priority: 15,
  },
  primal_harvest_minion_melee: makeMinionPrimalHarvestBadge('melee'),
  primal_harvest_minion_ranged: makeMinionPrimalHarvestBadge('ranged'),
  primal_harvest_minion_siege: makeMinionPrimalHarvestBadge('siege'),
  bramblehorn_shred: {
    id: 'bramblehorn_shred',
    label: 'CARAPACE',
    icon: '🦀',
    description: 'Bramblehorn Carapace Shred: Armor and Magic Resist reduced by {stacks}.',
    cssClass: 'status-burning',
    category: 'debuff',
    stackPrefix: '-',
    priority: 18,
  },
  stasis: {
    id: 'stasis',
    label: 'STASIS',
    icon: '⏳',
    description: 'Stasis: Invulnerable and untargetable, unable to move, attack, or cast.',
    cssClass: 'status-stasis',
    category: 'state',
    priority: 20,
  },
  spell_shield: {
    id: 'spell_shield',
    label: 'SPELL SHIELD',
    icon: '🛡️',
    description: 'Spell Shield: Blocks the next incoming hostile ability.',
    cssClass: 'status-spell-shield',
    category: 'buff',
    priority: 22,
  },
  spellblade: {
    id: 'spellblade',
    label: 'SPELLBLADE',
    icon: '⚔️',
    description: 'Spellblade Ready: Next basic attack deals bonus on-hit damage.',
    cssClass: 'status-spellblade',
    category: 'buff',
    auraKey: 'spellblade',
    priority: 26,
  },
  awakened_dragon: {
    id: 'awakened_dragon',
    label: 'AWAKENED',
    icon: '🐉',
    description: 'Awakened Dragon: +50% Attack Speed and basic attacks refund basic ability cooldowns.',
    cssClass: 'status-shojin',
    category: 'buff',
    auraKey: 'shojin',
    priority: 28,
  },
  immolate: {
    id: 'immolate',
    label: 'IMMOLATE',
    icon: '🔥',
    description: 'Immolate Aura: Deals continuous magic damage per second to nearby enemies.',
    cssClass: 'status-immolate',
    category: 'buff',
    auraKey: 'immolate',
    priority: 30,
  },
  burning: {
    id: 'burning',
    label: 'BURNING',
    icon: '🩸',
    description: 'Burning: Taking magic or bleed damage over time.',
    cssClass: 'status-burning',
    category: 'debuff',
    auraKey: 'burn_bleed',
    priority: 32,
  },
  charmed: {
    id: 'charmed',
    label: 'CHARMED',
    icon: '💜',
    description: 'Charmed: Pacified and forced to walk harmlessly toward the caster.',
    cssClass: 'status-charmed',
    category: 'debuff',
    priority: 34,
  },
  slowed: {
    id: 'slowed',
    label: 'SLOWED',
    icon: '❄️',
    description: 'Slowed: Movement speed reduced.',
    cssClass: 'status-slowed',
    category: 'debuff',
    auraKey: 'slow_frost',
    priority: 36,
  },
  ignited: {
    id: 'ignited',
    label: 'IGNITED',
    icon: '🔥',
    description: 'Ignited: Taking true damage over time and afflicted with Grievous Wounds.',
    cssClass: 'status-ignited',
    category: 'debuff',
    priority: 38,
  },
  exhausted: {
    id: 'exhausted',
    label: 'EXHAUSTED',
    icon: '⛓️',
    description: 'Exhausted: Movement speed, attack speed (-30%), and damage dealt (-50%) reduced.',
    cssClass: 'status-exhausted',
    category: 'debuff',
    priority: 40,
  },
  ghosted: {
    id: 'ghosted',
    label: 'GHOSTED',
    icon: '👻',
    description: 'Ghosted: Ignores unit collision and gains bonus movement speed.',
    cssClass: 'status-ghosted',
    category: 'buff',
    priority: 42,
  },
  hidden_bush: {
    id: 'hidden_bush',
    label: 'HIDDEN',
    icon: '🌿',
    description: 'Hidden in Brush: Concealed from enemies without brush vision.',
    cssClass: 'status-hidden-bush',
    category: 'state',
    priority: 44,
  },
  revealed_bush: {
    id: 'revealed_bush',
    label: 'REVEALED',
    icon: '👁️',
    description: 'Revealed in Brush: Currently visible to the enemy team.',
    cssClass: 'status-revealed-bush',
    category: 'state',
    priority: 44,
  },
  grievous_wounds: {
    id: 'grievous_wounds',
    label: 'GRIEVOUS WOUNDS',
    icon: '🩸',
    description: 'Grievous Wounds: Incoming healing and regeneration reduced.',
    cssClass: 'status-grievous',
    category: 'debuff',
    priority: 46,
  },
  tenacity: {
    id: 'tenacity',
    label: 'TENACITY',
    icon: '🛡️',
    description: 'Tenacity: Reduces the duration of incoming crowd control effects.',
    cssClass: 'status-tenacity',
    category: 'buff',
    priority: 48,
  },
  curseclaw: {
    id: 'curseclaw',
    label: 'CURSECLAW',
    icon: '✨',
    description: 'Curseclaw Active: Bonus attack range and % max HP magic damage on hit.',
    cssClass: 'status-curseclaw',
    category: 'buff',
    priority: 50,
  },
  rooted: {
    id: 'rooted',
    label: 'ROOTED',
    icon: '🌿',
    description: 'Rooted: Unable to move or use movement abilities.',
    cssClass: 'status-rooted',
    category: 'debuff',
    auraKey: 'rooted',
    priority: 33,
  },
  stunned: {
    id: 'stunned',
    label: 'STUNNED',
    icon: '💫',
    description: 'Stunned: Unable to move, attack, or cast abilities.',
    cssClass: 'status-rooted',
    category: 'debuff',
    priority: 33,
  },
  smothering_ash: {
    id: 'smothering_ash',
    label: 'SMOTHERING ASH',
    icon: '🌫️',
    description: 'Smothering Ash: Outgoing damage reduced while burning from Ignatius.',
    cssClass: 'status-ash',
    category: 'debuff',
    auraKey: 'smothering_ash',
    priority: 51,
  },
  flame_spout_burn: {
    id: 'flame_spout_burn',
    label: 'FLAME SPOUT',
    icon: '🔥',
    description: 'Flame Spout: Taking stacking magic damage over time.',
    cssClass: 'status-burning',
    category: 'debuff',
    auraKey: 'burn_bleed',
    priority: 32,
  },
  lava_veil_shield: {
    id: 'lava_veil_shield',
    label: 'LAVA VEIL',
    icon: '🛡️',
    description: 'Lava Veil: Protected by a molten shield.',
    cssClass: 'status-spell-shield',
    category: 'buff',
    auraKey: 'lava_veil_shield',
    priority: 52,
  },
  infernal_quagmire_buff: {
    id: 'infernal_quagmire_buff',
    label: 'QUAGMIRE WARD',
    icon: '🌋',
    description: 'Infernal Quagmire: Gaining bonus Armor and Magic Resist inside the zone.',
    cssClass: 'status-quagmire',
    category: 'buff',
    auraKey: 'infernal_quagmire_buff',
    priority: 53,
  },
  infernal_quagmire_debuff: {
    id: 'infernal_quagmire_debuff',
    label: 'QUAGMIRE',
    icon: '🌋',
    description: 'Infernal Quagmire: Movement speed and attack speed reduced.',
    cssClass: 'status-quagmire-debuff',
    category: 'debuff',
    auraKey: 'infernal_quagmire_debuff',
    priority: 54,
  },
  fresh_harvest: {
    id: 'fresh_harvest',
    label: 'FRESH HARVEST',
    icon: '🥕',
    description: 'Fresh Harvest: Empowered attack speed on next basic attacks.',
    cssClass: 'status-harvest',
    category: 'buff',
    auraKey: 'fresh_harvest',
    priority: 55,
  },
  carrot_feast: {
    id: 'carrot_feast',
    label: 'CARROT FEAST',
    icon: '🐇',
    description: 'Carrot Feast: Hopping with decaying bonus movement speed.',
    cssClass: 'status-feast',
    category: 'buff',
    auraKey: 'carrot_feast',
    priority: 56,
  },
  burrow_trap_revealed: {
    id: 'burrow_trap_revealed',
    label: 'SNARED',
    icon: '👁️',
    description: 'Burrow Trap: Revealed and taking physical damage over time.',
    cssClass: 'status-revealed-bush',
    category: 'debuff',
    priority: 57,
  },
};

export function getPassiveStatusDefinition(id: string): StatusBadgeDefinition | undefined {
  return PASSIVE_STATUS_REGISTRY[id];
}

function makeBadgeFromDef(
  def: StatusBadgeDefinition,
  options?: { suffix?: string; extraDescription?: string }
): ResolvedStatusBadge {
  const label = options?.suffix ? `${def.icon} ${def.label} ${options.suffix}` : `${def.icon} ${def.label}`;
  return {
    key: def.id,
    id: def.id,
    icon: def.icon,
    label,
    title: options?.extraDescription ?? def.description,
    className: def.cssClass,
    auraKey: def.auraKey,
  };
}

/**
 * Resolves all visible status/passive badges for a unit from its snapshot statusEffects
 * and active elixir, ordered consistently for both the player HUD and Unit Inspect panel.
 */
export function resolveEntityStatusBadges(
  statusEffects: EntityStatusEffects | null | undefined,
  activeElixir?: { itemId: string; remainingSec: number } | null,
  itemCatalogById?: Readonly<Record<string, ItemCatalogEntry>>
): ResolvedStatusBadge[] {
  const result: Array<{ badge: ResolvedStatusBadge; priority: number }> = [];
  const seenIds = new Set<string>();

  const pushBadge = (
    id: string,
    options?: { suffix?: string; stacks?: number }
  ): void => {
    const def = PASSIVE_STATUS_REGISTRY[id];
    if (!def || seenIds.has(id)) return;
    seenIds.add(id);
    const description =
      options?.stacks !== undefined
        ? def.description.replace('{stacks}', String(options.stacks))
        : def.description;
    result.push({
      badge: makeBadgeFromDef(def, { suffix: options?.suffix, extraDescription: description }),
      priority: def.priority,
    });
  };

  if (statusEffects?.activePotion) {
    const potName = itemCatalogById?.[statusEffects.activePotion.itemId]?.name ?? 'Potion';
    seenIds.add('active_potion');
    result.push({
      priority: 24,
      badge: {
        key: 'active_potion',
        id: 'active_potion',
        icon: '🧪',
        label: `🧪 ${potName} (${Math.ceil(statusEffects.activePotion.remainingSec)}s)`,
        title: `${potName}: Active restorative potion.`,
        className: 'status-potion',
      },
    });
  }

  if (activeElixir) {
    const elixirEntry = itemCatalogById?.[activeElixir.itemId];
    if (elixirEntry) {
      seenIds.add('active_elixir');
      result.push({
        priority: 25,
        badge: {
          key: 'active_elixir',
          id: 'active_elixir',
          icon: '🧪',
          label: `🧪 ${elixirEntry.name} (${Math.ceil(activeElixir.remainingSec)}s)`,
          title: elixirEntry.description ?? elixirEntry.name,
          className: 'status-elixir',
        },
      });
    }
  }

  if (statusEffects) {
    if (statusEffects.isInBush && !statusEffects.isRevealedInBush) pushBadge('hidden_bush');
    if (statusEffects.isInBush && statusEffects.isRevealedInBush) pushBadge('revealed_bush');

    for (const snap of statusEffects.activeBadges ?? []) {
      const def = PASSIVE_STATUS_REGISTRY[snap.id];
      if (!def) continue;
      const suffixParts: string[] = [];
      if (snap.stacks !== undefined && snap.stacks > 0) {
        suffixParts.push(`${def.stackPrefix ?? 'x'}${snap.stacks}`);
      }
      if (snap.valueText) suffixParts.push(snap.valueText);
      if (snap.remainingSec !== undefined && snap.remainingSec > 0) {
        suffixParts.push(
          snap.remainingSec >= 10
            ? `(${Math.ceil(snap.remainingSec)}s)`
            : `(${snap.remainingSec.toFixed(1)}s)`
        );
      }
      pushBadge(snap.id, {
        suffix: suffixParts.length > 0 ? suffixParts.join(' ') : undefined,
        stacks: snap.stacks,
      });
    }
  }

  result.sort((a, b) => a.priority - b.priority);
  return result.map((entry) => entry.badge);
}
