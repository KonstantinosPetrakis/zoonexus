import { ChampionDefinition, ChampionRole, listChampions } from '@zoonexus/content';
import { assetUrl } from './assets';

export type SpellSlotKey = 'P' | 'Q' | 'W' | 'E' | 'R';

export interface HeroSpellInfo {
  slot: SpellSlotKey;
  slotLabel: string;
  name: string;
  icon: string;
  description: string;
  detailedDescription: string;
  cooldownLabel: string;
}

export interface HeroWebsiteProfile {
  lore: string;
  accentColor: string;
  glowColor: string;
  portrait?: string;
  icon?: string;
  abstractBg?: string;
}

export interface WebsiteHero {
  id: string;
  name: string;
  title: string;
  role: ChampionRole;
  lore: string;
  accentColor: string;
  glowColor: string;
  portraitSrc: string;
  iconSrc: string;
  abstractBgSrc: string;
  spells: HeroSpellInfo[];
}

export const HERO_WEBSITE_PROFILES: Record<string, HeroWebsiteProfile> = {
  kikicha: {
    lore:
      'Kikicha was already a creature of the night, rarely leaving her dimly lit bedroom except to refill her coffee or pet her black cat, Bast. When the Splicefall hit, the arcane radiation bonded her soul with Bast and supercharged the amethyst pendant around her neck. Now, she prowls the battlefield with feline grace and a wicked sense of humor, slinging shadow magic and hexes from afar—though she still refuses to wake up before noon.',
    accentColor: '#c084fc',
    glowColor: 'rgba(168, 85, 247, 0.42)',
  },
  lily: {
    lore:
      'Before the meteor, Lily’s biggest worry was keeping pests out of her family’s carrot patch. Caught mid-shift while feeding her beloved rabbits, she emerged from the blast with hyper-acute hearing, boundless agility, and a quiver full of razor-sharp, magic-infused carrots. Cheerful, relentless, and impossible to pin down, she hops across the arena turning farm-fresh produce into lethal long-range artillery.',
    accentColor: '#4ade80',
    glowColor: 'rgba(74, 222, 128, 0.38)',
  },
  ignatius: {
    lore:
      'As a night-shift security guard at a wildlife sanctuary, Ignatius had a simple motto: nothing gets past the gate, and nobody rushes the process. Fused with a resident giant sloth during the impact, he traded his uniform for scrap-metal armor and massive gauntlets tipped with heavy claws. He may take his sweet time getting to the fight, but once Ignatius plants his boots, his thick hide and laid-back endurance make him an absolute brick wall.',
    accentColor: '#fb923c',
    glowColor: 'rgba(249, 115, 22, 0.4)',
  },
};

const SPELL_SLOTS: readonly SpellSlotKey[] = ['P', 'Q', 'W', 'E', 'R'];

function formatCooldownLabel(cooldown: number | number[]): string {
  if (!Array.isArray(cooldown)) {
    return cooldown > 0 ? `${cooldown}s CD` : 'Passive';
  }
  const allSame = cooldown.every((v) => v === cooldown[0]);
  return allSame ? `${cooldown[0]}s CD` : `${cooldown.join(' / ')}s CD`;
}

function mapChampionToWebsiteHero(def: ChampionDefinition, baseUrl?: string): WebsiteHero {
  const profile = HERO_WEBSITE_PROFILES[def.id];
  const spells: HeroSpellInfo[] = SPELL_SLOTS.map((slot) => {
    const sp = def.spells[slot];
    const fallbackIcon = `spell_icons/${def.id}/${slot.toLowerCase()}.png`;
    return {
      slot,
      slotLabel: slot === 'P' ? 'Passive' : slot,
      name: sp.name,
      icon: assetUrl(sp.icon ?? fallbackIcon, baseUrl),
      description: sp.description,
      detailedDescription: sp.detailedDescription ?? sp.description,
      cooldownLabel: formatCooldownLabel(sp.cooldownSeconds),
    };
  });

  return {
    id: def.id,
    name: def.name,
    title: def.title,
    role: def.role,
    lore: profile?.lore ?? `${def.name}, ${def.title}, fights for the meteor shards of Harvest Valley.`,
    accentColor: profile?.accentColor ?? '#eab308',
    glowColor: profile?.glowColor ?? 'rgba(234, 179, 8, 0.36)',
    portraitSrc: assetUrl(profile?.portrait ?? `champion_portraits/${def.id}.png`, baseUrl),
    iconSrc: assetUrl(profile?.icon ?? `champion_icons/${def.id}.png`, baseUrl),
    abstractBgSrc: assetUrl(profile?.abstractBg ?? `champion_backgrounds/${def.id}.png`, baseUrl),
    spells,
  };
}

export function getWebsiteHeroes(baseUrl?: string): WebsiteHero[] {
  return listChampions().map((def) => mapChampionToWebsiteHero(def, baseUrl));
}

export function getAvailableHeroRoles(heroes: readonly WebsiteHero[]): Array<'ALL' | ChampionRole> {
  const seen = new Set<ChampionRole>();
  for (const hero of heroes) {
    seen.add(hero.role);
  }
  return ['ALL', ...Array.from(seen)];
}
